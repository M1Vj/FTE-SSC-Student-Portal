import "server-only";
import { clearanceStudentId } from "../../domain/clearance";
import type { ClearanceRecord } from "../../domain/clearance-commands";
import type { ClearanceSourceReaders } from "./evidence-loader";
import { createClearanceDatabaseReaders } from "./database-source-reader";
import { validateClearanceSourcePlan, type ConfiguredClearanceTemplate } from "./source-plan";

export type ScopedSourceRequest = {
  p_case: string;
  p_actor: string;
  p_term: string;
  p_requirement: string;
  p_source: string;
};
/** Trusted authenticated RPC transport, not a generic service-role request or browser body. */
export type ScopedSourceRpc = (input: ScopedSourceRequest) => Promise<unknown>;
const unavailable = () =>
  new Error("Clearance records changed or are unavailable. Reload before reviewing them.");
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw unavailable();
  return v as Record<string, unknown>;
}
/** Inactive bridge. No JWT creation, route mounting, grants or live RPC invocation.
 * Reads remain within loadClearanceSnapshot and writes still need atomic recheck. */
export function createScopedClearanceReaders(
  context: {
    caseId: string;
    subject: string;
    record: ClearanceRecord;
    template: ConfiguredClearanceTemplate;
  },
  rpc: ScopedSourceRpc,
  authorize: Parameters<typeof createClearanceDatabaseReaders>[1],
): ClearanceSourceReaders {
  const frozen = structuredClone(context),
    plan = validateClearanceSourcePlan(frozen.template),
    scope = frozen.record.scope;
  if (
    !plan ||
    plan.status !== "approved" ||
    !/^(env|officer|primary):[^\s]{1,190}$/.test(frozen.subject) ||
    !Number.isSafeInteger(frozen.record.version) ||
    frozen.record.version < 0 ||
    scope.templateId !== frozen.template.id ||
    scope.templateRevision !== frozen.template.revision ||
    scope.termId !== frozen.template.termId
  )
    throw unavailable();
  async function read(kind: "payment" | "attendance", sourceId: string, studentId: string) {
    const canonical = clearanceStudentId(studentId),
      binding = plan!.bindings.find((b) => b.kind === kind && b.sourceId === sourceId);
    if (!binding || canonical !== scope.studentId || !plan!.reviewedStudentIds.includes(canonical))
      throw unavailable();
    // Authorize before any RPC, using a frozen server-owned source mapping.
    await authorize(kind, sourceId, canonical);
    const result = object(
      await rpc({
        p_case: frozen.caseId,
        p_actor: frozen.subject,
        p_term: scope.termId,
        p_requirement: binding.requirementId,
        p_source: sourceId,
      }),
    );
    for (const [key, value] of Object.entries({
      caseId: frozen.caseId,
      caseVersion: frozen.record.version,
      templateId: scope.templateId,
      templateRevision: scope.templateRevision,
      termId: scope.termId,
      studentId: canonical,
      requirementId: binding.requirementId,
      sourceId,
      kind,
      complete: true,
    }))
      if (result[key] !== value) throw unavailable();
    const data = object(result.source);
    const tables: Record<string, unknown[]> = {};
    const list = (v: unknown) => {
      if (!Array.isArray(v) || v.length > 10000) throw unavailable();
      return v;
    };
    if (kind === "payment") {
      tables.council_payables = data.payable === null ? [] : [object(data.payable)];
      tables.council_payment_submissions = list(data.submissions);
    } else {
      tables.event_attendance_events = data.event === null ? [] : [object(data.event)];
      tables.event_attendance_records = list(data.records);
      tables.event_attendance_excuses = list(data.excuses);
      // Registrations are source-fingerprint inputs, not attendance evidence.
      list(data.registrations);
      if (
        !Number.isSafeInteger(data.preparedDevices) ||
        (data.preparedDevices as number) < 0 ||
        (data.preparedDevices as number) > 10000
      )
        throw unavailable();
    }
    const decoder = createClearanceDatabaseReaders(
      async (path) => {
        const [table, query] = path.split("?");
        const rows = tables[table];
        if (!rows) throw unavailable();
        const offset = Number(new URLSearchParams(query).get("offset"));
        return { rows: rows.slice(offset, offset + 500), total: rows.length };
      },
      async () => {},
      {
        sqlSelected: true,
        ...(kind === "attendance"
          ? { preparedCount: async () => data.preparedDevices as number }
          : {}),
      },
    );
    return kind === "payment"
      ? decoder.payment(sourceId, canonical)
      : decoder.attendance(sourceId, canonical);
  }
  return {
    payment: async (source, student) =>
      (await read("payment", source, student)) as Awaited<
        ReturnType<ClearanceSourceReaders["payment"]>
      >,
    attendance: async (source, student) =>
      (await read("attendance", source, student)) as Awaited<
        ReturnType<ClearanceSourceReaders["attendance"]>
      >,
  };
}
