import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
import { paymentFixtures } from "../src/domain/payments-fixture";
import { submitPayment, updateSubmission } from "../src/server/payments/store";
import {
  changeCollection,
  collectionRecords,
  collectionReport,
} from "../src/server/payments/upgrade-store";
import { effectiveRemittances, parseRemittanceCorrection } from "../src/domain/payments-up1";

const p = paymentFixtures()[0];
const remittance = (amountCents: number) => ({
  from: "Synthetic treasurer",
  to: "Synthetic council",
  amountCents,
  at: "2026-10-01T08:00:00Z",
  notes: "Synthetic turnover",
});
const details = () => ({
  payableVersion: p.version,
  identity: {
    studentId: crypto.randomUUID().slice(0, 12),
    name: "Synthetic",
    program: "BSIT",
    year: "3",
    section: "A",
  },
  lines: [{ variantId: "L-Polo", quantity: 1 }],
  methodId: "gcash",
  paidCents: 45000,
  transactionReference: crypto.randomUUID(),
  consent: true,
});
const version = async () => (await collectionRecords(p.id)).version;
const remit = async (amountCents: number) =>
  changeCollection(
    p.id,
    "remittance",
    { version: await version(), remittance: remittance(amountCents) },
    "officer",
  );
const verifiedPayment = async () => {
  const s = await submitPayment(p.id, details(), "proof");
  return updateSubmission(
    s.id,
    { version: 1, action: "verified", historyChecked: true },
    "officer",
  );
};
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  delete (globalThis as Record<string, unknown>).__ftePaymentsUpgrade;
});

describe("PM-02 remitted vs verified reconciliation", () => {
  it("Scenario: the collection report returns verified, remitted, variance and pending", async () => {
    await verifiedPayment();
    await verifiedPayment();
    await submitPayment(p.id, details(), "proof");
    await remit(45000);
    await remit(40000);
    const report = await collectionReport(p.id);
    expect(report).toMatchObject({
      verifiedCents: 90000,
      remittedCents: 85000,
      varianceCents: 5000,
      pendingCount: 1,
    });
  });
  it("Scenario: the close audit stores verified, remitted and variance", async () => {
    await verifiedPayment();
    await remit(40000);
    const closed = await changeCollection(
      p.id,
      "close",
      { version: await version(), reason: "Treasurer short by fifty pesos" },
      "officer",
    );
    expect(closed.records.audit.at(-1)).toMatchObject({
      action: "close",
      actor: "officer",
      reason: "Treasurer short by fifty pesos",
      verifiedCents: 45000,
      remittedCents: 40000,
      varianceCents: 5000,
    });
    expect(closed.payable).toMatchObject({ closedOutBy: "officer" });
  });
});

describe("H-3 remittance corrections are append-only", () => {
  it("Scenario: correcting a mistyped amount appends an entry and fixes the total", async () => {
    await verifiedPayment();
    const first = await remit(4500000);
    const original = first.records.remittances[0];
    const corrected = await changeCollection(
      p.id,
      "correct_remittance",
      {
        version: first.records.version,
        correction: {
          correctsId: original.id,
          amountCents: 45000,
          notes: "Counted cash, OR 123",
          reason: "Typed 45,000 instead of 450",
        },
      },
      "officer",
    );
    expect(corrected.records.remittances).toEqual([original]);
    expect(corrected.records.remittanceCorrections).toEqual([
      expect.objectContaining({
        kind: "correction",
        correctsId: original.id,
        amountCents: 45000,
        notes: "Counted cash, OR 123",
        reason: "Typed 45,000 instead of 450",
        actor: "officer",
      }),
    ]);
    expect(corrected.records.audit.at(-1)).toMatchObject({
      action: "correct_remittance",
      reason: "Typed 45,000 instead of 450",
    });
    expect((await collectionReport(p.id)).remittedCents).toBe(45000);
    const [row] = effectiveRemittances(
      corrected.records.remittances,
      corrected.records.remittanceCorrections,
    );
    expect(row).toMatchObject({
      amountCents: 45000,
      originalAmountCents: 4500000,
      notes: "Counted cash, OR 123",
    });
    expect(row.corrections).toHaveLength(1);
  });
  it("Scenario: a zero amount is recorded as a reversal", async () => {
    const first = await remit(1000);
    const reversed = await changeCollection(
      p.id,
      "correct_remittance",
      {
        version: first.records.version,
        correction: {
          correctsId: first.records.remittances[0].id,
          amountCents: 0,
          notes: "",
          reason: "Recorded twice by mistake",
        },
      },
      "officer",
    );
    expect(reversed.records.remittanceCorrections?.[0].kind).toBe("reversal");
    expect((await collectionReport(p.id)).remittedCents).toBe(0);
  });
  it.each([
    [{ correctsId: "missing", amountCents: 1, notes: "", reason: "Long enough reason" }, "record"],
    [{ correctsId: "", amountCents: 1, notes: "", reason: "short" }, "10 to 500"],
    [{ correctsId: "", amountCents: 1, notes: "", reason: "x".repeat(501) }, "10 to 500"],
    [{ correctsId: "", amountCents: -1, notes: "", reason: "Long enough reason" }, "amount"],
    [{ correctsId: "", amountCents: 1.5, notes: "", reason: "Long enough reason" }, "amount"],
  ])("Scenario: an invalid correction %j is refused without changing records", async (c, msg) => {
    const first = await remit(1000);
    const correction = { ...c, correctsId: c.correctsId || first.records.remittances[0].id };
    await expect(
      changeCollection(
        p.id,
        "correct_remittance",
        { version: first.records.version, correction },
        "officer",
      ),
    ).rejects.toThrow(msg);
    expect(await collectionRecords(p.id)).toEqual(first.records);
  });
  it("Scenario: the correction parser counts the reason in characters", () => {
    expect(
      parseRemittanceCorrection({
        correctsId: "a",
        amountCents: 0,
        notes: " n ",
        reason: "😀".repeat(10),
      }),
    ).toEqual({ correctsId: "a", amountCents: 0, notes: "n", reason: "😀".repeat(10) });
  });
});

describe("PM-03 and M-8 close-out gates", () => {
  it("Scenario: close-out is refused while a proof is pending", async () => {
    await submitPayment(p.id, details(), "proof");
    await remit(45000);
    const before = await collectionRecords(p.id);
    await expect(
      changeCollection(
        p.id,
        "close",
        { version: before.version, reason: "Collection finished" },
        "officer",
      ),
    ).rejects.toThrow("Verify or reject the 1 pending submission before closing out.");
    expect(await collectionRecords(p.id)).toEqual(before);
  });
  it("Scenario: zero remittances may close out with a reason", async () => {
    const closed = await changeCollection(
      p.id,
      "close",
      { version: 1, reason: "Nothing collected this term" },
      "officer",
    );
    expect(closed.payable.closedOutAt).toBeTruthy();
    expect(closed.records.audit.at(-1)).toMatchObject({
      verifiedCents: 0,
      remittedCents: 0,
      varianceCents: 0,
    });
  });
  it("Scenario: a close-out reason under 10 characters is refused", async () => {
    await expect(
      changeCollection(p.id, "close", { version: 1, reason: "Too short" }, "officer"),
    ).rejects.toThrow("10 to 1000");
  });
  it("Scenario: remittances and corrections stay allowed after close; roster does not", async () => {
    await verifiedPayment();
    await changeCollection(p.id, "close", { version: 1, reason: "Collection finished" }, "officer");
    const late = await remit(45000);
    expect(late.records.remittances).toHaveLength(1);
    await changeCollection(
      p.id,
      "correct_remittance",
      {
        version: late.records.version,
        correction: {
          correctsId: late.records.remittances[0].id,
          amountCents: 44000,
          notes: "Recount",
          reason: "Recounted the cash box",
        },
      },
      "officer",
    );
    expect((await collectionReport(p.id)).varianceCents).toBe(1000);
    await expect(
      changeCollection(
        p.id,
        "roster",
        { version: await version(), roster: "studentId,name,program,year,section\nS,N,P,1,A" },
        "officer",
      ),
    ).rejects.toThrow("closed");
  });
});

describe("H-4 closed-out corrections need at least 10 characters", () => {
  it("Scenario: a 9-character correction reason is refused; 10 is accepted", async () => {
    const s = await verifiedPayment();
    await changeCollection(p.id, "close", { version: 1, reason: "Collection finished" }, "officer");
    const change = { version: s.version, action: "refunded", reason: "Returned" };
    await expect(
      updateSubmission(s.id, { ...change, correctionReason: "Short fix" }, "officer"),
    ).rejects.toThrow("Enter a correction reason of 10 to 1000 characters.");
    const saved = await updateSubmission(
      s.id,
      { ...change, correctionReason: "Refund okay" },
      "officer",
    );
    expect(saved.audit.at(-1)).toMatchObject({ action: "correction", reason: "Refund okay" });
  });
});

describe("M-7 remittance notes are optional", () => {
  it("Scenario: a remittance without notes is recorded", async () => {
    const saved = await changeCollection(
      p.id,
      "remittance",
      { version: 1, remittance: { ...remittance(1000), notes: "" } },
      "officer",
    );
    expect(saved.records.remittances[0].notes).toBe("");
  });
  it("Scenario: who and when stay required", async () => {
    await expect(
      changeCollection(
        p.id,
        "remittance",
        { version: 1, remittance: { ...remittance(1000), from: " " } },
        "officer",
      ),
    ).rejects.toThrow("Complete who turned over the money, who received it and when.");
  });
});
