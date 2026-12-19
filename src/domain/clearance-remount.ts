import type { ClearanceCase } from "./clearance-workspace";

export function matchesRestoredClearanceScope(
  before: ClearanceCase,
  after: ClearanceCase,
  observedVersion: number,
) {
  return (
    Number.isSafeInteger(observedVersion) &&
    observedVersion >= 0 &&
    after &&
    after.id === before.id &&
    after.studentId === before.studentId &&
    after.evaluation.scope.studentId === before.studentId &&
    after.evaluation.scope.termId === before.evaluation.scope.termId &&
    after.evaluation.scope.templateId === before.evaluation.scope.templateId &&
    after.evaluation.scope.templateRevision === before.evaluation.scope.templateRevision &&
    Number.isSafeInteger(after.revision) &&
    after.revision >= before.revision &&
    after.revision >= observedVersion
  );
}
