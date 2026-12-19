import "server-only";
import type { ClearanceReadConnection, ClearanceReadPool } from "./transaction-read-transport";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import { ClearanceAccessError } from "./access";
import { checkedOperatorSession, clearanceSessionEpoch } from "./operator-principal";
export async function enterClearanceOperatorRole(connection: ClearanceReadConnection) {
  await connection.query("SET LOCAL ROLE fte_clearance_operator");
  const result = await connection.query("SELECT public.clearance_assert_operator_acl() AS allowed");
  if (
    result.rows.length !== 1 ||
    Object.keys(result.rows[0]).join() !== "allowed" ||
    result.rows[0].allowed !== true
  )
    throw new ClearanceAccessError(503);
}
/** Server-only fixed operator identity. Never retry an uncertain transaction. */
export async function withClearanceOperatorTransaction<T>(
  pool: ClearanceReadPool,
  readSession: () => Promise<ExistingClearanceSession | null>,
  scope: { actor: string; termId?: string; sessionScope?: string },
  work: (connection: ClearanceReadConnection) => Promise<T>,
): Promise<T> {
  scope = structuredClone(scope);
  const identity = async () => {
    const s = checkedOperatorSession(await readSession());
    if (s.subject !== scope.actor) throw new ClearanceAccessError(401);
    return clearanceSessionEpoch(s);
  };
  if (scope.sessionScope !== undefined && !/^[A-Za-z0-9_-]{8,200}$/.test(scope.sessionScope))
    throw new ClearanceAccessError(403);
  let connection: ClearanceReadConnection | undefined;
  let output: T | undefined;
  let failure: unknown;
  let open = false,
    commitAttempted = false,
    discard = false;
  try {
    const epoch = await identity();
    connection = await pool.connect();
    await connection.query("BEGIN");
    open = true;
    await enterClearanceOperatorRole(connection);
    await connection.query("SET LOCAL statement_timeout = '5s'");
    await connection.query("SET LOCAL lock_timeout = '1s'");
    await connection.query("SELECT set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({
        role: "authenticated",
        sub: scope.actor,
        clearance_subject: scope.actor,
        clearance_session_epoch: String(epoch),
        ...(scope.termId === undefined ? {} : { clearance_term: scope.termId }),
        ...(scope.sessionScope ? { clearance_recovery_scope: scope.sessionScope } : {}),
      }),
    ]);
    const result = structuredClone(await work(connection));
    if ((await identity()) !== epoch) throw new ClearanceAccessError(401);
    commitAttempted = true;
    await connection.query("COMMIT");
    open = false;
    output = result;
  } catch (error) {
    discard = commitAttempted || !open;
    if (connection && open && !commitAttempted) {
      try {
        await connection.query("ROLLBACK");
      } catch {
        discard = true;
      }
    }
    failure = error instanceof ClearanceAccessError ? error : new ClearanceAccessError(503);
  } finally {
    try {
      connection?.release(discard);
    } catch {
      failure = new ClearanceAccessError(503);
    }
  }
  if (failure) throw failure;
  return output as T;
}
