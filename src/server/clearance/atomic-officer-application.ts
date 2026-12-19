import "server-only";
import { ClearanceAccessError } from "./access";
import { openApprovedOfficerApplication } from "./approved-officer-application";
import { createAtomicClearanceTransaction } from "./atomic-transaction";
import type { ClearanceReadPool } from "./transaction-read-transport";
/** Inactive composition root: replaces the injectable command transaction with
 * the fixed-SQL same-connection adapter. Display readers remain authenticated;
 * authoritative locked command reads never trust the display projections.
 * Requires reviewed live host/pool/privileges and DB acceptance before mounting. */
export async function openAtomicOfficerApplication(
  scope: Parameters<typeof openApprovedOfficerApplication>[0],
  deps: Omit<Parameters<typeof openApprovedOfficerApplication>[1], "transaction"> & {
    pool: ClearanceReadPool;
  },
  options: { loadInitialCases?: boolean } = {},
) {
  let session: Awaited<ReturnType<typeof deps.readSession>>;
  try {
    session = await deps.readSession();
  } catch {
    throw new ClearanceAccessError(503);
  }
  if (!session) throw new ClearanceAccessError(401);
  const { pool, ...display } = deps;
  return openApprovedOfficerApplication(
    scope,
    {
      ...display,
      transaction: createAtomicClearanceTransaction(
        session.subject,
        deps.readSession,
        pool,
        deps.now,
        scope.termId,
      ),
    },
    { ...options, transactionFencesApprovedInputs: true },
  );
}
