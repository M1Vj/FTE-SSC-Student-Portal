import "server-only";
import {
  createClearanceDisplaySnapshot,
  displayCaseSql,
  displayContextSql,
  displaySourceSql,
} from "./display-snapshot";
import { enterClearanceRuntimeRole } from "./runtime-acl";
import { ClearanceAccessError } from "./access";
import type {
  OfficerApplicationScope,
  OfficerApplicationDependencies,
} from "./officer-application";
import type { ApprovedOfficerInputs } from "./approved-officer-application";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { ClearanceReadPool } from "./transaction-read-transport";
import type { ClearanceRecord } from "../../domain/clearance-commands";
import type { ConfiguredClearanceTemplate } from "./source-plan";
import { createScopedClearanceReaders } from "./scoped-source-reader";
import type { ClearanceFenceRpc } from "./durable-fence";
import type { ClearanceRecoveryRpc } from "./request-recovery";
import {
  checkedConfigurationSession,
  clearanceSessionEpoch,
  operatorSessionClaims,
} from "./operator-principal";

type Dependencies = {
  readSession(): Promise<ExistingClearanceSession | null>;
  pool: ClearanceReadPool;
  now(): string;
  afterCaseId?: string;
};
const uuid = (x: unknown): x is string =>
  typeof x === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
/** Fixed-SQL, request-scoped operational adapters. No connection, privileges,
 * credentials, cases or operational template are created here. Reads use BEGIN,
 * not READ ONLY, because authorization/source RPCs acquire row/table locks. */
export function createOperationalClearanceReaders(
  input: OfficerApplicationScope,
  deps: Dependencies,
) {
  const scope = structuredClone(input);
  let expected: ExistingClearanceSession | undefined;
  const freshIdentity = async () => {
    const s = checkedConfigurationSession(await deps.readSession());
    if (!/^(officer|primary):[a-f0-9-]{36}$/.test(s.subject)) throw new ClearanceAccessError(401);
    if (
      expected &&
      (s.subject !== expected.subject ||
        clearanceSessionEpoch(s) !== clearanceSessionEpoch(expected))
    )
      throw new ClearanceAccessError(401);
    expected ??= { ...s };
    return { ...s };
  };
  const display = createClearanceDisplaySnapshot(scope, deps.pool, freshIdentity);
  const identity = async () => display.lockedSession() ?? freshIdentity();
  const run = async (
    sql: string,
    values: readonly unknown[],
    actor?: string,
    authorizedCaseId?: string,
  ): Promise<unknown> => {
    if (display.isActive()) return display.read(sql, values, actor);
    const s = await identity();
    if (actor !== undefined && actor !== s.subject) throw new ClearanceAccessError(403);
    let connection: Awaited<ReturnType<ClearanceReadPool["connect"]>> | undefined;
    let begun = false,
      commitAttempted = false,
      discard = false;
    let output: unknown;
    let failure: ClearanceAccessError | undefined;
    try {
      connection = await deps.pool.connect();
      await connection.query("BEGIN");
      begun = true;
      await enterClearanceRuntimeRole(connection);
      await connection.query("SET LOCAL statement_timeout = '5s'");
      await connection.query("SET LOCAL lock_timeout = '1s'");
      await connection.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(operatorSessionClaims(s, scope.termId)),
      ]);
      if (authorizedCaseId !== undefined) {
        if (!uuid(authorizedCaseId) || actor !== s.subject) throw new ClearanceAccessError(403);
        const authorized = await connection.query(displayCaseSql, [authorizedCaseId, s.subject]);
        if (authorized.rows.length !== 1) throw new ClearanceAccessError(503);
        checkedCase(authorizedCaseId, authorized.rows[0].result);
      }
      const r = await connection.query(sql, values);
      if (r.rows.length !== 1 || !Object.hasOwn(r.rows[0], "result") || r.rows[0].result == null)
        throw Error("Invalid read response");
      const result = structuredClone(r.rows[0].result);
      await identity();
      commitAttempted = true;
      await connection.query("COMMIT");
      begun = false;
      await identity();
      output = result;
    } catch (e) {
      discard = !begun || commitAttempted;
      if (connection && begun && !commitAttempted) {
        try {
          await connection.query("ROLLBACK");
          discard = false;
        } catch {
          discard = true;
        }
      }
      failure = e instanceof ClearanceAccessError ? e : new ClearanceAccessError(503);
    } finally {
      if (connection) {
        try {
          connection.release(discard);
        } catch {
          failure = new ClearanceAccessError(503);
        }
      }
    }
    if (failure) throw failure;
    return output;
  };
  const context = async (
    operation: "inputs" | "cases" | "student" | "grants",
    caseId: string | null = null,
    after: string | null = null,
  ) => {
    const s = await identity();
    return run(
      displayContextSql,
      [s.subject, scope.termId, scope.templateId, scope.templateRevision, operation, caseId, after],
      s.subject,
    );
  };
  const studentCases = new Map<string, string>();
  const checkedCase = (id: string, r: unknown) => {
    if (
      !object(r) ||
      r.caseId !== id ||
      !object(r.record) ||
      !object(r.record.scope) ||
      !object(r.template) ||
      !Array.isArray(r.grants) ||
      r.record.scope.termId !== scope.termId ||
      r.record.scope.templateId !== scope.templateId ||
      r.record.scope.templateRevision !== scope.templateRevision ||
      typeof r.evidenceToken !== "string" ||
      !/^[a-f0-9]{64}$/.test(r.evidenceToken) ||
      typeof r.transactionToken !== "string" ||
      !/^[a-f0-9]{64}$/.test(r.transactionToken)
    )
      throw new ClearanceAccessError(503);
    studentCases.set(String(r.record.scope.studentId), id);
    return r;
  };
  const readCase = async (id: string) => {
    if (!uuid(id)) throw new ClearanceAccessError(403);
    const s = await identity();
    return checkedCase(id, await run(displayCaseSql, [id, s.subject], s.subject));
  };
  const sourceFor = async (studentId: string) => {
    const id = studentCases.get(studentId);
    if (!id) throw new ClearanceAccessError(403);
    const r = await readCase(id);
    const session = await identity();
    return createScopedClearanceReaders(
      {
        caseId: id,
        subject: session.subject,
        record: r.record as unknown as ClearanceRecord,
        template: r.template as unknown as ConfiguredClearanceTemplate,
      },
      async (request) =>
        run(
          displaySourceSql,
          [
            request.p_case,
            request.p_actor,
            request.p_term,
            request.p_requirement,
            request.p_source,
          ],
          request.p_actor,
        ),
      async () => {
        await identity();
      },
    );
  };
  const fence: ClearanceFenceRpc = async (r) => {
    if (!uuid(r.p_case)) throw new ClearanceAccessError(403);
    // Keep the exact-case proof and dedicated fence operation on the same
    // connection, retaining its source/account/grant/config locks through the
    // observer/admission. No display cache authorizes a fence operation.
    return r.operation === "inspect"
      ? run(
          "SELECT public.clearance_inspect_fence($1::uuid,$2::text) AS result",
          [r.p_case, r.p_actor],
          r.p_actor,
          r.p_case,
        )
      : run(
          "SELECT public.clearance_prepare_request($1::uuid,$2::text,$3::text,$4::text,$5::bigint) AS result",
          [r.p_case, r.p_actor, r.p_request, r.p_digest, r.p_expected_version],
          r.p_actor,
          r.p_case,
        );
  };
  const recovery: ClearanceRecoveryRpc = async (r) => {
    return run(
      "SELECT public.clearance_recover_request($1::uuid,$2::text,$3::text,$4::text,$5::bigint) AS result",
      [r.p_case, r.p_actor, r.p_request, r.p_digest, r.p_expected_version],
      r.p_actor,
      r.p_case,
    );
  };
  let pageInfo = {
    nextCursor: null as string | null,
    hasMore: false,
    pageSize: 25 as const,
  };
  return {
    withDisplaySnapshot: display.withDisplaySnapshot,
    withDisplayCase: display.withDisplayCase,
    readPageInfo: () => ({ ...pageInfo }),
    listCaseIds: async (actor: string, requested: Readonly<OfficerApplicationScope>) => {
      const s = await identity();
      if (actor !== s.subject || JSON.stringify(requested) !== JSON.stringify(scope))
        throw new ClearanceAccessError(403);
      const after = deps.afterCaseId ?? null;
      if (after !== null && !uuid(after)) throw new ClearanceAccessError(403);
      const rows = await context("cases", null, after);
      if (
        !Array.isArray(rows) ||
        rows.length > 26 ||
        rows.some(
          (id, i) => !uuid(id) || (i > 0 && id <= rows[i - 1]) || (after !== null && id <= after),
        )
      )
        throw new ClearanceAccessError(503);
      const ids = rows.slice(0, 25) as string[];
      pageInfo = {
        nextCursor: rows.length > 25 ? ids.at(-1)! : null,
        hasMore: rows.length > 25,
        pageSize: 25 as const,
      };
      return ids;
    },
    readStudent: async (id: string, actor: string) => {
      const s = await identity();
      if (actor !== s.subject || !uuid(id)) throw new ClearanceAccessError(403);
      if (display.isActive()) {
        // inputs is already exact-case scoped and locked by the atomic case
        // read. Reuse its canonical identity instead of reading it a third time.
        const inputs = (await context("inputs", id)) as ApprovedOfficerInputs;
        if (!Array.isArray(inputs?.roster?.identities) || inputs.roster.identities.length !== 1)
          throw new ClearanceAccessError(503);
        const student = inputs.roster.identities[0];
        return { studentId: student.studentId, name: student.name, program: "", year: "" };
      }
      return (await context("student", id)) as Awaited<
        ReturnType<OfficerApplicationDependencies["readStudent"]>
      >;
    },
    snapshot: {
      tokens: async (id: string, actor: string) => {
        const s = await identity();
        if (actor !== s.subject) throw new ClearanceAccessError(403);
        const r = await readCase(id);
        return {
          evidenceToken: r.evidenceToken as string,
          transactionToken: r.transactionToken as string,
        };
      },
      case: async (id: string) => {
        const r = await readCase(id);
        return {
          record: r.record,
          template: r.template,
        } as NonNullable<Awaited<ReturnType<OfficerApplicationDependencies["snapshot"]["case"]>>>;
      },
      grants: async (actor: string, term: string) => {
        const s = await identity();
        if (actor !== s.subject || term !== scope.termId) throw new ClearanceAccessError(403);
        if (display.isActive()) {
          const id = display.currentCaseId();
          if (!id) throw new ClearanceAccessError(403);
          // The atomic response includes these same current grants under the
          // same authorization lock. Never use this path for a later mutation.
          return (await readCase(id)).grants;
        }
        return context("grants");
      },
    },
    sources: {
      payment: async (sourceId: string, studentId: string) =>
        (await sourceFor(studentId)).payment(sourceId, studentId),
      attendance: async (sourceId: string, studentId: string) =>
        (await sourceFor(studentId)).attendance(sourceId, studentId),
    },
    fence,
    recovery,
    resolution: {
      inspect: (caseId: string, actor: string) =>
        run(
          "SELECT public.clearance_inspect_request_resolution($1::uuid,$2::text) AS result",
          [caseId, actor],
          actor,
        ),
      cancel: (
        request: import("../../domain/clearance-request-resolution").CancelPendingClearanceRequest,
        actor: string,
      ) =>
        run(
          "SELECT public.clearance_cancel_pending_request($1::uuid,$2::text,$3::text,$4::bigint,$5::text,$6::boolean) AS result",
          [
            request.caseId,
            actor,
            request.requestId,
            request.expectedVersion,
            request.reason,
            request.confirmed,
          ],
          actor,
        ),
    },
    readApprovedInputs: async (caseId?: string) => {
      if (caseId !== undefined && !uuid(caseId)) throw new ClearanceAccessError(403);
      return (await context("inputs", caseId ?? null)) as ApprovedOfficerInputs;
    },
  };
}
