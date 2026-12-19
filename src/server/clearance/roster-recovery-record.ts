import "server-only";
import type { RosterApplyRequest } from "./roster-apply";
/** Private server-side journal. No student names, rows, evidence or credentials. */
export type RosterRecoveryRecord = {
  handle: string;
  actor: string;
  sessionScope: string;
  epoch: number | null;
  termId: string;
  stageId: string;
  applicationId: string;
  application: RosterApplyRequest | null;
};
/** Integration contract, not a production storage implementation.
 * insert must durably commit a unique handle before resolving; immutable fields
 * cannot be updated. claimApplication atomically compares the complete original
 * record with application=null and persists the supplied application once only.
 * A false/uncertain result must never trigger application. Reads must be scoped
 * by actor AND server-derived sessionScope; list returns bounded pending handles.
 * Implement with transactional storage and verify restart/multireplica behavior
 * before activation. Never implement this production contract with a process Map.
 */
export type RosterRecoveryJournal = {
  insert(record: RosterRecoveryRecord): Promise<void>;
  claimApplication(record: RosterRecoveryRecord, request: RosterApplyRequest): Promise<boolean>;
  list(
    actor: string,
    sessionScope: string,
    limit: number,
    after?: string,
  ): Promise<RosterRecoveryRecord[]>;
  read(actor: string, sessionScope: string, handle: string): Promise<RosterRecoveryRecord | null>;
};
