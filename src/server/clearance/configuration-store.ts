import "server-only";
import { canonicalClearanceJson } from "./canonical-json";
import { createHash } from "node:crypto";
import type { ClearanceConfigurationDraft } from "../../domain/clearance-configuration";
import { validateConfigurationDraft } from "./configuration-draft";
import { CLEARANCE_SIGNOFF } from "../../domain/clearance-configuration";
import { ClearanceAccessError, resolveClearanceAccess } from "./access";
import { checkedConfigurationSession, clearanceSessionEpoch } from "./operator-principal";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import { validateClearanceSourcePlan, type ConfiguredClearanceTemplate } from "./source-plan";

type Envelope = ReturnType<typeof validateConfigurationDraft>;
export type ConfigurationVersion = {
  revision: number;
  digest: string;
  actor: string;
  draft: Envelope;
};
export type ConfigurationApproval = {
  revision: number;
  draftDigest: string;
  digest: string;
  actor: string;
  template: ConfiguredClearanceTemplate;
};
export type ConfigurationState = {
  versions: ConfigurationVersion[];
  approvals: ConfigurationApproval[];
  active: { revision: number; digest: string } | null;
  audit: {
    action: "stage" | "approve" | "publish";
    actor: string;
    revision: number;
    digest: string;
  }[];
};
/** Must lock one template/term exclusively and atomically commit state + audit.
 * Exceptions roll back all changes. Production adapters must enforce DB privileges,
 * uniqueness, session/grant revocation fencing and immutable historical rows.
 * No production adapter is installed by this module. */
export type ConfigurationRepository = {
  transaction<T>(
    key: { templateId: string; termId: string },
    work: (state: ConfigurationState) => Promise<T>,
  ): Promise<T>;
};
type Session = ExistingClearanceSession;
export type ConfigurationDependencies = {
  repository: ConfigurationRepository;
  session(): Promise<Session | null>;
  grants(actor: string, termId: string): Promise<unknown>;
  /** Server policy resolver, never values supplied by request JSON. Must verify every
   * source, charge, group membership and manual-verification proposal. Throw if unresolved. */
  review(
    draft: Envelope,
    actor: string,
  ): Promise<{ authorityReference: string; reviewedStudentIds: string[] }>;
};
const hash = (value: unknown) =>
  createHash("sha256").update(canonicalClearanceJson(value)).digest("hex");
const text = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 200 &&
  v === v.trim() &&
  !/[\p{Cc}\p{Cf}]/u.test(v);
function identity(session: Session | null): Session {
  return checkedConfigurationSession(session);
}

/** Inactive server-owned workflow. All request objects are copied before awaiting.
 * No HTTP route, live connection, migration, grant or operational activation supplied.
 * Configure permission is necessary, not proof that deployment/activation is authorized. */
export function createConfigurationWorkflow(deps: ConfigurationDependencies) {
  async function run<T>(
    key: { templateId: string; termId: string },
    action: (s: ConfigurationState, actor: string) => Promise<T>,
  ) {
    if (!text(key.templateId) || !text(key.termId)) throw new Error("Invalid configuration scope.");
    const initial = identity(await deps.session());
    async function authorized() {
      const current = identity(await deps.session());
      if (
        current.subject !== initial.subject ||
        clearanceSessionEpoch(current) !== clearanceSessionEpoch(initial)
      )
        throw new ClearanceAccessError(401);
      if (
        !resolveClearanceAccess(
          current.subject,
          key.termId,
          await deps.grants(current.subject, key.termId),
        ).canConfigure
      )
        throw new ClearanceAccessError(403);
      const after = identity(await deps.session());
      if (
        after.subject !== initial.subject ||
        clearanceSessionEpoch(after) !== clearanceSessionEpoch(initial)
      )
        throw new ClearanceAccessError(401);
    }
    return deps.repository.transaction(
      { templateId: key.templateId, termId: key.termId },
      async (state) => {
        await authorized();
        const result = await action(state, initial.subject);
        await authorized(); // adapters must additionally fence revocation at database commit
        return structuredClone(result);
      },
    );
  }
  return {
    stage(input: ClearanceConfigurationDraft, expectedRevision: number) {
      const draft = validateConfigurationDraft({
        ...structuredClone(input),
        signoffRoles: [CLEARANCE_SIGNOFF],
      });
      const { id: templateId, termId, revision } = draft.template;
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        revision !== expectedRevision + 1
      )
        throw new Error("Reload the draft revision.");
      return run({ templateId, termId }, async (s, actor) => {
        if ((s.versions.at(-1)?.revision ?? 0) !== expectedRevision)
          throw new Error("Configuration revision conflict.");
        const version: ConfigurationVersion = {
          revision,
          digest: hash(draft),
          actor,
          draft,
        };
        s.versions.push(structuredClone(version));
        s.audit.push({
          action: "stage",
          actor,
          revision,
          digest: version.digest,
        });
        return version;
      });
    },
    approve(input: {
      templateId: string;
      termId: string;
      revision: number;
      draftDigest: string;
      confirm: true;
    }) {
      const request = structuredClone(input);
      return run(request, async (s, actor) => {
        if (request.confirm !== true) throw new Error("Explicit approval confirmation required.");
        const version = s.versions.at(-1);
        if (
          !version ||
          version.revision !== request.revision ||
          version.digest !== request.draftDigest
        )
          throw new Error("Review the exact current draft before approval.");
        if (s.approvals.some((a) => a.revision === request.revision))
          throw new Error("Version already approved; recover its existing receipt.");
        const reviewed = await deps.review(structuredClone(version.draft), actor);
        const template = structuredClone(version.draft.template);
        template.sourcePlan = {
          ...template.sourcePlan!,
          status: "approved",
          approvedBy: actor,
          authorityReference: reviewed.authorityReference,
          reviewedStudentIds: [...reviewed.reviewedStudentIds],
        };
        validateClearanceSourcePlan(template);
        const approval = {
          revision: version.revision,
          draftDigest: version.digest,
          digest: hash(template),
          actor,
          template,
        };
        s.approvals.push(structuredClone(approval));
        s.audit.push({
          action: "approve",
          actor,
          revision: approval.revision,
          digest: approval.digest,
        });
        return approval;
      });
    },
    publish(input: {
      templateId: string;
      termId: string;
      revision: number;
      approvedDigest: string;
      expectedActiveDigest: string | null;
      confirm: true;
    }) {
      const request = structuredClone(input);
      return run(request, async (s, actor) => {
        if (request.confirm !== true) throw new Error("Explicit publish confirmation required.");
        const approval = s.approvals.find(
          (a) => a.revision === request.revision && a.digest === request.approvedDigest,
        );
        if (!approval || s.versions.at(-1)?.revision !== request.revision)
          throw new Error("Review and approve the exact current version before publishing.");
        if ((s.active?.digest ?? null) !== request.expectedActiveDigest)
          throw new Error("Active template changed; reload before publishing.");
        if (s.active?.digest === approval.digest)
          throw new Error("Already published; recover the existing receipt.");
        // Re-resolve policy at publish; approval cannot mask changed membership/policy.
        const version = s.versions.find((v) => v.revision === approval.revision)!;
        const reviewed = await deps.review(structuredClone(version.draft), actor);
        if (
          reviewed.authorityReference !== approval.template.sourcePlan!.authorityReference ||
          JSON.stringify(reviewed.reviewedStudentIds) !==
            JSON.stringify(approval.template.sourcePlan!.reviewedStudentIds)
        )
          throw new Error("Policy or membership changed; create and review a new version.");
        s.active = { revision: approval.revision, digest: approval.digest };
        s.audit.push({
          action: "publish",
          actor,
          revision: approval.revision,
          digest: approval.digest,
        });
        return { active: s.active, template: approval.template };
      });
    },
    read(input: { templateId: string; termId: string }) {
      return run(structuredClone(input), async (s) => s);
    },
  };
}
