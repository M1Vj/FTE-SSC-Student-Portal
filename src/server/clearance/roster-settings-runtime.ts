import "server-only";
import { validProfile } from "../../domain/student-roster-profile";
import { createClearancePostgresPool } from "./postgres-pool";
import { clearanceSetupScope } from "./installed-runtime";
import { guardClearanceOperatorRequest } from "./runtime-guard";
import { readOperatorSession, recordOperatorSessionActivity } from "./operator-session";
import { isOperatorUuid, type OperatorScope, type OperatorSession } from "./operator-http";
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
        open: async (session, profileCapable) => {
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
                  if (profileCapable) await c.query("SET LOCAL fte.roster_profiles = 'on'");
                  // The null handle selects bounded discovery in one statement.
                  const { rows } = await c.query(
                    "SELECT public.clearance_roster_setup_read($1::text,$2::text,$3::bigint,NULL::uuid,$4::text) AS result",
                    [pinnedSubject, pinnedSessionScope, pinnedEpoch, scope.termId],
                  );
                  const result = rows[0]?.result;
                  const extended =
                    result && typeof result === "object" && !Array.isArray(result)
                      ? (result as Record<string, unknown>)
                      : null;
                  const handles: unknown = extended ? extended.handles : result;
                  const profiles = extended?.profiles;
                  const ids = new Set(ctx.roster.identities.map((r) => r.studentId));
                  if (
                    extended &&
                    (Object.keys(extended).length !== 2 ||
                      !profiles ||
                      typeof profiles !== "object" ||
                      Array.isArray(profiles) ||
                      Object.entries(profiles).some(([id, p]) => !ids.has(id) || !validProfile(p)))
                  )
                    throw new ClearanceAccessError(503);
                  if (
                    rows.length !== 1 ||
                    Object.keys(rows[0]).join() !== "result" ||
                    !Array.isArray(handles) ||
                    handles.length >= 5000 ||
                    handles.some(
                      (handle, index) =>
                        !isOperatorUuid(handle) || (index > 0 && handle <= handles[index - 1]),
                    )
                  )
                    throw new ClearanceAccessError(503);
                  return {
                    roster: { ...ctx.roster, ...(extended ? { profiles } : {}) },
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
              profileCapable,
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
