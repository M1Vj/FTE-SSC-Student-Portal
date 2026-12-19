import "server-only";
import type { ClearanceReadConnection, ClearanceReadPool } from "./transaction-read-transport";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { Snapshot } from "./roster-import-plan";
import type { ClearanceGrant } from "./access";
import { ClearanceAccessError, resolveClearanceAccess } from "./access";
import { withClearanceOperatorTransaction } from "./operator-transaction";
import { createConfigurationSqlRepository } from "./configuration-sql-repository";
import type { ClearanceSourceCatalog } from "../../domain/clearance-source-catalog";
import {
  readClearancePaymentPolicy,
  type ClearancePaymentPolicy,
} from "../../domain/clearance-payment-policy";
import type { ConfigurationRepository, ConfigurationState } from "./configuration-store";
import type { projectConfigurationEnvelope } from "../../domain/clearance-configuration";
export const WHOLE_TERM_ROSTER_GROUP = "All verified students imported for this term";
export type OperatorContext = {
  actor: string;
  term: { id: string; label: string };
  templateId: string;
  grants: ClearanceGrant[];
  roster: Snapshot;
  sources: ClearanceSourceCatalog;
  proof: string;
  paymentPolicy?: ClearancePaymentPolicy;
};
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).sort().join() === keys.sort().join();
const text = (v: unknown): v is string =>
  typeof v === "string" && !!v && v.trim() === v && v.length <= 300 && !/[\p{Cc}\p{Cf}]/u.test(v);
function validate(
  value: unknown,
  actor: string,
  scope: { termId: string; templateId: string },
): OperatorContext {
  if (
    !obj(value) ||
    !exact(value, [
      "actor",
      "term",
      "templateId",
      "grants",
      "roster",
      "sources",
      "proof",
      ...(Object.hasOwn(value, "paymentPolicy") ? ["paymentPolicy"] : []),
    ]) ||
    value.actor !== actor ||
    value.templateId !== scope.templateId ||
    !obj(value.term) ||
    !exact(value.term, ["id", "label"]) ||
    value.term.id !== scope.termId ||
    !text(value.term.label) ||
    typeof value.proof !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.proof) ||
    !obj(value.roster) ||
    !exact(value.roster, ["revision", "identities", "memberships"]) ||
    !Number.isSafeInteger(value.roster.revision) ||
    (value.roster.revision as number) < 0 ||
    !Array.isArray(value.roster.identities) ||
    !Array.isArray(value.roster.memberships) ||
    value.roster.identities.length > 5000 ||
    value.roster.identities.length !== value.roster.memberships.length ||
    !obj(value.sources) ||
    !exact(value.sources, ["payments", "attendance"])
  )
    throw new ClearanceAccessError(503);
  const ids = new Set<string>();
  for (const i of value.roster.identities) {
    if (
      !obj(i) ||
      !exact(i, ["studentId", "name"]) ||
      typeof i.studentId !== "string" ||
      !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(i.studentId) ||
      !text(i.name) ||
      ids.has(i.studentId)
    )
      throw new ClearanceAccessError(503);
    ids.add(i.studentId);
  }
  const memberships = new Set<string>();
  for (const m of value.roster.memberships) {
    if (
      !obj(m) ||
      !exact(m, ["termId", "studentId"]) ||
      m.termId !== scope.termId ||
      typeof m.studentId !== "string" ||
      !ids.has(m.studentId) ||
      memberships.has(m.studentId)
    )
      throw new ClearanceAccessError(503);
    memberships.add(m.studentId);
  }
  for (const kind of ["payments", "attendance"] as const) {
    const list = value.sources[kind];
    if (!Array.isArray(list) || list.length > 100) throw new ClearanceAccessError(503);
    const seen = new Set<string>();
    for (const s of list) {
      const n = kind === "payments" ? "version" : "revision";
      if (
        !obj(s) ||
        !exact(
          s,
          kind === "payments"
            ? ["id", "label", "version", "chargeCents"]
            : ["id", "label", "revision"],
        ) ||
        typeof s.id !== "string" ||
        !/^[a-f0-9-]{36}$/.test(s.id) ||
        seen.has(s.id) ||
        !text(s.label) ||
        !Number.isSafeInteger(s[n]) ||
        (s[n] as number) < 1 ||
        (kind === "payments" &&
          (!Number.isSafeInteger(s.chargeCents) ||
            (s.chargeCents as number) < 1 ||
            (s.chargeCents as number) > 100000000))
      )
        throw new ClearanceAccessError(503);
      seen.add(s.id);
    }
  }
  const access = resolveClearanceAccess(actor, scope.termId, value.grants);
  if (Object.hasOwn(value, "paymentPolicy")) readClearancePaymentPolicy(value.paymentPolicy);
  if (!access.canView || !access.canConfigure) throw new ClearanceAccessError(403);
  return structuredClone(value) as unknown as OperatorContext;
}
async function readOn(
  connection: ClearanceReadConnection,
  actor: string,
  scope: { termId: string; templateId: string },
) {
  const r = await connection.query(
    "SELECT public.clearance_operator_context($1::text,$2::text,$3::text) AS result",
    [actor, scope.termId, scope.templateId],
  );
  if (r.rows.length !== 1 || Object.keys(r.rows[0]).join() !== "result")
    throw new ClearanceAccessError(503);
  return validate(r.rows[0].result, actor, scope);
}
export function readOperatorContextOnConnection(
  connection: ClearanceReadConnection,
  actor: string,
  scope: { termId: string; templateId: string },
) {
  return readOn(connection, actor, { termId: scope.termId, templateId: scope.templateId });
}
export function createOperatorContextAccess(
  actor: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: ClearanceReadPool,
  scope: { termId: string; templateId: string },
) {
  const fixed = Object.freeze(structuredClone(scope));
  let context: OperatorContext | null = null,
    busy = false;
  const repository = createConfigurationSqlRepository(
    actor,
    readSession,
    pool,
    async (connection) => {
      context = await readOn(connection, actor, fixed);
    },
  );
  const configured: ConfigurationRepository = {
    async transaction(key, work) {
      if (busy || key.termId !== fixed.termId || key.templateId !== fixed.templateId)
        throw new ClearanceAccessError(403);
      busy = true;
      try {
        return await repository.transaction(key, work);
      } finally {
        context = null;
        busy = false;
      }
    },
  };
  return {
    repository: configured,
    read: () =>
      withClearanceOperatorTransaction(pool, readSession, { actor, termId: fixed.termId }, (c) =>
        readOn(c, actor, fixed),
      ),
    readSetupBootstrap: async (key: { termId: string; templateId: string }) => {
      if (
        !text(key.termId) ||
        !text(key.templateId) ||
        key.termId !== fixed.termId ||
        key.templateId !== fixed.templateId
      )
        throw new ClearanceAccessError(403);
      return withClearanceOperatorTransaction(
        pool,
        readSession,
        { actor, termId: fixed.termId },
        async (c) => {
          const ctx = await readOn(c, actor, fixed);
          const loaded = await c.query(
            "SELECT public.clearance_configuration_lock($1::text,$2::text,$3::text) AS result",
            [actor, fixed.termId, fixed.templateId],
          );
          if (loaded.rows.length !== 1 || Object.keys(loaded.rows[0]).join() !== "result")
            throw new ClearanceAccessError(503);
          const record = loaded.rows[0].result;
          if (
            !obj(record) ||
            !Number.isSafeInteger(record.generation) ||
            (record.generation as number) < 0 ||
            !obj(record.state) ||
            !Array.isArray(record.state.versions) ||
            !Array.isArray(record.state.approvals) ||
            !Array.isArray(record.state.audit)
          )
            throw new ClearanceAccessError(503);
          return {
            configuration: structuredClone(record.state) as unknown as ConfigurationState,
            sourceCatalog: ctx.sources,
            ...(ctx.paymentPolicy === undefined ? {} : { paymentPolicy: ctx.paymentPolicy }),
            rosterSummary: {
              revision: ctx.roster.revision,
              verifiedStudentCount: ctx.roster.identities.length,
            },
          };
        },
      );
    },
    current: () => {
      if (!context) throw new ClearanceAccessError(503);
      return structuredClone(context);
    },
  };
}
export function reviewOperatorConfiguration(
  envelope: ReturnType<typeof projectConfigurationEnvelope>,
  context: OperatorContext,
  actor: string,
) {
  const t = envelope.template,
    p = envelope.planning;
  const paymentPolicy = context.paymentPolicy;
  if (
    paymentPolicy?.mode === "all_payables" &&
    (!paymentPolicy.coverageComplete ||
      !paymentPolicy.approvalSupported ||
      t.requirements.length !== context.sources.payments.length ||
      t.requirements.some((r) => r.kind !== "payment") ||
      context.sources.payments.some(
        (source) => !t.requirements.some((r) => r.sourceId === source.id),
      ) ||
      p.manualVerificationProposals.some((proposal) => proposal.enabled))
  )
    throw new ClearanceAccessError(403);
  if (
    actor !== context.actor ||
    t.termId !== context.term.id ||
    t.id !== context.templateId ||
    p.termLabel !== context.term.label ||
    p.applicableGroupLabels.length !== 1 ||
    p.applicableGroupLabels[0] !== WHOLE_TERM_ROSTER_GROUP ||
    !context.roster.identities.length
  )
    throw new ClearanceAccessError(403);
  for (const r of t.requirements) {
    const proposal = p.manualVerificationProposals.filter((x) => x.requirementId === r.id);
    if (
      proposal.length !== 1 ||
      ((r.kind === "manual" || proposal[0].enabled) && !text(proposal[0].guidance))
    )
      throw new ClearanceAccessError(403);
    if (r.kind === "payment") {
      const source = context.sources.payments.find((x) => x.id === r.sourceId);
      const b = t.sourcePlan?.bindings.find((x) => x.requirementId === r.id);
      if (!source || b?.chargeCents !== source.chargeCents) throw new ClearanceAccessError(403);
    }
    if (r.kind === "attendance" && !context.sources.attendance.some((x) => x.id === r.sourceId))
      throw new ClearanceAccessError(403);
  }
  return {
    authorityReference: `Operator-approved policy ${actor}; context ${context.proof}`,
    reviewedStudentIds: context.roster.identities.map((i) => i.studentId),
  };
}

/** Reads the requested identities and the target term's memberships. */
export async function readOperatorRosterSnapshot(
  actor: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: ClearanceReadPool,
  termId: string,
  studentIds: readonly string[],
): Promise<Snapshot> {
  const ids = [...new Set(studentIds)];
  if (
    !text(termId) ||
    !ids.length ||
    ids.length > 5000 ||
    ids.some((id) => !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(id))
  )
    throw new ClearanceAccessError(403);
  return withClearanceOperatorTransaction(
    pool,
    readSession,
    { actor, termId },
    async (connection) => {
      const response = await connection.query(
        "SELECT public.clearance_roster_snapshot($1::text,$2::text,$3::jsonb) AS result",
        [actor, termId, JSON.stringify(ids)],
      );
      const value = response.rows[0]?.result;
      if (
        response.rows.length !== 1 ||
        Object.keys(response.rows[0]).join() !== "result" ||
        !obj(value) ||
        !exact(value, ["revision", "identities", "memberships"]) ||
        !Number.isSafeInteger(value.revision) ||
        (value.revision as number) < 0 ||
        !Array.isArray(value.identities) ||
        !Array.isArray(value.memberships) ||
        value.identities.length > ids.length ||
        value.memberships.length > 5000
      )
        throw new ClearanceAccessError(503);
      const seen = new Set<string>();
      for (const identity of value.identities) {
        if (
          !obj(identity) ||
          !exact(identity, ["studentId", "name"]) ||
          typeof identity.studentId !== "string" ||
          !ids.includes(identity.studentId) ||
          seen.has(identity.studentId) ||
          !text(identity.name)
        )
          throw new ClearanceAccessError(503);
        seen.add(identity.studentId);
      }
      seen.clear();
      for (const member of value.memberships) {
        if (
          !obj(member) ||
          !exact(member, ["termId", "studentId"]) ||
          member.termId !== termId ||
          typeof member.studentId !== "string" ||
          !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(member.studentId) ||
          seen.has(member.studentId)
        )
          throw new ClearanceAccessError(503);
        seen.add(member.studentId);
      }
      return value as unknown as Snapshot;
    },
  );
}
