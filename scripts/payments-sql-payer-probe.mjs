import { strict as assert } from "node:assert";

// The caller supplies an already-authorized disposable SQL transport. No database
// is opened by importing this module. The configured allowance must be two.
export async function probePayerAllowance({ submit, order, counts }) {
  const [initialRows, initialAudit] = JSON.parse(await counts());
  const verified = () => ({ ...order("SQL-SAME-STUDENT"), paymentStatus: "verified" });
  await submit(verified());
  // Exactly two items cumulatively is permitted, including previously verified usage.
  await submit(verified());
  const beforeLimit = await counts();
  assert.deepEqual(
    JSON.parse(beforeLimit),
    [initialRows + 2, initialAudit + 2],
    "Exact allowance row/audit counts.",
  );
  await assert.rejects(() => submit(order("SQL-SAME-STUDENT")), /\bpayer limit\b/);
  assert.equal(await counts(), beforeLimit, "Payer refusal changed row/audit counts.");

  // A different student has spare allowance; only pending uniqueness rejects this.
  await submit(order("SQL-PENDING-STUDENT"));
  const beforeDuplicate = await counts();
  assert.deepEqual(
    JSON.parse(beforeDuplicate),
    [initialRows + 3, initialAudit + 3],
    "Independent pending row/audit counts.",
  );
  await assert.rejects(() => submit(order("SQL-PENDING-STUDENT")), /council_payment_one_pending/);
  assert.equal(await counts(), beforeDuplicate, "Duplicate refusal changed row/audit counts.");
}
