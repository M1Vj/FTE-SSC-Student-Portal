import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const store = vi.hoisted(() => ({ lookupSubmission: vi.fn(), getPayable: vi.fn() }));
vi.mock("../src/server/payments/store", () => store);
vi.mock("../src/server/payments/http", async (original) => ({
  ...(await original<typeof import("../src/server/payments/http")>()),
  checkPublicRequest: vi.fn(),
}));
import { POST } from "../app/api/pay/status/route";
import { prepareSubmission } from "../src/domain/payments";
import { paymentFixtures } from "../src/domain/payments-fixture";
const p = paymentFixtures()[0];
const s = {
  ...prepareSubmission(
    p,
    {
      identity: {
        studentId: "TEST-01",
        name: "Synthetic",
        program: "BSIT",
        year: "3",
        section: "A",
      },
      extras: {},
      lines: [{ variantId: "L-Polo", quantity: 1 }],
      methodId: "gcash",
      paidCents: 45000,
      transactionReference: "SYNTHETIC",
      consent: true,
    },
    [],
  ),
  id: "test",
  reference: "PAY-0000-0001",
  proofPath: "private/proof.png",
  audit: [],
  paymentStatus: "rejected",
};
const request = () =>
  new Request("http://localhost:3002/api/pay/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reference: s.reference, studentId: "TEST-01" }),
  });
beforeEach(() => vi.resetAllMocks());
describe("status assistance survives collection closure", () => {
  it("returns only the public contact even when the payable is archived", async () => {
    store.lookupSubmission.mockResolvedValue(s);
    store.getPayable.mockResolvedValue({ ...p, status: "archived" });
    const response = await POST(request());
    expect(response.status).toBe(200);
    const { submission } = await response.json();
    expect(submission.councilContact).toBe(p.privacyContact);
    expect(submission.reason).toContain("correction");
    for (const field of [
      "identity",
      "proofPath",
      "transactionReference",
      "audit",
      "privacyEvidence",
    ])
      expect(submission).not.toHaveProperty(field);
  });
  it("does not fetch collection data on an unmatched lookup", async () => {
    store.lookupSubmission.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(404);
    expect(store.getPayable).not.toHaveBeenCalled();
  });
});
