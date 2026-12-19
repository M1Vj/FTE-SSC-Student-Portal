import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  publish: vi.fn(),
  revalidate: vi.fn(),
  access: vi.fn(),
  get: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({
    createEvent: mocks.create,
    updateEvent: mocks.update,
    setEventPublished: mocks.publish,
    getAdminEvent: mocks.get,
  }),
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: mocks.revalidate }));
vi.mock("@/server/admin/permissions", () => ({ getAdminAccess: mocks.access }));
import {
  createEventAction,
  updateEventAction,
  setEventPublishedAction,
  loadEventAction,
} from "@/server/admin/actions/events";
const version = "2026-10-04T00:00:00.000Z";
function form(fields: Record<string, string | undefined>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) data.set(key, value);
  return data;
}
const fields = {
  title: "Learning day",
  slug: "learning-day",
  date: "2026-10-04",
  location: "Learning commons",
  summary: "A learning workshop.",
  article: "[]",
  images: "[]",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.access.mockResolvedValue({ sections: ["events"] });
  mocks.guard.mockResolvedValue({
    ok: true,
    mode: "sandbox",
    data: { actor: "admin@example.test", requestId: "events-action" },
  });
  for (const writer of [mocks.create, mocks.update, mocks.publish])
    writer.mockResolvedValue({ ok: true, mode: "sandbox", data: { id: "EVT-test" } });
});
describe("guarded Events actions", () => {
  it("reads only when the Events section is authorized and handles unavailable data", async () => {
    mocks.access.mockResolvedValueOnce({ sections: ["projects"] });
    expect(await loadEventAction("EVT-test")).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(mocks.get).not.toHaveBeenCalled();
    mocks.get.mockRejectedValueOnce(new Error("Unavailable"));
    expect(await loadEventAction("EVT-test")).toMatchObject({
      ok: false,
      error: { code: "upstream_error" },
    });
    mocks.get.mockResolvedValueOnce({ id: "EVT-test", updatedAt: version });
    expect(await loadEventAction("EVT-test")).toMatchObject({
      ok: true,
      data: { updatedAt: version },
    });
  });
  it.each(["unauthorized", "forbidden_origin", "rate_limited", "forbidden"])(
    "refuses %s without any store write",
    async (code) => {
      mocks.guard.mockResolvedValue({ ok: false, error: { code, message: "Refused" } });
      for (const action of [createEventAction, updateEventAction, setEventPublishedAction])
        expect(await action(null, form({}))).toMatchObject({ ok: false, error: { code } });
      for (const writer of [mocks.create, mocks.update, mocks.publish])
        expect(writer).not.toHaveBeenCalled();
      expect(mocks.guard).toHaveBeenCalledWith("admin-events");
    },
  );
  it("validates images before writing and rejects unknown fields", async () => {
    for (const extra of [
      {
        images: JSON.stringify([{ src: "https://example.test/photo.jpg", alt: "", isCover: true }]),
      },
      { published: "true" },
    ])
      expect(
        await createEventAction(null, form({ ...fields, termId: "TERM-test", ...extra })),
      ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("forwards the rendered version, never replacing a missing one", async () => {
    await updateEventAction(null, form({ ...fields, id: "EVT-test", version }));
    expect(mocks.update).toHaveBeenLastCalledWith(
      "EVT-test",
      expect.objectContaining({ title: "Learning day" }),
      expect.objectContaining({ expectedUpdatedAt: version }),
    );
    await updateEventAction(null, form({ ...fields, id: "EVT-test" }));
    expect(mocks.update).toHaveBeenLastCalledWith(
      "EVT-test",
      expect.anything(),
      expect.objectContaining({ expectedUpdatedAt: undefined }),
    );
    expect(mocks.revalidate).toHaveBeenCalledWith("events");
  });
  it("exposes publication controls without a direct delete action", async () => {
    const actions = await import("@/server/admin/actions/events");
    expect(actions).not.toHaveProperty("deleteEventAction");
  });
});
