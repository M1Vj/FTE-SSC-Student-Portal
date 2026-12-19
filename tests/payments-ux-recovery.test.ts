import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
  isSupabaseConfigured: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
vi.mock("../src/server/payments/http", async (original) => ({
  ...(await original<typeof import("../src/server/payments/http")>()),
  checkPublicRequest: vi.fn(),
}));

import { POST } from "../app/api/pay/submit/route";
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  getPayable,
  listSubmissions,
  paymentSandbox,
  updateSubmission,
} from "../src/server/payments/store";
import { changeCollection, collectionRecords } from "../src/server/payments/upgrade-store";

const p = paymentFixtures()[0];
const details = {
  payableId: p.id,
  payableVersion: p.version,
  clientKey: "1b4e28ba-2fa1-41d2-883f-0016d3cca427",
  identity: { studentId: "RETRY-01", name: "Synthetic", program: "BSIT", year: "3", section: "A" },
  lines: [{ variantId: "L-Polo", quantity: 1 }],
  methodId: "gcash",
  paidCents: 45000,
  transactionReference: "RETRY-TRANSACTION",
  consent: true,
};
function request(patch = {}, proof = false) {
  const form = new FormData();
  form.set("details", JSON.stringify({ ...details, ...patch }));
  if (proof)
    form.set(
      "proof",
      new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "proof.png", {
        type: "image/png",
      }),
    );
  return new Request("http://localhost:3002/api/pay/submit", { method: "POST", body: form });
}
async function snapshot() {
  return {
    payable: await getPayable(p.id),
    submissions: await listSubmissions(p.id),
    records: await collectionRecords(p.id),
    proofs: structuredClone(paymentSandbox().proofs),
  };
}
beforeEach(async () => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  // Commit the submission, then discard its response as if the connection was lost.
  expect((await POST(request({}, true))).status).toBe(201);
  // Close-out refuses pending proofs, so an officer verifies the committed payment first.
  const [committed] = await listSubmissions(p.id);
  await updateSubmission(
    committed.id,
    { version: 1, action: "verified", historyChecked: true },
    "officer",
  );
  const transfer = await changeCollection(
    p.id,
    "remittance",
    {
      version: p.version,
      remittance: {
        from: "Synthetic treasurer",
        to: "Synthetic council",
        amountCents: 45000,
        at: "2026-10-01T08:00:00Z",
        notes: "Synthetic close-out",
      },
    },
    "officer",
  );
  await changeCollection(
    p.id,
    "close",
    { version: transfer.records.version, reason: "Collection completed" },
    "officer",
  );
});

describe("lost-response recovery across close-out", () => {
  it("Scenario: a committed payment with a lost response returns its PAY code after close-out bumps the version", async () => {
    const before = await snapshot();
    expect(before.payable).toMatchObject({ status: "closed" });
    expect(before.payable!.version).toBeGreaterThan(details.payableVersion);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      recovered: true,
      submission: { reference: before.submissions[0].reference },
    });
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    { clientKey: "6b4e28ba-2fa1-41d2-883f-0016d3cca427" },
    { identity: { ...details.identity, studentId: "OTHER-STUDENT" } },
    { transactionReference: "OTHER-TRANSACTION" },
  ])(
    "Scenario: a stale retry with non-matching recovery details is still rejected: %j",
    async (patch) => {
      const before = await snapshot();
      const response = await POST(request(patch, true));
      expect(response.status).toBe(409);
      expect(await snapshot()).toEqual(before);
    },
  );

  it("Scenario: a genuinely new submission with the current version still cannot enter a closed collection", async () => {
    const before = await snapshot();
    const response = await POST(
      request({ payableVersion: before.payable!.version, clientKey: crypto.randomUUID() }, true),
    );
    expect(response.status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });
});
