import { strict as assert } from "node:assert";

// The caller owns a dedicated, already-migrated disposable SQL transport.
// Importing this module never opens a database or applies migrations.
export async function probeClosedPayable({ reopen, snapshot }) {
  const before = await snapshot();
  assert.ok(before.config.closedOutAt, "Probe requires a closed collection.");
  assert.equal(before.config.status, "closed");
  await assert.rejects(reopen, /collection closed/);
  assert.deepEqual(await snapshot(), before, "Refused reopen changed configuration/version/audit.");
}
