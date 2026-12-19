import "server-only";
import {
  applyClearanceCommand,
  type ClearanceCommand,
  type ClearanceRecord,
} from "../../domain/clearance-commands";
import { type ClearanceTemplate, type ClearanceEvidence } from "../../domain/clearance";
import { resolveClearanceAccess, ClearanceAccessError } from "./access";
import {
  bindClearanceAuditCommand,
  canonicalClearanceCaseId,
  clearanceCommandToWire,
} from "./command-binding";

/** Implementations must lock/CAS all evidence, template and permission revisions
 * together with case+audit. An HTTP read followed by a blind write is NOT this
 * transaction. No production adapter is shipped until that contract is verified. */
export type ClearanceTransaction = {
  readCase(caseId: string): Promise<{
    record: ClearanceRecord;
    template: ClearanceTemplate;
    evidence: ClearanceEvidence[];
    sourceRevision: string;
    signerName?: string;
  } | null>;
  readGrants(subject: string, termId: string): Promise<unknown>;
  commit(input: {
    caseId: string;
    expectedVersion: number;
    expectedSourceRevision: string;
    actor: string;
    record: ClearanceRecord;
  }): Promise<{ caseId: string; version: number }>;
};
export type ClearanceExecutionDependencies = {
  authenticatedSubject(): Promise<string | null>;
  assertMutationRequest(): Promise<void>;
  now(): string;
  transaction<T>(work: (tx: ClearanceTransaction) => Promise<T>): Promise<T>;
};

/** Endpoint integration must bound/parse request JSON before calling this.
 * Actor, grants, student identity, template and evidence never come from JSON. */
export async function executeClearanceCommand(
  caseId: string,
  command: ClearanceCommand,
  dependencies: ClearanceExecutionDependencies,
): Promise<{ caseId: string; version: number }> {
  const subject = await dependencies.authenticatedSubject();
  if (!subject) throw new ClearanceAccessError(401);
  caseId = canonicalClearanceCaseId(caseId);
  await dependencies.assertMutationRequest();
  return dependencies.transaction(async (tx) => {
    const loaded = await tx.readCase(caseId);
    // Same response for nonexistent and inaccessible case, no roster enumeration.
    if (!loaded) throw new ClearanceAccessError(403);
    const { record, template, evidence, sourceRevision } = loaded;
    const access = resolveClearanceAccess(
      subject,
      record.scope.termId,
      await tx.readGrants(subject, record.scope.termId),
    );
    if (!access.canView) throw new ClearanceAccessError(403);
    if (typeof sourceRevision !== "string" || !sourceRevision || sourceRevision.length > 512)
      throw new Error("Clearance evidence is unavailable.");
    const next = applyClearanceCommand(
      record,
      template,
      evidence,
      { ...access, signerName: loaded.signerName },
      command,
      dependencies.now(),
    );
    const receipt = await tx.commit({
      caseId,
      expectedVersion: record.version,
      expectedSourceRevision: sourceRevision,
      actor: subject,
      record: bindClearanceAuditCommand(
        next.record,
        caseId,
        subject,
        clearanceCommandToWire(command),
      ),
    });
    if (!receipt || receipt.caseId !== caseId || receipt.version !== next.record.version)
      throw new Error("Clearance saving could not be confirmed.");
    return receipt;
  });
}
