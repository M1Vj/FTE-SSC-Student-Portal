import "server-only";
import type { ClearanceReadConnection } from "./transaction-read-transport";
/** Execute inside an open transaction, before claims or application reads/writes.
 * No LOGIN, membership, credentials or privileges are provisioned here. */
export async function enterClearanceRuntimeRole(connection: ClearanceReadConnection) {
  await connection.query("SET LOCAL ROLE fte_clearance_runtime");
  const result = await connection.query("SELECT public.clearance_assert_runtime_acl() AS allowed");
  if (
    result.rows.length !== 1 ||
    Object.keys(result.rows[0]).join() !== "allowed" ||
    result.rows[0].allowed !== true
  )
    throw Error("Clearance runtime access configuration unavailable.");
}
