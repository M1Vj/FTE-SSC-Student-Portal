import "server-only";
import { createClearancePostgresPool } from "./postgres-pool";
import { clearanceSetupScope } from "./installed-runtime";
import { guardClearanceOperatorRequest } from "./runtime-guard";
import { readOperatorSession, recordOperatorSessionActivity } from "./operator-session";
import {
  exactOperatorFields,
  isOperatorDigest,
  isOperatorObject,
  isOperatorUuid,
  type OperatorScope,
  type OperatorSession,
} from "./operator-http";
import { rosterSettingsHttpResponse } from "./roster-settings-http";
import {
  createOperatorContextAccess,
  readOperatorContextOnConnection,
  readOperatorRosterSnapshot,
} from "./operator-context";
import { createRosterSetup } from "./roster-setup";
import { withClearanceOperatorTransaction } from "./operator-transaction";
import { checkedOperatorSession, clearanceSessionEpoch } from "./operator-principal";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import { ClearanceAccessError } from "./access";

function validatedRosterReadStatus(
  value: unknown,
  handle: string,
  actor: string,
  sessionScope: string,
  epoch: number,
  termId: string,
  stageId: string,
  applicationId: string,
): "unknown" | "expired" | "pending" | "applied" | "review" {
  if (!isOperatorObject(value) || typeof value.status !== "string")
    throw new ClearanceAccessError(503);
  switch (value.status) {
    case "unknown":
    case "expired":
      if (
        !exactOperatorFields(value, ["status", "automaticRetryAllowed"]) ||
        value.automaticRetryAllowed !== false
      )
        throw new ClearanceAccessError(503);
      return value.status;
    case "pending":
      if (
        !exactOperatorFields(value, ["status", "handle", "receipt", "automaticRetryAllowed"]) ||
        value.handle !== handle ||
        value.automaticRetryAllowed !== false ||
        !isOperatorObject(value.receipt) ||
        !exactOperatorFields(value.receipt, ["status", "automaticRetryAllowed"]) ||
        value.receipt.status !== "unknown" ||
        value.receipt.automaticRetryAllowed !== false
      )
        throw new ClearanceAccessError(503);
      return "pending";
    case "applied": {
      const r = value.receipt;
      if (
        !exactOperatorFields(value, ["status", "handle", "receipt", "automaticRetryAllowed"]) ||
        value.handle !== handle ||
        value.automaticRetryAllowed !== false ||
        !isOperatorObject(r) ||
        !exactOperatorFields(r, [
          "status",
          "requestId",
          "planId",
          "digest",
          "revision",
          "insertedIdentities",
          "insertedMemberships",
          "historicalReceipt",
        ]) ||
        r.status !== "applied" ||
        !isOperatorUuid(r.requestId) ||
        !isOperatorUuid(r.planId) ||
        !isOperatorDigest(r.digest) ||
        ![r.revision, r.insertedIdentities, r.insertedMemberships].every(
          (n) => Number.isSafeInteger(n) && (n as number) >= 0,
        ) ||
        r.historicalReceipt !== true
      )
        throw new ClearanceAccessError(503);
      return "applied";
    }
    case "review": {
      if (
        !exactOperatorFields(value, [
          "status",
          "handle",
          "digest",
          "expiresAt",
          "rows",
          "newIdentities",
          "newMemberships",
          "journal",
          "request",
        ]) ||
        value.handle !== handle ||
        !isOperatorDigest(value.digest) ||
        typeof value.expiresAt !== "string" ||
        !Number.isFinite(Date.parse(value.expiresAt)) ||
        !Array.isArray(value.rows) ||
        value.rows.length < 1 ||
        value.rows.length > 5000 ||
        ![value.newIdentities, value.newMemberships].every(
          (n) =>
            Number.isSafeInteger(n) &&
            (n as number) >= 0 &&
            (n as number) <= (value.rows as unknown[]).length,
        )
      )
        throw new ClearanceAccessError(503);
      const seenRows = new Set<string>();
      for (const row of value.rows) {
        if (
          !isOperatorObject(row) ||
          !exactOperatorFields(row, ["sourceRow", "studentId", "name"]) ||
          !Number.isSafeInteger(row.sourceRow) ||
          (row.sourceRow as number) < 1 ||
          typeof row.studentId !== "string" ||
          !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(row.studentId) ||
          seenRows.has(row.studentId) ||
          typeof row.name !== "string" ||
          !row.name.trim() ||
          row.name.length > 160 ||
          /[\p{Cc}\p{Cf}]/u.test(row.name)
        )
          throw new ClearanceAccessError(503);
        seenRows.add(row.studentId);
      }
      const j = value.journal,
        r = value.request;
      if (
        !isOperatorObject(j) ||
        !exactOperatorFields(j, [
          "handle",
          "actor",
          "sessionScope",
          "epoch",
          "termId",
          "stageId",
          "applicationId",
          "application",
        ]) ||
        j.handle !== handle ||
        j.actor !== actor ||
        j.sessionScope !== sessionScope ||
        j.epoch !== epoch ||
        j.termId !== termId ||
        j.stageId !== stageId ||
        j.applicationId !== applicationId ||
        j.application !== null ||
        !isOperatorObject(r) ||
        !exactOperatorFields(r, ["termId", "requestId", "planId", "digest"]) ||
        r.termId !== termId ||
        r.requestId !== applicationId ||
        !isOperatorUuid(r.planId) ||
        r.digest !== value.digest
      )
        throw new ClearanceAccessError(503);
      return "review";
    }
    default:
      throw new ClearanceAccessError(503);
  }
}

let installed: { key: string; runtime: ReturnType<typeof createRosterSettingsRuntime> } | undefined;

function pinOperatorReadSession(
  pinnedSubject: string,
  pinnedEpoch: number,
  pinnedSessionScope?: string,
) {
  return async () => {
    const current = await readOperatorSession();
    if (
      !current ||
      current.subject !== pinnedSubject ||
      (pinnedSessionScope !== undefined && current.sessionScope !== pinnedSessionScope) ||
      clearanceSessionEpoch(current) !== pinnedEpoch
    )
      throw new ClearanceAccessError(401);
    return current;
  };
}

/** Separate lazy operator pool: never shares officer runtime credentials. */
export function createRosterSettingsRuntime(config: {
  connectionString: string;
  ca?: string;
  scope: OperatorScope;
}) {
  const pool = createClearancePostgresPool(config.connectionString, config.ca);
  const scope = Object.freeze(structuredClone(config.scope));
  return {
    close: () => pool.close(),
    hasAccess: async (session: OperatorSession | ExistingClearanceSession): Promise<boolean> => {
      try {
        const checked = checkedOperatorSession(session);
        const pinnedSubject = checked.subject;
        const pinnedEpoch = clearanceSessionEpoch(checked);
        if (pinnedEpoch === undefined) return false;
        const hasSessionScope = "sessionScope" in session && session.sessionScope !== undefined;
        if (hasSessionScope && typeof session.sessionScope !== "string") return false;
        const pinnedSessionScope = hasSessionScope ? (session.sessionScope as string) : undefined;
        const pinnedReadSession = pinOperatorReadSession(
          pinnedSubject,
          pinnedEpoch,
          pinnedSessionScope,
        );
        const ctx = await withClearanceOperatorTransaction(
          pool,
          pinnedReadSession,
          {
            actor: pinnedSubject,
            termId: scope.termId,
            ...(pinnedSessionScope !== undefined ? { sessionScope: pinnedSessionScope } : {}),
          },
          (c) => readOperatorContextOnConnection(c, pinnedSubject, scope),
        );
        return (
          ctx.grants.some(
            (g) =>
              g.subject === pinnedSubject &&
              g.active &&
              g.termId === scope.termId &&
              g.action === "read",
          ) &&
          ctx.grants.some(
            (g) =>
              g.subject === pinnedSubject &&
              g.active &&
              g.termId === scope.termId &&
              g.action === "configure",
          )
        );
      } catch {
        return false;
      }
    },
    handle: (request: Request) =>
      rosterSettingsHttpResponse(request, scope, {
        guard: guardClearanceOperatorRequest,
        readSession: readOperatorSession,
        recordActivity: recordOperatorSessionActivity,
        open: async (session) => {
          const pinnedSubject = session.subject;
          const pinnedSessionScope = session.sessionScope;
          const pinnedEpoch = clearanceSessionEpoch(session);
          if (pinnedEpoch === undefined) throw new ClearanceAccessError(401);
          const pinnedReadSession = pinOperatorReadSession(
            pinnedSubject,
            pinnedEpoch,
            pinnedSessionScope,
          );
          const context = createOperatorContextAccess(
            pinnedSubject,
            pinnedReadSession,
            pool,
            scope,
          );
          const read = async (actor: string, termId: string) => {
            if (actor !== pinnedSubject || termId !== scope.termId)
              throw new ClearanceAccessError(403);
            return context.read();
          };
          return {
            readRosterState: async () =>
              withClearanceOperatorTransaction(
                pool,
                pinnedReadSession,
                { actor: pinnedSubject, termId: scope.termId, sessionScope: pinnedSessionScope },
                async (c) => {
                  const ctx = await readOperatorContextOnConnection(c, pinnedSubject, scope);
                  const handles: string[] = [];
                  const seen = new Set<string>();
                  let after = "";
                  for (let page = 0; page < 250; page++) {
                    const response = await c.query(
                      "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,'list',$4::jsonb) AS result",
                      [
                        pinnedSubject,
                        pinnedSessionScope,
                        pinnedEpoch,
                        JSON.stringify({ limit: 20, after }),
                      ],
                    );
                    if (
                      response.rows.length !== 1 ||
                      Object.keys(response.rows[0]).join() !== "result" ||
                      !Array.isArray(response.rows[0].result) ||
                      response.rows[0].result.length > 20
                    )
                      throw new ClearanceAccessError(503);
                    const batch = response.rows[0].result;
                    for (const item of batch) {
                      if (
                        !isOperatorObject(item) ||
                        !exactOperatorFields(item, [
                          "handle",
                          "actor",
                          "sessionScope",
                          "epoch",
                          "termId",
                          "stageId",
                          "applicationId",
                          "application",
                        ]) ||
                        item.actor !== pinnedSubject ||
                        item.sessionScope !== pinnedSessionScope ||
                        item.epoch !== pinnedEpoch ||
                        !isOperatorUuid(item.handle) ||
                        !isOperatorUuid(item.stageId) ||
                        !isOperatorUuid(item.applicationId) ||
                        typeof item.termId !== "string" ||
                        !item.termId ||
                        item.termId.length > 200 ||
                        item.termId.trim() !== item.termId ||
                        /[\p{Cc}\p{Cf}]/u.test(item.termId) ||
                        seen.has(item.handle) ||
                        (after !== "" && item.handle <= after)
                      )
                        throw new ClearanceAccessError(503);
                      if (
                        item.application !== null &&
                        (!isOperatorObject(item.application) ||
                          !exactOperatorFields(item.application, [
                            "termId",
                            "requestId",
                            "planId",
                            "digest",
                          ]) ||
                          item.application.termId !== item.termId ||
                          item.application.requestId !== item.applicationId ||
                          !isOperatorUuid(item.application.planId) ||
                          !isOperatorDigest(item.application.digest))
                      )
                        throw new ClearanceAccessError(503);
                      seen.add(item.handle);
                      after = item.handle;
                      if (item.termId === scope.termId) {
                        await c.query("SAVEPOINT roster_journal_read");
                        let readResponse: Awaited<ReturnType<typeof c.query>>;
                        try {
                          readResponse = await c.query(
                            "SELECT public.clearance_roster_setup_read($1::text,$2::text,$3::bigint,$4::uuid,$5::text) AS result",
                            [
                              pinnedSubject,
                              pinnedSessionScope,
                              pinnedEpoch,
                              item.handle,
                              scope.termId,
                            ],
                          );
                          await c.query("RELEASE SAVEPOINT roster_journal_read");
                        } catch (error) {
                          await c.query("ROLLBACK TO SAVEPOINT roster_journal_read");
                          await c.query("RELEASE SAVEPOINT roster_journal_read");
                          const message =
                            error instanceof Error ? error.message : String(error ?? "");
                          if (message.includes("Explicit roster import access required")) {
                            continue;
                          }
                          throw new ClearanceAccessError(503);
                        }
                        if (
                          readResponse.rows.length !== 1 ||
                          Object.keys(readResponse.rows[0]).join() !== "result"
                        )
                          throw new ClearanceAccessError(503);
                        const status = validatedRosterReadStatus(
                          readResponse.rows[0].result,
                          item.handle,
                          pinnedSubject,
                          pinnedSessionScope,
                          pinnedEpoch,
                          scope.termId,
                          item.stageId,
                          item.applicationId,
                        );
                        if (status === "review" || status === "pending") {
                          handles.push(item.handle);
                        }
                      }
                    }
                    if (page === 249 && batch.length === 20) throw new ClearanceAccessError(503);
                    if (batch.length < 20) break;
                  }
                  return {
                    roster: ctx.roster,
                    pendingHandles: handles,
                  };
                },
              ),
            roster: createRosterSetup({
              actor: pinnedSubject,
              termId: scope.termId,
              sessionScope: pinnedSessionScope,
              pool,
              readSession: pinnedReadSession,
              initialEpoch: pinnedEpoch,
              resolveUnscopedIdentities: true,
              preview: {
                readGrants: async (actor, termId) => (await read(actor, termId)).grants,
                readDirectory: async (actor, termId, ids = []) => {
                  if (actor !== pinnedSubject || termId !== scope.termId)
                    throw new ClearanceAccessError(403);
                  const { roster } = await read(actor, termId);
                  const requested = new Set(ids);
                  return {
                    termId,
                    revision: String(roster.revision),
                    references: roster.identities.filter(({ studentId }) =>
                      requested.has(studentId),
                    ),
                  };
                },
              },
              readSnapshot: (actor, termId, ids) =>
                readOperatorRosterSnapshot(actor, pinnedReadSession, pool, termId, ids),
            }),
          };
        },
      }),
  };
}

/** Same explicit setup scope and dedicated operator login; lazy pool construction
 * opens no connection. No roster import grant is inferred or provisioned. */
export function rosterSettingsRuntime() {
  const scope = clearanceSetupScope(),
    connectionString = process.env.CLEARANCE_OPERATOR_DATABASE_URL,
    ca = process.env.CLEARANCE_DATABASE_CA;
  if (!scope || !connectionString) {
    if (installed) {
      const prev = installed.runtime;
      installed = undefined;
      void Promise.resolve(prev.close()).catch(() => {});
    }
    return null;
  }
  const key = JSON.stringify([connectionString, ca ?? "", scope]);
  if (installed?.key === key) return installed.runtime;
  const prev = installed?.runtime;
  const runtime = createRosterSettingsRuntime({
    connectionString,
    ca,
    scope,
  });
  installed = { key, runtime };
  if (prev) void Promise.resolve(prev.close()).catch(() => {});
  return runtime;
}

export async function hasRosterOperatorAccess(
  session: OperatorSession | ExistingClearanceSession,
): Promise<boolean> {
  try {
    const runtime = rosterSettingsRuntime();
    if (!runtime) return false;
    return await runtime.hasAccess(session);
  } catch {
    return false;
  }
}
