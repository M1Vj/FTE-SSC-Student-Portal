import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://db.example.test" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "synthetic" }));
vi.mock("../src/server/admin/account-crypto", () => ({ deriveEmailKey: () => null }));
vi.mock("../src/server/admin/get-store", () => ({ getWriteCapability: () => ({ mode: "live" }) }));
import { saveEmailSettings, removeEmailKey } from "../src/server/admin/email";
const row = {
  email_from: "Council <council@example.com>",
  email_notify_to: [],
  notify_on_feedback: false,
  allow_email_replies: false,
  ask_email_on_feedback: true,
};
const ctx = { actor: "admin@example.com", requestId: "synthetic-race" };
afterEach(() => vi.unstubAllGlobals());
it("sends disjoint patches despite identical preflight snapshots and returns committed state", async () => {
  let state = { ...row };
  const patches: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") return Response.json([row]);
      expect(url).toContain("admin_patch_email_settings_v2");
      const body = JSON.parse(String(init.body));
      patches.push(body.p_patch);
      state = { ...state, ...body.p_patch };
      return Response.json([state]);
    }),
  );
  const results = await Promise.all([
    saveEmailSettings({ notifyOnFeedback: true }, undefined, ctx),
    saveEmailSettings({ allowEmailReplies: true }, undefined, ctx),
  ]);
  expect(patches).toEqual([{ notify_on_feedback: true }, { allow_email_replies: true }]);
  expect(state.notify_on_feedback).toBe(true);
  expect(state.allow_email_replies).toBe(true);
  expect(results.every((r) => r.ok)).toBe(true);
  expect(results[1]).toMatchObject({ data: { notifyOnFeedback: true, allowEmailReplies: true } });
});
it("key removal carries no stale settings", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("rpc/admin_patch")) {
        expect(JSON.parse(String(init?.body)).p_patch).toEqual({});
        return Response.json([row]);
      }
      return Response.json([row]);
    }),
  );
  expect((await removeEmailKey(ctx, true)).ok).toBe(true);
});
it.each([[], {}, [null], [row, row], [{ ...row, notify_on_feedback: "true" }]])(
  "rejects malformed RPC representation %j",
  async (payload) => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      Response.json(init?.method === "POST" ? payload : [row]),
    );
    vi.stubGlobal("fetch", fetch);
    expect((await saveEmailSettings({ notifyOnFeedback: true }, undefined, ctx)).ok).toBe(false);
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  },
);
