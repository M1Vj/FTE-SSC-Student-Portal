import "server-only";
import { enterClearanceOperatorRole } from "./operator-transaction";
import { ClearanceAccessError } from "./access";
import {
  checkedConfigurationSession,
  clearanceSessionEpoch,
  operatorSessionClaims,
} from "./operator-principal";
import type { ClearanceReadPool } from "./transaction-read-transport";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import { validateClearanceSourcePlan, type ConfiguredClearanceTemplate } from "./source-plan";
export type ClearanceInitializationPlan = {
  termId: string;
  templateId: string;
  generation: number;
  revision: number;
  digest: string;
  rosterRevision: number;
  studentIds: string[];
  template: ConfiguredClearanceTemplate;
};
function validPlan(value: unknown): value is ClearanceInitializationPlan {
  try {
    if (!value || typeof value !== "object") return false;
    const p = value as ClearanceInitializationPlan;
    return (
      Object.keys(p).sort().join() ===
        "digest,generation,revision,rosterRevision,studentIds,template,templateId,termId" &&
      [p.generation, p.revision].every((n) => Number.isSafeInteger(n) && n > 0) &&
      Number.isSafeInteger(p.rosterRevision) &&
      p.rosterRevision >= 0 &&
      typeof p.digest === "string" &&
      /^[a-f0-9]{64}$/.test(p.digest) &&
      Array.isArray(p.studentIds) &&
      p.studentIds.length > 0 &&
      p.studentIds.length <= 1000 &&
      new Set(p.studentIds).size === p.studentIds.length &&
      p.studentIds.every((s) => typeof s === "string" && /^[A-Z0-9][A-Z0-9-]{0,39}$/.test(s)) &&
      !!p.template &&
      p.template.id === p.templateId &&
      p.template.termId === p.termId &&
      p.template.revision === p.revision &&
      validateClearanceSourcePlan(p.template)?.status === "approved"
    );
  } catch {
    return false;
  }
}
function validReceipt(
  value: unknown,
  term: string,
  template: string,
  id: string,
): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    Object.keys(r).sort().join() ===
      "historicalReceipt,insertedCases,requestId,reviewedCases,revision,templateId,termId" &&
    r.requestId === id &&
    r.termId === term &&
    r.templateId === template &&
    r.historicalReceipt === true &&
    Number.isSafeInteger(r.revision) &&
    (r.revision as number) > 0 &&
    Number.isSafeInteger(r.insertedCases) &&
    (r.insertedCases as number) >= 0 &&
    Number.isSafeInteger(r.reviewedCases) &&
    (r.reviewedCases as number) > 0 &&
    (r.reviewedCases as number) <= 1000 &&
    (r.insertedCases as number) <= (r.reviewedCases as number)
  );
}
function validRecovery(value: unknown, term: string, template: string, id: string) {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    Object.keys(r).sort().join() === "automaticRetryAllowed,receipt,status" &&
    r.automaticRetryAllowed === false &&
    (r.status === "unknown"
      ? r.receipt === null
      : r.status === "committed" && validReceipt(r.receipt, term, template, id))
  );
}
/** Explicit inactive initialization capability. Never called by reads/approval.
 * Supplied pool must already be authorized. No credentials/grants or retries. */
export function createClearanceInitialization(
  actor: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: ClearanceReadPool,
) {
  async function identity() {
    const s = checkedConfigurationSession(await readSession());
    if (s.subject !== actor) throw new ClearanceAccessError(401);
    return s;
  }
  async function run(
    term: string,
    template: string,
    request?: {
      id: string;
      plan: ClearanceInitializationPlan;
      confirmed: true;
    },
    recoveryId?: string,
  ) {
    if (
      [term, template].some(
        (s) =>
          typeof s !== "string" ||
          !s ||
          s.length > 200 ||
          s !== s.trim() ||
          /[\p{Cc}\p{Cf}]/u.test(s),
      )
    )
      throw new ClearanceAccessError(403);
    const before = await identity();
    let c: Awaited<ReturnType<ClearanceReadPool["connect"]>> | undefined;
    let begun = false,
      commitAttempted = false,
      discard = false;
    let output: unknown;
    let failed = false;
    try {
      c = await pool.connect();
      await c.query("BEGIN");
      begun = true;
      await enterClearanceOperatorRole(c);
      await c.query("SET LOCAL statement_timeout = '5s'");
      await c.query("SET LOCAL lock_timeout = '1s'");
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(operatorSessionClaims(before, term)),
      ]);
      const result = await c.query(
        recoveryId
          ? "SELECT public.clearance_recover_initialization($1::text,$2::text,$3::text,$4::text) AS result"
          : request
            ? "SELECT public.clearance_initialize($1::text,$2::text,$3::text,$4::text,$5::jsonb,$6::boolean) AS result"
            : "SELECT public.clearance_initialization_plan($1::text,$2::text,$3::text) AS result",
        recoveryId
          ? [actor, term, template, recoveryId]
          : request
            ? [actor, term, template, request.id, JSON.stringify(request.plan), true]
            : [actor, term, template],
      );
      const value = result.rows[0]?.result;
      if (
        result.rows.length !== 1 ||
        (!request &&
          !recoveryId &&
          (!validPlan(value) || value.termId !== term || value.templateId !== template)) ||
        (recoveryId && !validRecovery(value, term, template, recoveryId)) ||
        (request &&
          (!validReceipt(value, term, template, request.id) ||
            value.revision !== request.plan.revision ||
            value.reviewedCases !== request.plan.studentIds.length))
      )
        throw new ClearanceAccessError(503);
      const after = await identity();
      if (clearanceSessionEpoch(after) !== clearanceSessionEpoch(before))
        throw new ClearanceAccessError(401);
      output = structuredClone(value);
      commitAttempted = true;
      await c.query("COMMIT");
      begun = false;
    } catch {
      discard = commitAttempted || !begun;
      if (c && begun && !commitAttempted) {
        try {
          await c.query("ROLLBACK");
        } catch {
          discard = true;
        }
      }
      failed = true;
    } finally {
      if (c) {
        try {
          c.release(discard);
        } catch {
          failed = true;
        }
      }
    }
    if (failed) throw new ClearanceAccessError(503);
    return output;
  }
  return {
    async recover(term: string, template: string, id: string) {
      if (typeof id !== "string" || !id.trim() || id.length > 128 || /[\p{Cc}\p{Cf}]/u.test(id))
        throw new ClearanceAccessError(403);
      return run(term, template, undefined, id);
    },
    async plan(term: string, template: string) {
      return (await run(term, template)) as ClearanceInitializationPlan;
    },
    async confirm(
      id: string,
      input: ClearanceInitializationPlan,
      confirmation: { reviewedExactStudents: true; initializeEmptyCases: true },
    ) {
      const plan = structuredClone(input);
      if (
        !validPlan(plan) ||
        typeof id !== "string" ||
        !id.trim() ||
        id.length > 128 ||
        /[\p{Cc}\p{Cf}]/u.test(id) ||
        !confirmation ||
        Object.keys(confirmation).sort().join() !== "initializeEmptyCases,reviewedExactStudents" ||
        confirmation.reviewedExactStudents !== true ||
        confirmation.initializeEmptyCases !== true
      )
        throw new ClearanceAccessError(403);
      return run(plan.termId, plan.templateId, { id, plan, confirmed: true });
    },
  };
}
