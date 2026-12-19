import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
import * as domain from "../src/domain/payments";
import { paymentFixtures } from "../src/domain/payments-fixture";
import { paymentReceipt } from "../src/domain/payments-up1";
import { getSubmission, submitPayment, updateSubmission } from "../src/server/payments/store";
import { changeCollection } from "../src/server/payments/upgrade-store";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function closedSubmission() {
  const id = paymentFixtures()[0].id;
  const submitted = await submitPayment(
    id,
    {
      identity: {
        studentId: "S-PREFIX",
        name: "Synthetic Payer",
        program: "BSIT",
        year: "3",
        section: "A",
      },
      lines: [{ variantId: "L-Polo", quantity: 1 }],
      methodId: "gcash",
      transactionReference: "S-PREFIX",
      paidCents: 45000,
      consent: true,
    },
    "proof",
  );
  const verified = await updateSubmission(
    submitted.id,
    { version: 1, action: "verified", historyChecked: true },
    "verifier",
  );
  await changeCollection(
    id,
    "remittance",
    {
      version: 1,
      remittance: {
        from: "Treasurer",
        to: "Council",
        amountCents: 45000,
        at: "2026-10-01T00:00:00Z",
        notes: "Synthetic remittance",
      },
    },
    "officer",
  );
  await changeCollection(
    id,
    "close",
    { version: 2, reason: "Synthetic collection complete" },
    "officer",
  );
  return verified;
}

describe("Scenario: closed-payment corrections preserve the exact ordered audit prefix", () => {
  it.each([
    "timestamp",
    "actor",
    "replacement",
    "reorder",
    "truncate-and-pad",
    "null",
    "object",
    "missing",
  ])("refuses %s history without changing the submission or receipt", async (attack) => {
    const original = await closedSubmission();
    const forged = structuredClone(
      domain.transitionSubmission(original, { version: 2, action: "ready" }, "officer"),
    );
    const history = forged.audit as unknown as Record<string, unknown>[];
    if (attack === "timestamp") history[1].at = "2000-01-01T00:00:00Z";
    if (attack === "actor") history[1].actor = "replacement";
    if (attack === "replacement")
      history[1] = { action: "verified", at: "2000-01-01T00:00:00Z", actor: "replacement" };
    if (attack === "reorder") [history[0], history[1]] = [history[1], history[0]];
    if (attack === "truncate-and-pad") history.splice(0, 1, history[1]);
    if (attack === "null") forged.audit = null as unknown as typeof forged.audit;
    if (attack === "object") forged.audit = {} as typeof forged.audit;
    if (attack === "missing") delete (forged as Partial<typeof forged>).audit;
    // Inject a hostile lower-level candidate; ordinary HTTP input cannot replace history.
    vi.spyOn(domain, "transitionSubmission").mockReturnValueOnce(forged);
    await expect(
      updateSubmission(
        original.id,
        {
          version: 2,
          action: "ready",
          correctionReason: "Late fulfilment correction",
        },
        "officer",
      ),
    ).rejects.toThrow("audit");
    expect(await getSubmission(original.id)).toEqual(original);
    expect(paymentReceipt((await getSubmission(original.id))!).verifiedAt).toBe(
      paymentReceipt(original).verifiedAt,
    );
  });

  it("ignores caller-supplied history and preserves receipt evidence through ready and claimed", async () => {
    const original = await closedSubmission();
    let current = original;
    for (const action of ["ready", "claimed"]) {
      const next = await updateSubmission(
        current.id,
        {
          version: current.version,
          action,
          audit: [],
          correctionReason: "Late fulfilment correction",
        },
        "officer",
      );
      expect(next.audit.slice(0, current.audit.length)).toEqual(current.audit);
      expect(next.audit.slice(-2).map((e) => e.action)).toEqual([action, "correction"]);
      expect(paymentReceipt(next).verifiedAt).toBe(paymentReceipt(original).verifiedAt);
      expect(paymentReceipt(next).validity).toBe("VALID");
      current = next;
    }
    await expect(
      updateSubmission(
        current.id,
        {
          version: 2,
          action: "ready",
          correctionReason: "Stale correction request",
        },
        "officer",
      ),
    ).rejects.toThrow("changed");
    expect(await getSubmission(current.id)).toEqual(current);
  });
});
