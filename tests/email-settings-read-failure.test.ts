import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://database.example.test" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => "synthetic-test-key",
}));
vi.mock("../src/server/admin/account-crypto", () => ({
  deriveEmailKey: () => null,
  decryptEmailKey: () => null,
  encryptEmailKey: vi.fn(),
}));
vi.mock("@/lib/auth/local-auth", () => ({ isValidAdminEmail: () => true }));
vi.mock("../src/server/admin/validation", () => ({
  parseEmailSettingsPatch: (value: unknown) => ({ ok: true, value }),
  parseEmailProviderKey: (value: unknown) => ({ ok: true, value }),
}));
vi.mock("../src/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: "live" }),
  getAdminStore: () => ({ appendAudit: vi.fn() }),
}));

import { removeEmailKey, saveEmailSettings } from "../src/server/admin/email";
const ctx = { actor: "admin@example.test", requestId: "read-failure-test" };
const row = {
  email_from: "council@example.test",
  email_notify_to: ["one@example.test", "two@example.test"],
  notify_on_feedback: true,
  allow_email_replies: true,
  ask_email_on_feedback: false,
};
let requests: { url: string; method: string; body: unknown }[];
let readResponse: () => Promise<Response>;
let writeOk: boolean;

beforeEach(() => {
  requests = [];
  writeOk = true;
  readResponse = async () => Response.json([row]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      requests.push({
        url,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (method === "GET") return readResponse();
      return Response.json([row], { status: writeOk ? 200 : 503 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const failures = [
  ["HTTP failure", () => Promise.resolve(Response.json({}, { status: 503 }))],
  ["network failure", () => Promise.reject(new Error("offline"))],
  ["invalid JSON", () => Promise.resolve(new Response("not json"))],
  ...[
    null,
    {},
    [null],
    [{}],
    [row, row],
    [{ ...row, email_notify_to: [1] }],
    [{ ...row, notify_on_feedback: "true" }],
  ].map((value) => [JSON.stringify(value), () => Promise.resolve(Response.json(value))]),
] as [string, () => Promise<Response>][];

describe("live email mutation read failures", () => {
  for (const [name, response] of failures) {
    it(`does not save defaults after ${name}`, async () => {
      readResponse = response;
      const result = await saveEmailSettings({ notifyOnFeedback: false }, undefined, ctx);
      expect(result.ok).toBe(false);
      expect(requests.filter((request) => request.method !== "GET")).toEqual([]);
    });
    it(`does not remove the key or overwrite settings after ${name}`, async () => {
      readResponse = response;
      const result = await removeEmailKey(ctx, true);
      expect(result.ok).toBe(false);
      expect(requests.filter((request) => request.method !== "GET")).toEqual([]);
    });
  }
  it("preserves untouched fields on a successful read", async () => {
    expect((await saveEmailSettings({ notifyOnFeedback: false }, undefined, ctx)).ok).toBe(true);
    expect(requests.find((request) => request.method === "POST")?.body).toMatchObject({
      p_patch: { notify_on_feedback: false },
      p_remove_secret: false,
    });
  });
  it("permits first setup when a successful query returns no row", async () => {
    readResponse = async () => Response.json([]);
    expect((await saveEmailSettings({ emailFrom: "new@example.test" }, undefined, ctx)).ok).toBe(
      true,
    );
    expect(requests.find((request) => request.method === "POST")?.body).toMatchObject({
      p_patch: { email_from: "new@example.test" },
    });
  });
  it("preserves fields while removing a key after a successful read", async () => {
    expect((await removeEmailKey(ctx, true)).ok).toBe(true);
    expect(requests.find((request) => request.url.includes("rpc/"))?.body).toMatchObject({
      p_patch: {},
      p_remove_secret: true,
    });
  });
  it("does not turn an RPC failure into success", async () => {
    writeOk = false;
    expect((await saveEmailSettings({}, undefined, ctx)).ok).toBe(false);
    expect((await removeEmailKey(ctx, true)).ok).toBe(false);
  });
  it("does not read or mutate on unconfirmed key removal", async () => {
    expect((await removeEmailKey(ctx, false)).ok).toBe(false);
    expect(requests).toEqual([]);
  });
});
