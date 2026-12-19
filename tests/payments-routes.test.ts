import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({
  actor: null as null | { actor: string },
  officer: null as null | { email: string; sections: string[] },
}));
const store = vi.hoisted(() => ({
  listPayables: vi.fn(),
  listSubmissions: vi.fn(),
  submissionPage: vi.fn(),
  savePayable: vi.fn(),
  submitPayment: vi.fn(),
  updateSubmission: vi.fn(),
  getSubmission: vi.fn(),
  readProof: vi.fn(),
  staleHolds: vi.fn(),
  releaseStaleHolds: vi.fn(),
  proofInventory: vi.fn(),
}));
vi.mock("../src/server/admin/actor", () => ({ getAdminActor: async () => auth.actor }));
vi.mock("../src/server/admin/admin-accounts", () => ({
  resolveOfficerSession: async () => auth.officer,
  readOfficerSessionCookie: async () => null,
}));
vi.mock("../src/lib/auth/local-auth", () => ({
  trustedClientThrottleKey: () => "direct",
  consumeWriteAttempt: () => true,
  readAdminAccounts: () => [{ username: "officer", email: "officer" }],
  allowedRequestOriginForAccount: (_a: unknown, origin: string) =>
    origin === "http://localhost:3002",
}));
vi.mock("../src/server/payments/store", async (importOriginal) => ({
  ...store,
  PaymentHistoryRequiredError: (
    await importOriginal<typeof import("../src/server/payments/store")>()
  ).PaymentHistoryRequiredError,
}));
import { GET, POST } from "../app/api/admin/payments/route";
import { GET as proofGET } from "../app/api/admin/payments/proof/route";
const id = "54b8845d-dd8b-47f6-ae1c-3835c4855aec";
beforeEach(() => {
  vi.clearAllMocks();
  auth.actor = null;
  auth.officer = null;
});
describe("payment route authorization and proof object access", () => {
  it("reloads a single submission only after Payments authorization", async () => {
    auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
    store.getSubmission.mockResolvedValue({ id });
    expect(
      await (await GET(new Request(`http://localhost:3002/api/admin/payments?id=${id}`))).json(),
    ).toEqual({ submission: { id } });
    expect(store.getSubmission).toHaveBeenCalledExactlyOnceWith(id);
  });
  it("forwards supervised release age, selection and authenticated officer", async () => {
    auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
    store.releaseStaleHolds.mockResolvedValue({ released: 1 });
    const selected = [{ id, version: 2 }];
    const response = await POST(
      new Request("http://localhost:3002/api/admin/payments", {
        method: "POST",
        headers: {
          origin: "http://localhost:3002",
          host: "localhost:3002",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "release_stale",
          payableId: id,
          days: 3,
          selected,
          reason: "No receipt",
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(store.releaseStaleHolds).toHaveBeenCalledWith(
      id,
      3,
      selected,
      "No receipt",
      "payments@example.invalid",
    );
  });
  it("passes visible filters to complete CSV exports, independently of the visible page", async () => {
    auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
    store.listSubmissions.mockResolvedValue([]);
    const response = await GET(
      new Request(
        `http://localhost:3002/api/admin/payments?payableId=${id}&export=csv&query=Synthetic&status=verified&fulfilment=ready&page=3`,
      ),
    );
    expect(response.status).toBe(200);
    expect(store.listSubmissions).toHaveBeenCalledWith(id, {
      query: "Synthetic",
      status: "verified",
      fulfilment: "ready",
      email: "",
      page: 3,
    });
    expect(store.submissionPage).not.toHaveBeenCalled();
  });
  describe("Scenario: filtered CSV exports require a payable (#92)", () => {
    it.each(
      [
        "query=S-1",
        "status=verified",
        "fulfilment=ready",
        "email=failed",
        "email=sent",
        "email=not_requested",
      ].flatMap((filter) => ["", "&payableId="].map((payable) => [filter, payable])),
    )(
      "Given %s with payable parameter %j, when exported, then returns JSON 400 before reading data",
      async (filter, payable) => {
        auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
        store.listSubmissions.mockResolvedValue([]);
        const response = await GET(
          new Request(`http://localhost:3002/api/admin/payments?export=csv&${filter}${payable}`),
        );
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: "Choose a payable to export filtered submissions.",
        });
        expect(response.headers.get("content-type")).toContain("application/json");
        expect(response.headers.get("cache-control")).toBe("no-store, private");
        expect(response.headers.get("content-disposition")).toBeNull();
        for (const fn of Object.values(store)) expect(fn).not.toHaveBeenCalled();
      },
    );
    it.each(["failed", "sent", "not_requested"])(
      "Given email=%s and a payable, when exported, then forwards the filter and labels the CSV filtered",
      async (email) => {
        auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
        store.listSubmissions.mockResolvedValue([]);
        const response = await GET(
          new Request(
            `http://localhost:3002/api/admin/payments?export=csv&payableId=${id}&email=${email}`,
          ),
        );
        expect(response.status).toBe(200);
        expect(store.listSubmissions).toHaveBeenCalledExactlyOnceWith(id, {
          query: "",
          status: "",
          fulfilment: "",
          email,
          page: 1,
        });
        expect(response.headers.get("content-disposition")).toContain(
          `council-payments-${id}-filtered-`,
        );
        expect(store.submissionPage).not.toHaveBeenCalled();
      },
    );
    it.each(["", "&query=%20&status=&fulfilment=&page=3", "&unknown=verified", "&email="])(
      "Given no active filters (%s), when exported globally, then preserves the unfiltered export",
      async (params) => {
        auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
        store.listSubmissions.mockResolvedValue([]);
        const response = await GET(
          new Request(`http://localhost:3002/api/admin/payments?export=csv${params}`),
        );
        expect(response.status).toBe(200);
        expect(store.listSubmissions).toHaveBeenCalledExactlyOnceWith(undefined, undefined);
        expect(response.headers.get("content-disposition")).toContain("council-payments-all-all-");
        expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
      },
    );
  });
  it("rejects invalid filters before loading submissions", async () => {
    auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
    expect(
      (
        await GET(
          new Request(`http://localhost:3002/api/admin/payments?payableId=${id}&status=garbage`),
        )
      ).status,
    ).toBe(400);
    expect(store.submissionPage).not.toHaveBeenCalled();
  });
  for (const [label, handler, method, path] of [
    ["listing and export", GET, "GET", "?export=csv"],
    ["mutations", POST, "POST", ""],
    ["proof download", proofGET, "GET", `/proof?id=${id}`],
  ] as const) {
    it(`guards ${label} before reading any payment data`, async () => {
      const request = () =>
        new Request(`http://localhost:3002/api/admin/payments${path}`, {
          method,
          headers: { origin: "http://localhost:3002", host: "localhost:3002" },
        });
      expect((await handler(request())).status).toBe(401);
      auth.officer = { email: "unrelated@example.invalid", sections: ["finances"] };
      expect((await handler(request())).status).toBe(403);
      for (const fn of Object.values(store)) expect(fn).not.toHaveBeenCalled();
    });
  }
  it("resolves proof only from the authorized submission, ignoring supplied object paths", async () => {
    auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
    store.getSubmission.mockResolvedValue({ proofPath: "stored/private-proof.png" });
    store.readProof.mockResolvedValue({ bytes: new Uint8Array([1]), type: "image/png" });
    const response = await proofGET(
      new Request(`http://localhost:3002/api/admin/payments/proof?id=${id}&path=other-proof.png`),
    );
    expect(response.status).toBe(200);
    expect(store.getSubmission).toHaveBeenCalledWith(id);
    expect(store.readProof).toHaveBeenCalledWith("stored/private-proof.png");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="payment-proof.png"',
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    store.getSubmission.mockResolvedValue(null);
    expect(
      (await proofGET(new Request(`http://localhost:3002/api/admin/payments/proof?id=${id}`)))
        .status,
    ).toBe(404);
    expect(store.readProof).toHaveBeenCalledTimes(1);
  });
  it("downloads a PDF proof with its original bytes, MIME and filename extension", async () => {
    auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
    const bytes = new TextEncoder().encode("%PDF-1.7\nsynthetic\n%%EOF");
    store.getSubmission.mockResolvedValue({ proofPath: "stored/private-proof.pdf" });
    store.readProof.mockResolvedValue({ bytes, type: "application/pdf" });
    const response = await proofGET(
      new Request(`http://localhost:3002/api/admin/payments/proof?id=${id}`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="payment-proof.pdf"',
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });
});
