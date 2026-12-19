import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  getPayable,
  submitPayment,
  savePayable,
  updateSubmission,
} from "../src/server/payments/store";
import { changeCollection, collectionRecords } from "../src/server/payments/upgrade-store";

const p = paymentFixtures()[0];
const remittance = {
  from: "Synthetic treasurer",
  to: "Synthetic council",
  amountCents: 45000,
  at: "2026-10-01T08:00:00Z",
  notes: "Synthetic turnover",
};
const details = () => ({
  payableVersion: p.version,
  identity: {
    studentId: crypto.randomUUID(),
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
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
});
it("Scenario: roster and remittance writes preserve an in-progress payer version and reject stale officer writes", async () => {
  const initial = await collectionRecords(p.id);
  expect(initial.version).toBe(1);
  const roster = await changeCollection(
    p.id,
    "roster",
    {
      version: initial.version,
      roster: "studentId,name,program,year,section\nS-1,Synthetic,BSIT,3,A",
    },
    "officer",
  );
  expect(roster.payable.version).toBe(p.version);
  expect(roster.records.version).toBe(2);
  await expect(
    changeCollection(p.id, "remittance", { version: initial.version, remittance }, "officer"),
  ).rejects.toThrow("changed");
  expect(await collectionRecords(p.id)).toEqual(roster.records);
  const transfer = await changeCollection(
    p.id,
    "remittance",
    { version: roster.records.version, remittance },
    "officer",
  );
  expect(transfer.payable.version).toBe(p.version);
  expect(transfer.records.version).toBe(3);
  const pending = await submitPayment(p.id, details(), "synthetic-proof");
  expect(pending).toMatchObject({ paymentStatus: "pending" });
  await updateSubmission(
    pending.id,
    { version: 1, action: "verified", historyChecked: true },
    "officer",
  );
  const closed = await changeCollection(
    p.id,
    "close",
    { version: transfer.records.version, reason: "Collection completed" },
    "officer",
  );
  expect(closed.payable.version).toBe(p.version + 1);
  expect(closed.records.version).toBe(4);
  await expect(submitPayment(p.id, details(), "synthetic-proof")).rejects.toThrow();
});
it("Scenario: payable edits still invalidate a stale payer without changing the officer records version", async () => {
  await savePayable(
    {
      ...p,
      variants: p.variants.map((variant) => ({ ...variant, priceCents: variant.priceCents + 100 })),
    },
    "officer",
  );
  await expect(submitPayment(p.id, details(), "synthetic-proof")).rejects.toThrow("changed");
  const records = await collectionRecords(p.id);
  expect(records.version).toBe(1);
  const transfer = await changeCollection(
    p.id,
    "remittance",
    { version: records.version, remittance },
    "officer",
  );
  expect(transfer.payable.version).toBe((await getPayable(p.id))!.version);
});
