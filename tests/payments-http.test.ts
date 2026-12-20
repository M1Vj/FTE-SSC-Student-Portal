import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PROOF_BYTES, validateProof } from "../src/domain/payments";
vi.mock("server-only", () => ({}));
vi.mock("../src/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: vi.fn(),
}));
vi.mock("../src/lib/files/compress-pdf", () => ({ compressPdfBytes: vi.fn() }));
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
import { POST as submitPayment } from "../app/api/pay/submit/route";
import { POST as checkStatus } from "../app/api/pay/status/route";
import { POST as getReceipt } from "../app/api/pay/receipt/route";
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
afterEach(() => vi.unstubAllEnvs());

const publicRoutes = [
  { path: "submit", handle: submitPayment, budget: "submit" },
  { path: "status", handle: checkStatus, budget: "lookup" },
  { path: "receipt", handle: getReceipt, budget: "lookup" },
];
const paymentHost = "payments.example.test";
const paymentOrigin = "https://payments.example.test";

function proxyRequest(path: string, headers: Headers) {
  if (path === "submit") {
    const body = new FormData();
    body.set("details", "{");
    return new Request(`http://internal.invalid/api/pay/${path}`, {
      method: "POST",
      headers,
      body,
    });
  }
  headers.set("content-type", "application/json");
  return new Request(`http://internal.invalid/api/pay/${path}`, {
    method: "POST",
    headers,
    body: "{",
  });
}

describe("payment HTTP boundary", () => {
  it.each(publicRoutes)(
    "allows the HTTPS origin through the $path proxy boundary",
    async ({ path, handle, budget }) => {
      vi.stubEnv("NODE_ENV", "production");
      backend.live = true;
      backend.consume.mockResolvedValue(true);
      const request = proxyRequest(path, new Headers({ host: paymentHost, origin: paymentOrigin }));
      const response = await handle(request);
      // The malformed synthetic body proves the request reached parsing without payment I/O.
      expect(response.status).toBe(400);
      expect(request.bodyUsed).toBe(true);
      expect(backend.consume).toHaveBeenCalledExactlyOnceWith(budget, expect.any(String));
    },
  );

  it.each(publicRoutes)(
    "rejects bad $path origins before parsing or spending budget",
    async ({ path, handle }) => {
      vi.stubEnv("NODE_ENV", "production");
      backend.live = true;
      backend.consume.mockResolvedValue(true);
      const forwarded = { "x-forwarded-host": paymentHost, "x-forwarded-proto": "https" };
      const cases = [
        new Headers({ host: paymentHost }),
        new Headers({ host: paymentHost, origin: "https://foreign.invalid" }),
        new Headers({ host: paymentHost, origin: "http://internal.invalid" }),
        new Headers({ ...forwarded, origin: paymentOrigin }),
        new Headers({ ...forwarded, host: "internal.invalid", origin: paymentOrigin }),
      ];
      for (const headers of cases) {
        const request = proxyRequest(path, headers);
        const response = await handle(request);
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: "Reload the payments page and try again." });
        expect(request.bodyUsed).toBe(false);
      }
      expect(backend.consume).not.toHaveBeenCalled();
    },
  );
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
    await expect(checkPublicRequest(req("https://evil.invalid"), "submit")).rejects.toMatchObject({
      status: 403,
    });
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
        headers: { origin: "http://localhost:3002", host: "localhost:3002", "x-forwarded-for": ip },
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
