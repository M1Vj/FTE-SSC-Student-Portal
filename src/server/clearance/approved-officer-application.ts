import "server-only";
import { canonicalClearanceJson } from "./canonical-json";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ClearanceAccessError } from "./access";
import {
  openOfficerApplication,
  type OfficerApplicationDependencies,
  type OfficerApplicationScope,
} from "./officer-application";
import { validateClearanceSourcePlan } from "./source-plan";
import type { ConfigurationApproval } from "./configuration-store";
import type { Snapshot } from "./roster-import-plan";

/** Server-owned projection, not an activation signal or a browser input. Reading
 * configuration must have its own read permission; do not grant configure to an
 * ordinary officer just to call the configuration authoring workflow's read(). */
export type ApprovedOfficerInputs = {
  configuration: {
    active: { revision: number; digest: string };
    approval: ConfigurationApproval;
  };
  roster: Snapshot;
};
/** Inactive integration boundary. No copying into operational template tables.
 * The trusted snapshot reader must already return the exact approved template.
 * Atomic production commits must fence these configuration/membership revisions
 * too; these precommit observations are not database locks or live activation. */
export async function openApprovedOfficerApplication(
  scope: OfficerApplicationScope,
  deps: OfficerApplicationDependencies & {
    readApprovedInputs(caseId?: string): Promise<ApprovedOfficerInputs>;
  },
  options: {
    loadInitialCases?: boolean;
    transactionFencesApprovedInputs?: boolean;
  } = {},
) {
  scope = Object.freeze(structuredClone(scope));
  const checked = async (caseId?: string) => {
    const inputs = structuredClone(await deps.readApprovedInputs(caseId));
    const { active, approval } = inputs.configuration;
    const t = approval.template;
    const plan = validateClearanceSourcePlan(t);
    if (
      !plan ||
      plan.status !== "approved" ||
      t.id !== scope.templateId ||
      t.termId !== scope.termId ||
      t.revision !== scope.templateRevision ||
      active.revision !== approval.revision ||
      approval.revision !== t.revision ||
      active.digest !== approval.digest ||
      createHash("sha256").update(canonicalClearanceJson(t)).digest("hex") !== approval.digest ||
      !Number.isSafeInteger(inputs.roster.revision) ||
      inputs.roster.revision < 0 ||
      !Array.isArray(inputs.roster.identities) ||
      !Array.isArray(inputs.roster.memberships)
    )
      throw new ClearanceAccessError(503);
    return inputs;
  };
  const assertCase = (
    inputs: ApprovedOfficerInputs,
    loaded: Awaited<ReturnType<OfficerApplicationDependencies["snapshot"]["case"]>>,
  ) => {
    if (!loaded || !isDeepStrictEqual(loaded.template, inputs.configuration.approval.template))
      throw new ClearanceAccessError(503);
    const id = loaded.record.scope.studentId;
    if (
      inputs.roster.identities.filter((i) => i.studentId === id).length !== 1 ||
      inputs.roster.memberships.filter((m) => m.termId === scope.termId && m.studentId === id)
        .length !== 1
    )
      throw new ClearanceAccessError(403);
    return loaded;
  };
  return openOfficerApplication(
    scope,
    {
      ...deps,
      snapshot: {
        ...deps.snapshot,
        case: async (id) => assertCase(await checked(id), await deps.snapshot.case(id)),
      },
      transaction: options.transactionFencesApprovedInputs
        ? deps.transaction
        : (work) =>
            deps.transaction(async (tx) => {
              const before = await checked();
              return work({
                ...tx,
                readCase: async (id) => {
                  const loaded = await tx.readCase(id);
                  assertCase(before, loaded);
                  return loaded;
                },
                commit: async (request) => {
                  const after = await checked();
                  if (!isDeepStrictEqual(before, after)) throw new ClearanceAccessError(503);
                  return tx.commit(request);
                },
              });
            }),
    },
    options,
  );
}
