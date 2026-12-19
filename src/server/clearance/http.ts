import "server-only";
import { createHash } from "node:crypto";
import { evaluateClearance } from "../../domain/clearance";
import { ClearanceCommandError, applyClearanceCommand } from "../../domain/clearance-commands";
import { ClearanceAccessError, resolveClearanceAccess } from "./access";
import { type ClearanceExecutionDependencies } from "./execute";
import { readClearanceCommand } from "./request";
import { bindClearanceAuditCommand, canonicalClearanceCaseId } from "./command-binding";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
/** Not a mounted route. Activation requires a trusted session/origin/rate guard,
 * source-bound transactional adapter and approved database concurrency checks.
 * Receipt is not a fresh UI projection; reload evidence before advancing queues. */
export async function clearanceMutationResponse(
  request: Request,
  caseId: string,
  dependencies: ClearanceExecutionDependencies,
): Promise<Response> {
  try {
    const subject = await dependencies.authenticatedSubject();
    if (!subject) throw new ClearanceAccessError(401);
    // CSRF/origin and rate checks precede body parsing and all database reads.
    await dependencies.assertMutationRequest();
    caseId = canonicalClearanceCaseId(caseId);
    const command = await readClearanceCommand(request);
    const receipt = await dependencies.transaction(async (tx) => {
      const loaded = await tx.readCase(caseId);
      if (!loaded) throw new ClearanceAccessError(403);
      const { record, template, evidence, sourceRevision } = loaded;
      const access = resolveClearanceAccess(
        subject,
        record.scope.termId,
        await tx.readGrants(subject, record.scope.termId),
      );
      if (!access.canView) throw new ClearanceAccessError(403);
      if (typeof sourceRevision !== "string" || !sourceRevision || sourceRevision.length > 512)
        throw new ClearanceAccessError(503);
      const current = evaluateClearance(
        template,
        record.scope.studentId,
        evidence,
        record.overrides,
        record.signoffs,
      );
      const digest = createHash("sha256").update(current.evaluationToken, "utf8").digest("hex");
      if (digest !== command.expectedEvaluationDigest)
        throw new ClearanceCommandError("Supporting evidence changed. Reload and review.", 409);
      const next = applyClearanceCommand(
        record,
        template,
        evidence,
        { ...access, signerName: loaded.signerName },
        { ...command, expectedEvaluationToken: current.evaluationToken },
        dependencies.now(),
      );
      const saved = await tx.commit({
        caseId,
        expectedVersion: record.version,
        expectedSourceRevision: sourceRevision,
        actor: subject,
        record: bindClearanceAuditCommand(next.record, caseId, subject, command),
      });
      if (!saved || saved.caseId !== caseId || saved.version !== next.record.version)
        throw new ClearanceAccessError(503);
      return saved;
    });
    return Response.json(
      { ...receipt, requestId: command.requestId, reloadRequired: true },
      { headers },
    );
  } catch (error) {
    const known = error instanceof ClearanceAccessError || error instanceof ClearanceCommandError;
    return Response.json(
      {
        error: known
          ? error.message
          : "Clearance saving could not be confirmed. Reload before retrying.",
      },
      { status: known ? error.status : 503, headers },
    );
  }
}
