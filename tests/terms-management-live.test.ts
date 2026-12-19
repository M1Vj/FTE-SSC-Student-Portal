import { afterEach, describe, expect, it, vi } from "vitest";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";

vi.mock("server-only", () => ({}));
const stamp = "2026-10-04T00:00:00.000Z";
const row = {
  id: "TERM-2027-2028-FIRST",
  academic_year: "2027-2028",
  name: "First Semester",
  label: "Test academic term",
  starts_on: "2027-08-01",
  ends_on: "2027-12-01",
  opening_cents: 0,
  publication_status: "published",
  is_current: false,
  updated_at: stamp,
};
const ctx = { actor: "test@example.test", requestId: "terms-test", expectedUpdatedAt: stamp };
function backend(reply: unknown = { ok: true, data: { ...row, is_current: true } }, status = 200) {
  const calls: {
    path: string;
    method: string;
    body: Record<string, unknown> | null;
    headers: Headers;
  }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://terms.invalid");
      calls.push({
        path: url.pathname,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : null,
        headers: new Headers(init?.headers),
      });
      return new Response(
        JSON.stringify(url.pathname.endsWith("/academic_terms") ? [row] : reply),
        { status: url.pathname.endsWith("/academic_terms") ? 200 : status },
      );
    }),
  );
  return { calls, store: new SupabaseAdminStore("https://terms.invalid", "synthetic-test-key") };
}
afterEach(() => vi.unstubAllGlobals());
describe("live term mutation transport", () => {
  it("switches through one atomic RPC with the exact version, never two PATCH requests", async () => {
    const { calls, store } = backend();
    expect(await store.setCurrentTerm(row.id, ctx)).toMatchObject({
      ok: true,
      data: { isCurrent: true, updatedAt: stamp },
    });
    expect(calls.map((c) => c.method)).toEqual(["GET", "POST"]);
    expect(calls[1]).toMatchObject({
      path: "/rest/v1/rpc/admin_manage_term",
      body: { p_operation: "current", p_id: row.id, p_expected_updated_at: stamp, p_payload: {} },
    });
  });
  it("refuses a known stale version before attempting a write", async () => {
    const { calls, store } = backend();
    expect(
      await store.setCurrentTerm(row.id, { ...ctx, expectedUpdatedAt: "2026-10-03T00:00:00.000Z" }),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
  });
  it("retains a database CAS conflict after the initial read", async () => {
    const { store } = backend({
      ok: false,
      code: "conflict",
      message: "This term changed. Reload and review before saving.",
    });
    expect(await store.publishTerm(row.id, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "This term changed. Reload and review before saving." },
    });
  });
  it("transports the audited Unicode archive reason through the established header", async () => {
    const reason = "Archive after review — completed";
    const { calls, store } = backend({
      ok: true,
      data: { ...row, publication_status: "archived" },
    });
    expect(await store.archiveTerm(row.id, reason, ctx)).toMatchObject({
      ok: true,
      data: { publicationStatus: "archived" },
    });
    expect(
      Buffer.from(calls[1]!.headers.get("x-admin-reason-b64")!, "base64").toString("utf8"),
    ).toBe(reason);
    expect(calls[1]!.body).toMatchObject({ p_operation: "archive", p_expected_updated_at: stamp });
  });
  it("fails closed on an unverified save result", async () => {
    const { store } = backend({ ok: true, data: {} });
    expect(await store.restoreTerm(row.id, ctx)).toMatchObject({
      ok: false,
      error: { code: "upstream_error" },
    });
  });
});
