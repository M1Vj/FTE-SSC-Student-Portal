import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const store = vi.hoisted(() => ({
  getPayable: vi.fn(),
  saveProof: vi.fn(),
  removeProof: vi.fn(),
  submitPayment: vi.fn(),
}));
vi.mock("../src/server/payments/store", () => store);
vi.mock("../src/server/payments/http", async (original) => ({
  ...(await original<typeof import("../src/server/payments/http")>()),
  checkPublicRequest: vi.fn(),
}));
vi.mock("../src/lib/logger", () => ({ logger: { warn: vi.fn() } }));
import { POST } from "../app/api/pay/submit/route";
import { PaymentError, prepareSubmission } from "../src/domain/payments";
import { paymentFixtures } from "../src/domain/payments-fixture";
const p = paymentFixtures()[0];
const details = {
  payableId: p.id,
  payableVersion: p.version,
  identity: { studentId: "TEST-01", name: "Synthetic", program: "BSIT", year: "3", section: "A" },
  extras: {},
  lines: [{ variantId: "L-Polo", quantity: 1 }],
  methodId: "gcash",
  paidCents: 45000,
  transactionReference: "TEST-TRANSACTION",
  consent: true,
};
function request(patch = {}) {
  const form = new FormData();
  form.set("details", JSON.stringify({ ...details, ...patch }));
  form.set(
    "proof",
    new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "proof.png", {
      type: "image/png",
    }),
  );
  return new Request("http://localhost:3002/api/pay/submit", { method: "POST", body: form });
}
beforeEach(() => {
  vi.resetAllMocks();
  store.getPayable.mockResolvedValue(p);
  store.saveProof.mockResolvedValue("synthetic/proof.png");
});
describe("public submission proof evidence retention", () => {
  it("refuses invalid consent before writing any proof", async () => {
    expect((await POST(request({ consent: false }))).status).toBe(400);
    expect(store.saveProof).not.toHaveBeenCalled();
  });
  it("refuses a closed collection before writing any proof", async () => {
    store.getPayable.mockResolvedValue({ ...p, status: "closed" });
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "payment_details_unavailable" });
    expect(store.saveProof).not.toHaveBeenCalled();
  });
  it("refuses an outdated shown notice before storing a proof", async () => {
    store.getPayable.mockResolvedValue({ ...p, version: 2 });
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "payment_details_unavailable" });
    expect(store.saveProof).not.toHaveBeenCalled();
  });
  it("tells an open page to withdraw a removed collection without disclosing its state", async () => {
    store.getPayable.mockResolvedValue(null);
    const response = await POST(request());
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Payable not found.",
      code: "payment_details_unavailable",
    });
    expect(store.saveProof).not.toHaveBeenCalled();
  });
  it("keeps the proof on success", async () => {
    store.submitPayment.mockResolvedValue({
      ...prepareSubmission(p, details, []),
      id: "test",
      reference: "PAY-0000-0001",
      proofPath: "synthetic/proof.png",
      audit: [],
    });
    expect((await POST(request())).status).toBe(201);
    expect(store.removeProof).not.toHaveBeenCalled();
  });
  for (const status of [400, 409])
    it(`removes proof after a definite ${status} rejection`, async () => {
      store.submitPayment.mockRejectedValue(new PaymentError("Safe rejection", status));
      const response = await POST(request());
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: "Safe rejection" });
      expect(store.removeProof).toHaveBeenCalledExactlyOnceWith("synthetic/proof.png");
    });
  for (const error of [
    new PaymentError("Safe unavailable", 503),
    new Error("private transport detail"),
  ])
    it(`retains proof for uncertain ${error.name} completion`, async () => {
      store.submitPayment.mockRejectedValue(error);
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain("private transport detail");
      expect(store.removeProof).not.toHaveBeenCalled();
    });
  it("preserves the safe original rejection when cleanup fails", async () => {
    store.submitPayment.mockRejectedValue(new PaymentError("Safe conflict", 409));
    store.removeProof.mockRejectedValue(new Error("private storage detail"));
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Safe conflict" });
  });
});
