import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { parseAdminEventRow } from "@/server/admin/event-row";
const version = "2026-10-04T00:00:00.123456Z";
const ctx = { actor: "events@example.test", requestId: "evt-rpc", expectedUpdatedAt: version };
const row = {
  id: "EVT-test",
  term_id: "TERM-test",
  published: false,
  updated_at: version,
  title: "Learning day",
  slug: "learning-day",
  event_date: "2026-10-04",
  location: "Commons",
  summary: "A learning day.",
  article: [],
  event_images: [
    {
      position: 1,
      src: "https://example.test/second.jpg",
      alt: "Activity two",
      caption: "Two",
      is_cover: false,
    },
    {
      position: 0,
      src: "https://example.test/cover.jpg",
      alt: "Activity one",
      caption: "One",
      is_cover: true,
    },
  ],
};
afterEach(() => vi.unstubAllGlobals());
function transport(data: unknown) {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify(data), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    store: new SupabaseAdminStore("https://supabase.example.test", "test-service-key"),
  };
}
describe("Events Supabase DTO and atomic writes", () => {
  it("restricts public reads to a published parent term before fetching event images", async () => {
    const { fetchMock, store } = transport([]);
    expect(await store.listPublicEvents("TERM-archived")).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("publication_status=eq.published");
  });
  it("refuses duplicate and out-of-range image positions from an upstream row", () => {
    for (const event_images of [
      [{ ...row.event_images[0], position: -1 }, row.event_images[1]],
      [{ ...row.event_images[0], position: 12 }, row.event_images[1]],
      [{ ...row.event_images[0], position: 0 }, row.event_images[1]],
    ])
      expect(parseAdminEventRow({ ...row, event_images })).toBeNull();
  });
  it("preserves the full rendered timestamp and orders photos before deriving the cover", () => {
    const event = parseAdminEventRow(row);
    expect(event).toMatchObject({
      updatedAt: version,
      cover: "https://example.test/cover.jpg",
      imageDescription: "Activity one",
    });
    expect(event?.images.map((image) => image.alt)).toEqual(["Activity one", "Activity two"]);
    for (const invalid of [
      { ...row, event_images: undefined },
      { ...row, published: "false" },
      { ...row, updated_at: "" },
      { ...row, event_images: [{ ...row.event_images[0], alt: "" }] },
    ])
      expect(parseAdminEventRow(invalid)).toBeNull();
  });
  it("reads nested images and council scope, and refuses malformed data instead of an empty list", async () => {
    const { fetchMock, store } = transport([row]);
    expect((await store.listEvents("TERM-test"))[0]?.images).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "council_id=eq.fte-ssc&term_id=eq.TERM-test&select=*,event_images(*)",
    );
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([{ ...row, published: null }]), { status: 200 }),
    );
    await expect(store.listEvents()).rejects.toThrow("unavailable");
  });
  it("refuses missing and blank versions before every update, publish and deletion request", async () => {
    const { fetchMock, store } = transport({});
    for (const expectedUpdatedAt of [undefined, "", "not-a-stamp"]) {
      const missing = { ...ctx, expectedUpdatedAt, reason: "Duplicate event test fixture." };
      expect(await store.updateEvent(row.id, { title: "Changed" }, missing)).toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
      expect(await store.setEventPublished(row.id, true, missing)).toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
      expect(await store.deleteEvent(row.id, missing)).toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("uses one transactional RPC with the original stamp and no fallback write on conflict", async () => {
    const { fetchMock, store } = transport({
      ok: false,
      code: "conflict",
      message: "Someone changed this item. Reload and review.",
    });
    expect(await store.updateEvent(row.id, { title: "Changed" }, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/rest\/v1\/rpc\/admin_mutate_event$/);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      p_operation: "update",
      p_id: row.id,
      p_expected_updated_at: version,
      p_payload: { title: "Changed" },
    });
  });
  it("adopts only a verified post-write snapshot and reports an unverifiable commit", async () => {
    const { fetchMock, store } = transport({
      ok: true,
      id: row.id,
      event: { ...row, updated_at: "2026-10-04T00:00:01.123456Z" },
    });
    expect(await store.updateEvent(row.id, { title: "Changed" }, ctx)).toMatchObject({
      ok: true,
      data: { updatedAt: "2026-10-04T00:00:01.123456Z" },
    });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, id: row.id, event: {} }), { status: 200 }),
    );
    expect(await store.updateEvent(row.id, { title: "Changed" }, ctx)).toMatchObject({
      ok: false,
      error: { code: "upstream_error" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
