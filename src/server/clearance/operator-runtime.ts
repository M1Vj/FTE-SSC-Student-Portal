import "server-only";
import { createClearancePostgresPool } from "./postgres-pool";
import { guardClearanceOperatorRequest } from "./runtime-guard";
import { readOperatorSession, recordOperatorSessionActivity } from "./operator-session";
export { readOperatorSession } from "./operator-session";
import { operatorHttpResponse, type OperatorScope } from "./operator-http";
import { createConfigurationWorkflow } from "./configuration-store";
import { createOperatorContextAccess, reviewOperatorConfiguration } from "./operator-context";
import { createClearanceInitialization } from "./initialization";
import { clearanceSessionEpoch } from "./operator-principal";
import { ClearanceAccessError } from "./access";

/** Separate lazy operator pool: never shares officer runtime credentials. */
export function createOperatorClearanceRuntime(config: {
  connectionString: string;
  ca?: string;
  scope: OperatorScope;
}) {
  const pool = createClearancePostgresPool(config.connectionString, config.ca);
  const scope = Object.freeze(structuredClone(config.scope));
  return {
    close: () => pool.close(),
    handle: (request: Request) =>
      operatorHttpResponse(request, scope, {
        guard: guardClearanceOperatorRequest,
        readSession: readOperatorSession,
        recordActivity: recordOperatorSessionActivity,
        open: async (session) => {
          const pinnedSubject = session.subject;
          const pinnedScope = session.sessionScope;
          const pinnedEpoch = clearanceSessionEpoch(session);
          if (pinnedEpoch === undefined) throw new ClearanceAccessError(401);
          const pinnedReadSession = async () => {
            const current = await readOperatorSession();
            if (
              !current ||
              current.subject !== pinnedSubject ||
              current.sessionScope !== pinnedScope ||
              clearanceSessionEpoch(current) !== pinnedEpoch
            )
              throw new ClearanceAccessError(401);
            return current;
          };
          const context = createOperatorContextAccess(
            pinnedSubject,
            pinnedReadSession,
            pool,
            scope,
          );
          return {
            sourceCatalog: async () => (await context.read()).sources,
            paymentPolicy: async () => (await context.read()).paymentPolicy,
            rosterSummary: async () => {
              const r = (await context.read()).roster;
              return { revision: r.revision, verifiedStudentCount: r.identities.length };
            },
            readBootstrap: (key) => context.readSetupBootstrap(key),
            configuration: createConfigurationWorkflow({
              repository: context.repository,
              session: pinnedReadSession,
              grants: async () => context.current().grants,
              review: async (draft, actor) =>
                reviewOperatorConfiguration(draft, context.current(), actor),
            }),
            initialization: createClearanceInitialization(pinnedSubject, pinnedReadSession, pool),
          };
        },
      }),
  };
}
