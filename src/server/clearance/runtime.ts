import "server-only";
import { openAtomicOfficerApplication } from "./atomic-officer-application";
import type { OfficerApplicationScope } from "./officer-application";
import { clearancePrintHttpResponse } from "./print-http";
import type { OfficerHttpDependencies } from "./officer-http-host";
import { officerHttpResponse } from "./officer-http-host";
import { guardClearanceRequest, readClearanceOfficerSession } from "./runtime-guard";
import { createClearancePostgresPool } from "./postgres-pool";
import { createOperationalClearanceReaders } from "./operational-readers";
import { resolveClearanceAccess } from "./access";

/** Concrete Node runtime used by the installed release-gated routes.
 * All configuration is server-owned and must
 * already be approved/provisioned; no environment variables are read implicitly.
 * Keep one instance per server process, never one pool per HTTP request.
 * Calling this function creates a lazy pool, not a database connection. */
export function createOfficerClearanceRuntime(config: {
  connectionString: string;
  ca?: string;
  scope: OfficerApplicationScope;
}) {
  const scope = Object.freeze(structuredClone(config.scope));
  const pool = createClearancePostgresPool(config.connectionString, config.ca);
  const now = () => new Date().toISOString();
  const readSession = readClearanceOfficerSession;
  const makeReaders = (requested: OfficerApplicationScope, afterCaseId?: string) =>
    createOperationalClearanceReaders(requested, { readSession, pool, now, afterCaseId });
  const open: OfficerHttpDependencies["open"] = async (request, options) => {
    const readers = makeReaders(scope, options.afterCaseId);
    const app = await openAtomicOfficerApplication(
      scope,
      {
        ...readers,
        readSession,
        pool,
        now,
        assertMutationRequest: () => guardClearanceRequest(request, true),
      },
      options,
    );
    return {
      ...app,
      pageInfo: readers.readPageInfo(),
    };
  };
  const deps = { guard: (request: Request) => guardClearanceRequest(request), open };
  return {
    async hasAccess() {
      const session = await readSession();
      if (!session) return false;
      const { snapshot } = makeReaders(scope);
      const grants = await snapshot.grants(session.subject, scope.termId);
      return resolveClearanceAccess(session.subject, scope.termId, grants).canView;
    },
    close: () => pool.close(),
    handle: (request: Request) => officerHttpResponse(request, deps),
    print: (request: Request) => clearancePrintHttpResponse(request, deps),
  };
}
