import { expect, it } from "vitest";
import { probePayerAllowance } from "../scripts/payments-sql-payer-probe.mjs";

// This models the rehearsal transport, not PostgreSQL. The migration's guard is
// separately pinned by payments-migration.test.ts; real SQL remains opt-in.
function transport(guard = true, leakAudit = false) {
  const rows: {
    identity: { studentId: string };
    paymentStatus: string;
    quantity: number;
    transactionReference: string;
  }[] = [];
  let audit = 0;
  return {
    rows,
    counts: async () => JSON.stringify([rows.length, audit]),
    submit: async (row: (typeof rows)[number]) => {
      const same = rows.filter((r) => r.identity.studentId === row.identity.studentId);
      const duplicate =
        row.paymentStatus === "pending" && same.some((r) => r.paymentStatus === "pending");
      if (duplicate || (guard && same.reduce((n, r) => n + r.quantity, 0) + row.quantity > 2)) {
        if (leakAudit) audit++;
        throw new Error(duplicate ? "council_payment_one_pending" : "payer limit");
      }
      rows.push(row);
      audit++;
    },
  };
}
const order = (studentId: string) => ({
  identity: { studentId },
  paymentStatus: "pending",
  quantity: 1,
  transactionReference: crypto.randomUUID(),
});

it("probes verified usage, exact allowance, precise over-limit refusal and independent pending uniqueness", async () => {
  const db = transport();
  await probePayerAllowance({ ...db, order });
  expect(db.rows.map((r) => r.paymentStatus)).toEqual(["verified", "verified", "pending"]);
  expect(new Set(db.rows.map((r) => r.transactionReference)).size).toBe(3);
});
it("fails the rehearsal if the cumulative guard is removed despite pending uniqueness", async () => {
  await expect(probePayerAllowance({ ...transport(false), order })).rejects.toThrow(
    "Missing expected rejection",
  );
});
it("fails the rehearsal when a refused order changes audit counts", async () => {
  await expect(probePayerAllowance({ ...transport(true, true), order })).rejects.toThrow("counts");
});
