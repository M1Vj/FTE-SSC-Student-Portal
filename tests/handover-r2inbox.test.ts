import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkMessageReplyAction, replyToMessageAction } from "@/server/admin/actions/email";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";

const state = vi.hoisted(() => ({
  access: { isSuperAdmin: true, sections: ["messages"] },
  audit: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({ getAdminAccess: async () => state.access }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: { actor: "tester", requestId: "fake" } }),
}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: "live" }),
  getAdminStore: () => ({ appendAudit: state.audit }),
}));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseEnv: () => ({ url: "https://mock.invalid" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "fixture" }));
vi.mock("@/server/admin/account-crypto", () => ({
  deriveEmailKey: () => new Uint8Array(32),
  decryptEmailKey: () => "fixture",
}));

const id = "FB-TEST";
const attempt = "00000000-0000-4000-8000-000000000001";
const store = new SupabaseAdminStore("https://mock.invalid", "fixture");
function send(retry = false) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    id,
    attempt,
    subject: "Update",
    body: "Test reply",
  })) {
    form.set(key, value);
  }
  if (retry) form.set("retry", "true");
  return replyToMessageAction(null, form);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", state.fetch);
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "a".repeat(64));
  state.access = { isSuperAdmin: true, sections: ["messages"] };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("inbox reply reconciliation", () => {
  it("rejects an unauthorized check or malformed attempt before any read", async () => {
    for (const access of [
      { isSuperAdmin: false, sections: ["messages"] },
      { isSuperAdmin: true, sections: [] },
    ]) {
      state.access = access;
      expect(await checkMessageReplyAction(id, attempt)).toMatchObject({
        ok: false,
        error: { code: "forbidden" },
      });
    }
    state.access = { isSuperAdmin: true, sections: ["messages"] };
    expect(await checkMessageReplyAction(id, "bad")).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it("confirms only an exact read-only match, separating missing evidence from a failed lookup", async () => {
    state.fetch
      .mockResolvedValueOnce(Response.json([{ entity_id: id, attempt }]))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([{ entity_id: "FB-OTHER", attempt }]))
      .mockResolvedValueOnce(Response.json([{ entity_id: id, attempt: "different" }]))
      .mockRejectedValueOnce(new Error("offline"));
    expect(await checkMessageReplyAction(id, attempt)).toMatchObject({
      ok: true,
      data: { confirmed: true },
    });
    expect(await checkMessageReplyAction(id, attempt)).toMatchObject({
      ok: true,
      data: { confirmed: false },
    });
    for (let i = 0; i < 3; i++) {
      expect(await checkMessageReplyAction(id, attempt)).toMatchObject({
        ok: false,
        error: { code: "upstream_error" },
      });
    }
    for (const [url, options] of state.fetch.mock.calls) {
      const params = new URL(String(url)).searchParams;
      expect(params.get("action")).toBe("eq.message.reply");
      expect(params.get("entity_id")).toBe("eq." + id);
      expect(params.get("after->>replyAttempt")).toBe("eq." + attempt);
      expect(options).toMatchObject({ method: "GET", redirect: "error", cache: "no-store" });
    }
  });

  it("binds the provider key and History record to one attempt and catches late confirmation before retry", async () => {
    const writes: RequestInit[] = [];
    state.fetch.mockImplementation(async (url, options) => {
      if (options?.method === "POST") {
        writes.push(options);
        return Response.json({ id: "accepted" });
      }
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/admin_settings"))
        return Response.json([{ allow_email_replies: true, email_from: "admin@example.test" }]);
      if (path.endsWith("/messages"))
        return Response.json([{ sender_email: "reader@example.test" }]);
      if (path.endsWith("/admin_secrets"))
        return Response.json([{ ciphertext: "fixture", iv: "fixture", tag: "fixture" }]);
      if (path.endsWith("/admin_audit_log")) return Response.json([{ entity_id: id, attempt }]);
      throw new Error("Unexpected request");
    });
    expect(await send()).toMatchObject({ ok: true, data: { historyRecorded: true } });
    expect(await send(true)).toMatchObject({ ok: true, data: { historyRecorded: true } });
    expect(writes).toHaveLength(1);
    expect(new Headers(writes[0].headers).get("Idempotency-Key")).toBe(`reply/${id}/${attempt}`);
    expect(state.audit).toHaveBeenCalledOnce();
    expect(state.audit.mock.calls[0][4]).toEqual({
      to: "example.test",
      subject: "Update",
      replyAttempt: attempt,
    });
  });

  it("does not present unreadable settings or a failed contact read as a denial", async () => {
    state.fetch.mockRejectedValueOnce(new Error("offline"));
    expect(await send()).toMatchObject({
      ok: false,
      notAttempted: true,
      error: { code: "upstream_error" },
    });
    state.fetch.mockImplementation(async (url) => {
      if (String(url).includes("/messages?")) throw new Error("offline");
      return Response.json([{ allow_email_replies: true }]);
    });
    expect(await send()).toMatchObject({
      ok: false,
      notAttempted: true,
      error: { code: "upstream_error" },
    });
    state.fetch.mockResolvedValueOnce(Response.json([{ allow_email_replies: false }]));
    expect(await send()).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(state.fetch.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("distinguishes a corrections outage from a disabled flag", async () => {
    state.fetch
      .mockResolvedValueOnce(Response.json({ error: "down" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([{ allow_corrections: false }]));
    await expect(store.getAdminSettings({ requireCorrectionsFlag: true })).rejects.toThrow(
      "unavailable",
    );
    expect(await store.getAdminSettings({ requireCorrectionsFlag: true })).toEqual({
      allowCorrections: false,
    });
  });

  it("does not accept a different message or a missing appended note as proof of saving", async () => {
    const row = {
      id,
      sender: "Student",
      topic: "Question",
      message: "Test",
      status: "New",
      created_at: "2026-12-24",
      internal_notes: ["Test"],
    };
    for (const invalid of [
      { ...row, id: "FB-OTHER" },
      { ...row, internal_notes: [] },
    ]) {
      state.fetch.mockResolvedValueOnce(Response.json([invalid]));
      expect(
        await store.addMessageNote(id, "Test", { actor: "tester", requestId: "fake" }),
      ).toMatchObject({ ok: false, error: { mutationApplied: true } });
    }
    expect(state.fetch).toHaveBeenCalledTimes(2);
  });
});
