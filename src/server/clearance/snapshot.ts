import "server-only";
import {
  evaluateClearance,
  type ClearanceEvidence,
  type ClearanceTemplate,
} from "../../domain/clearance";
import { type ClearanceRecord } from "../../domain/clearance-commands";
import { resolveClearanceAccess, ClearanceAccessError } from "./access";

type Tokens = { evidenceToken: string; transactionToken: string };
export type ClearanceSnapshotReader = {
  /** All callbacks are trusted server adapters, never request JSON. Reads must be uncached. */
  tokens(caseId: string, subject: string): Promise<Tokens>;
  case(caseId: string): Promise<{
    record: ClearanceRecord;
    template: ClearanceTemplate;
  } | null>;
  grants(subject: string, termId: string): Promise<unknown>;
  evidence(
    record: ClearanceRecord,
    template: ClearanceTemplate,
    evidenceToken: string,
  ): Promise<ClearanceEvidence[]>;
};
function valid(tokens: Tokens) {
  return (
    tokens &&
    /^[a-f0-9]{64}$/.test(tokens.evidenceToken) &&
    /^[a-f0-9]{64}$/.test(tokens.transactionToken)
  );
}
/** Detect mixed snapshots; commit must still recheck source AND case revisions atomically.
 * A successful read is not a write lock or permission to activate the mutation RPC. */
export async function loadClearanceSnapshot(
  caseId: string,
  subject: string,
  reader: ClearanceSnapshotReader,
) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(caseId) || !/^(env|officer|primary):.+/.test(subject))
    throw new ClearanceAccessError(403);
  const before = await reader.tokens(caseId, subject);
  if (!valid(before)) throw new ClearanceAccessError(503);
  const loaded = await reader.case(caseId);
  if (!loaded) throw new ClearanceAccessError(403);
  if (
    !Number.isSafeInteger(loaded.record.version) ||
    loaded.record.version < 0 ||
    loaded.record.scope.templateId !== loaded.template.id ||
    loaded.record.scope.templateRevision !== loaded.template.revision ||
    loaded.record.scope.termId !== loaded.template.termId
  )
    throw new ClearanceAccessError(503);
  const access = resolveClearanceAccess(
    subject,
    loaded.record.scope.termId,
    await reader.grants(subject, loaded.record.scope.termId),
  );
  if (!access.canView) throw new ClearanceAccessError(403);
  const evidence = await reader.evidence(loaded.record, loaded.template, before.evidenceToken);
  if (
    !Array.isArray(evidence) ||
    evidence.some((item) => item.sourceToken !== before.evidenceToken)
  )
    throw new ClearanceAccessError(503);
  const evaluation = evaluateClearance(
    loaded.template,
    loaded.record.scope.studentId,
    evidence,
    loaded.record.overrides,
    loaded.record.signoffs,
  );
  const current = await reader.case(caseId);
  const after = await reader.tokens(caseId, subject);
  if (
    !current ||
    current.record.version !== loaded.record.version ||
    !valid(after) ||
    after.transactionToken !== before.transactionToken ||
    after.evidenceToken !== before.evidenceToken
  )
    throw new ClearanceAccessError(503);
  return { ...loaded, evidence, access, evaluation, sourceRevision: before.transactionToken };
}
