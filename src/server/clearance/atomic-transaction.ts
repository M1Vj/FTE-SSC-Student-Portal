import "server-only";
import { enterClearanceRuntimeRole } from "./runtime-acl";
import { ClearanceAccessError, resolveClearanceAccess } from "./access";
import type { ClearanceExecutionDependencies, ClearanceTransaction } from "./execute";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { ClearanceReadPool } from "./transaction-read-transport";
import { validClearanceSignerName, type ClearanceRecord } from "../../domain/clearance-commands";
import type { ConfiguredClearanceTemplate } from "./source-plan";
import { createScopedClearanceReaders } from "./scoped-source-reader";
import { loadMappedClearanceEvidence } from "./evidence-loader";
import { evaluateClearance } from "../../domain/clearance";
import {
  checkedConfigurationSession,
  clearanceSessionEpoch,
  operatorSessionClaims,
} from "./operator-principal";
const uuid = (id: string) =>
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
/** Inactive fixed-SQL transaction adapter. One exclusive connection holds approved
 * config/roster, source, authorization and case locks through the durable commit.
 * Requires unapplied migration 20261110000005 and an explicitly authorized pool.
 * No route, pool, credentials, grants or activation is installed here. */
export function createAtomicClearanceTransaction(
  actor: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: ClearanceReadPool,
  now: () => string,
  termId?: string,
): ClearanceExecutionDependencies["transaction"] {
  const identity = async () => {
    let s: ExistingClearanceSession | null;
    try {
      s = await readSession();
    } catch {
      throw new ClearanceAccessError(503);
    }
    if (!s || s.subject !== actor) throw new ClearanceAccessError(401);
    return checkedConfigurationSession(s);
  };
  return async (work) => {
    const before = await identity();
    let connection: Awaited<ReturnType<ClearanceReadPool["connect"]>>;
    try {
      connection = await pool.connect();
    } catch {
      throw new ClearanceAccessError(503);
    }
    let open = false,
      commitAttempted = false;
    const current = async () => {
      const s = await identity();
      if (clearanceSessionEpoch(s) !== clearanceSessionEpoch(before))
        throw new ClearanceAccessError(401);
    };
    const resultOf = async (sql: string, values: readonly unknown[]) => {
      const response = await connection.query(sql, values);
      if (response.rows.length !== 1 || !object(response.rows[0].result))
        throw new ClearanceAccessError(503);
      return structuredClone(response.rows[0].result);
    };
    try {
      await connection.query("BEGIN");
      open = true;
      await enterClearanceRuntimeRole(connection);
      await connection.query("SET LOCAL statement_timeout = '5s'");
      await connection.query("SET LOCAL lock_timeout = '1s'");
      await connection.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(operatorSessionClaims(before, termId)),
      ]);
      let loaded:
        | {
            id: string;
            record: ClearanceRecord;
            template: ConfiguredClearanceTemplate;
            grants: unknown;
            sourceRevision: string;
          }
        | undefined;
      let saved = false;
      const tx: ClearanceTransaction = {
        readCase: async (caseId) => {
          await current();
          if (!uuid(caseId) || saved || (loaded && loaded.id !== caseId))
            throw new ClearanceAccessError(403);
          const raw = await resultOf(
            "SELECT public.clearance_read_atomic_case($1::uuid,$2::text) AS result",
            [caseId, actor],
          );
          if (
            raw.caseId !== caseId ||
            !object(raw.record) ||
            !object(raw.template) ||
            (raw.signerName !== undefined && !validClearanceSignerName(raw.signerName)) ||
            typeof raw.evidenceToken !== "string" ||
            !/^[a-f0-9]{64}$/.test(raw.evidenceToken) ||
            typeof raw.transactionToken !== "string" ||
            !/^[a-f0-9]{64}$/.test(raw.transactionToken)
          )
            throw new ClearanceAccessError(503);
          const record = raw.record as unknown as ClearanceRecord,
            template = raw.template as unknown as ConfiguredClearanceTemplate;
          if (
            !Number.isSafeInteger(record.version) ||
            record.version < 0 ||
            !record.scope ||
            record.scope.templateId !== template.id ||
            record.scope.templateRevision !== template.revision ||
            record.scope.termId !== template.termId
          )
            throw new ClearanceAccessError(503);
          if (!resolveClearanceAccess(actor, record.scope.termId, raw.grants).canView)
            throw new ClearanceAccessError(403);
          let sourceIsolationFailed = false;
          const readers = createScopedClearanceReaders(
            { caseId, subject: actor, record, template },
            async (request) => {
              if (sourceIsolationFailed) throw new ClearanceAccessError(503);
              // Source unavailability is represented as unknown evidence, which
              // an authorized officer may explicitly verify off-system. Recover
              // the SQL transaction too: catching a rejected query in JavaScript
              // alone leaves PostgreSQL aborted. Authorization/configuration/
              // roster/source locks acquired by read_atomic_case precede this
              // savepoint and remain held through the guarded decision commit.
              try {
                await connection.query("SAVEPOINT clearance_source_read");
              } catch {
                sourceIsolationFailed = true;
                throw new ClearanceAccessError(503);
              }
              let result: Record<string, unknown>;
              try {
                result = await resultOf(
                  "SELECT public.clearance_read_scoped_source($1::uuid,$2::text,$3::text,$4::text,$5::uuid) AS result",
                  [
                    request.p_case,
                    request.p_actor,
                    request.p_term,
                    request.p_requirement,
                    request.p_source,
                  ],
                );
              } catch (error) {
                try {
                  await connection.query("ROLLBACK TO SAVEPOINT clearance_source_read");
                  await connection.query("RELEASE SAVEPOINT clearance_source_read");
                } catch {
                  sourceIsolationFailed = true;
                }
                throw error;
              }
              try {
                await connection.query("RELEASE SAVEPOINT clearance_source_read");
              } catch {
                sourceIsolationFailed = true;
                throw new ClearanceAccessError(503);
              }
              return result;
            },
            async () => {
              await current();
            },
          );
          const { evidence } = await loadMappedClearanceEvidence(
            record,
            template,
            raw.evidenceToken,
            readers,
            Date.parse(now()),
          );
          // The evidence loader intentionally catches source errors. It must
          // never turn a failed savepoint/recovery operation into permission to
          // continue on a connection whose transaction state is uncertain.
          if (sourceIsolationFailed) throw new ClearanceAccessError(503);
          evaluateClearance(
            template,
            record.scope.studentId,
            evidence,
            record.overrides,
            record.signoffs,
          );
          loaded = {
            id: caseId,
            record: structuredClone(record),
            template: structuredClone(template),
            grants: structuredClone(raw.grants),
            sourceRevision: raw.transactionToken,
          };
          await current();
          return {
            record,
            template,
            evidence,
            sourceRevision: raw.transactionToken,
            ...(validClearanceSignerName(raw.signerName) ? { signerName: raw.signerName } : {}),
          };
        },
        readGrants: async (subject, termId) => {
          await current();
          if (!loaded || subject !== actor || termId !== loaded.record.scope.termId)
            throw new ClearanceAccessError(403);
          return structuredClone(loaded.grants);
        },
        commit: async (input) => {
          const request = structuredClone(input);
          await current();
          if (
            saved ||
            !loaded ||
            request.caseId !== loaded.id ||
            request.actor !== actor ||
            request.expectedVersion !== loaded.record.version ||
            request.expectedSourceRevision !== loaded.sourceRevision
          )
            throw new ClearanceAccessError(403);
          saved = true;
          const result = await resultOf(
            "SELECT public.clearance_commit_case($1::uuid,$2::text,$3::bigint,$4::text,$5::jsonb) AS result",
            [
              request.caseId,
              actor,
              request.expectedVersion,
              request.expectedSourceRevision,
              JSON.stringify(request.record),
            ],
          );
          if (result.caseId !== request.caseId || result.version !== request.expectedVersion + 1)
            throw new ClearanceAccessError(503);
          await current();
          return { caseId: request.caseId, version: request.expectedVersion + 1 };
        },
      };
      const result = await work(tx);
      await current();
      commitAttempted = true;
      await connection.query("COMMIT");
      open = false;
      return structuredClone(result);
    } catch (error) {
      if (open && !commitAttempted) {
        try {
          await connection.query("ROLLBACK");
        } catch {
          /* Destroy below, never retry. */
        }
      }
      if (commitAttempted)
        throw new Error(
          "Clearance commit outcome unknown; recover the original request without replay.",
        );
      if (error instanceof ClearanceAccessError) throw error;
      throw new ClearanceAccessError(503);
    } finally {
      // Destroy even after success: no session-claim state is recycled.
      try {
        connection.release(true);
      } catch {
        /* Disposal failure never repeats a commit. */
      }
    }
  };
}
