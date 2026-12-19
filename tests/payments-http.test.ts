import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PROOF_BYTES, validateProof } from "../src/domain/payments";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({
  actor: null as null | { actor: string },
  officer: null as null | { email: string; sections: string[] },
}));
const backend = vi.hoisted(() => ({ live: false, consume: vi.fn() }));
vi.mock("../src/server/payments/store", () => ({
  paymentBackend: () => ({ mode: backend.live ? "live" : "sandbox" }),
  consumePublicPaymentRate: backend.consume,
}));
vi.mock("../src/server/admin/actor", () => ({ getAdminActor: async () => auth.actor }));
vi.mock("../src/server/admin/admin-accounts", () => ({
  resolveOfficerSession: async () => auth.officer,
  readOfficerSessionCookie: async () => null,
}));
vi.mock("../src/lib/auth/local-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/auth/local-auth")>()),
  consumeWriteAttempt: () => true,
  readAdminAccounts: () => [{ username: "officer", email: "officer" }],
  allowedRequestOriginForAccount: (_a: unknown, origin: string) =>
    origin === "http://localhost:3002",
}));
import {
  checkPaymentRate,
  checkPublicRequest,
  paymentAdmin,
  paymentMultipart,
} from "../src/server/payments/http";
const req = (origin = "http://localhost:3002") =>
  new Request("http://localhost:3002/api/admin/payments", {
    method: "POST",
    headers: { origin, host: "localhost:3002" },
  });
beforeEach(() => {
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "false");
  vi.stubEnv("LOCAL_ADMIN_TRUSTED_PROXY_HOPS", "1");
  auth.actor = null;
  auth.officer = null;
  backend.live = false;
  backend.consume.mockReset();
  delete (globalThis as Record<string, unknown>).__ftePaymentRates;
});
describe("payment HTTP boundary", () => {
  it("Scenario: the largest proof plus multipart headroom fits the platform body limit", async () => {
    expect(MAX_PROOF_BYTES).toBe(4 * 1024 * 1024);
    expect(MAX_PROOF_BYTES + 65536).toBeLessThan(4_500_000);
    const bytes = new Uint8Array(MAX_PROOF_BYTES);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(() => validateProof("image/png", bytes)).not.toThrow();
    expect(() => validateProof("image/png", new Uint8Array(MAX_PROOF_BYTES + 1))).toThrow("4 MiB");
    const form = new FormData();
    form.set("details", JSON.stringify({ note: "x".repeat(32_000) }));
    form.set("proof", new File([bytes], "synthetic.png", { type: "image/png" }));
    const request = new Request("http://localhost", { method: "POST", body: form });
    expect((await request.clone().arrayBuffer()).byteLength).toBeLessThan(4_500_000);
    expect((await paymentMultipart(request)).get("proof")).toBeInstanceOf(File);
    await expect(
      paymentMultipart(
        new Request("http://localhost", {
          method: "POST",
          headers: { "content-length": String(MAX_PROOF_BYTES + 65537) },
          body: "x",
        }),
      ),
    ).rejects.toMatchObject({ status: 413 });
  });
  it("rejects anonymous and unrelated officer access", async () => {
    await expect(paymentAdmin(req())).rejects.toMatchObject({ status: 401 });
    auth.officer = { email: "officer", sections: ["finances"] };
    await expect(paymentAdmin(req())).rejects.toMatchObject({ status: 403 });
    auth.officer.sections = ["payments"];
    expect(await paymentAdmin(req(), true)).toBe("officer");
  });
  it("requires same-origin for public and admin mutations", async () => {
    auth.actor = { actor: "officer" };
    await expect(paymentAdmin(req("https://evil.invalid"), true)).rejects.toMatchObject({
      status: 403,
    });
    await expect(checkPublicRequest(req("https://evil.invalid"), "submit")).rejects.toThrow(
      "origin",
    );
    await expect(checkPublicRequest(req(), "submit")).resolves.toBeUndefined();
  });
  it("limits per-client and global attempts with expiry", () => {
    for (let i = 0; i < 8; i++) expect(checkPaymentRate("submit", "x", 1000)).toBe(true);
    expect(checkPaymentRate("submit", "x", 1000)).toBe(false);
    expect(checkPaymentRate("submit", "x", 61000)).toBe(true);
    for (let i = 0; i < 119; i++) expect(checkPaymentRate("submit", String(i), 61000)).toBe(true);
    expect(checkPaymentRate("submit", "new", 61000)).toBe(false);
  });
  it("separates Vercel clients and ignores caller IP headers off a trusted proxy", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "");
    const request = (ip: string) =>
      new Request("http://localhost:3002/api/pay/submit", {
        method: "POST",
        headers: { origin: "http://localhost:3002", "x-forwarded-for": ip },
      });
    for (let i = 0; i < 8; i++) await checkPublicRequest(request("192.0.2.1"), "submit");
    await expect(checkPublicRequest(request("192.0.2.1"), "submit")).rejects.toThrow("Too many");
    await expect(checkPublicRequest(request("192.0.2.2"), "submit")).resolves.toBeUndefined();
    // Explicit proxy opt-out makes arbitrary forwarded headers share the direct bucket.
    vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "false");
    for (let i = 0; i < 8; i++) await checkPublicRequest(request(`192.0.2.${i + 10}`), "submit");
    await expect(checkPublicRequest(request("198.51.100.1"), "submit")).rejects.toThrow("Too many");
  });
  it("never spends the shared allowance on already rejected clients", () => {
    for (const namespace of ["submit", "lookup"]) {
      for (let i = 0; i < 120; i++) checkPaymentRate(namespace, "exhausted", 1000);
      expect(checkPaymentRate(namespace, "unrelated", 1000)).toBe(true);
    }
  });
  it("uses a shared budget across process-local resets and fails closed on store outage", async () => {
    backend.live = true;
    backend.consume
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("outage"));
    await checkPublicRequest(req(), "submit");
    delete (globalThis as Record<string, unknown>).__ftePaymentRates;
    await expect(checkPublicRequest(req(), "submit")).rejects.toMatchObject({ status: 429 });
    await expect(checkPublicRequest(req(), "submit")).rejects.toThrow("outage");
    expect(backend.consume).toHaveBeenCalledTimes(3);
  });
  it("bounds multipart bytes before parsing and accepts normal forms", async () => {
    await expect(
      paymentMultipart(
        new Request("http://localhost", {
          method: "POST",
          headers: { "content-length": "999999999" },
          body: "x",
        }),
      ),
    ).rejects.toMatchObject({ status: 413 });
    const form = new FormData();
    form.set("details", "{}");
    expect(
      (await paymentMultipart(new Request("http://localhost", { method: "POST", body: form }))).get(
        "details",
      ),
    ).toBe("{}");
  });
});
