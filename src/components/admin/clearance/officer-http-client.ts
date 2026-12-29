"use client";
import { acceptResolution, acceptCancellation } from "./resolution-response";
import type { OfficerBootstrap } from "../../../server/clearance/officer-http-host";
import type { ClearanceRecoveryDeskProps } from "./clearance-recovery-desk";
const REQUEST_TIMEOUT_MS = 15_000;
/** No automatic retries. Fixed same-origin endpoint chosen by the host, not students. */
export function createOfficerHttpClient(
  endpoint: string,
  bootstrap: OfficerBootstrap,
  send: typeof fetch = fetch,
): ClearanceRecoveryDeskProps & {
  unavailableCaseCount: number;
  loadPage(afterCaseId: string | null): Promise<OfficerBootstrap>;
} {
  if (!endpoint.startsWith("/") || endpoint.startsWith("//") || /[\\?#\s]/.test(endpoint))
    throw Error("Invalid clearance endpoint");
  const call = async <T>(action: string, details: Record<string, unknown>): Promise<T> => {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    const expired = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        // Cancellation cannot prove rollback. Release the caller into its existing
        // uncertainty/recovery path, even when the transport ignores this signal.
        reject(new Error("Clearance request could not be confirmed. Check the original save."));
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
    });
    try {
      return await Promise.race([
        (async () => {
          const response = await send(endpoint, {
            method: "POST",
            signal: controller.signal,
            credentials: "same-origin",
            cache: "no-store",
            referrerPolicy: "no-referrer",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              action === "bootstrap"
                ? { action, ...details }
                : {
                    action,
                    sessionKey: bootstrap.sessionKey,
                    afterCaseId: bootstrap.afterCaseId,
                    ...details,
                  },
            ),
          });
          if (!response.ok)
            throw Error(
              "Clearance request could not be confirmed. Check its status before trying again.",
            );
          const value: unknown = await response.json();
          if (
            !value ||
            typeof value !== "object" ||
            !Object.hasOwn(value, "result") ||
            (action !== "bootstrap" &&
              (value as { sessionKey?: unknown }).sessionKey !== bootstrap.sessionKey) ||
            (action === "bootstrap" &&
              (value as { sessionKey?: unknown }).sessionKey !==
                (value as { result: OfficerBootstrap }).result?.sessionKey)
          )
            throw Error("Invalid clearance response");
          return (value as { result: T }).result;
        })(),
        expired,
      ]);
    } finally {
      clearTimeout(timeout!);
    }
  };
  return {
    ...bootstrap,
    // This only allows the desk to dispatch. The server atomically admits the
    // request before saving; a browser callback is never a backend capability.
    loadPage: async (afterCaseId) => {
      const next = await call<OfficerBootstrap>("page", { afterCaseId });
      if (
        !next ||
        next.sessionKey !== bootstrap.sessionKey ||
        next.afterCaseId !== afterCaseId ||
        !Array.isArray(next.initialCases) ||
        next.initialCases.length > 25 ||
        next.pageInfo?.pageSize !== 25 ||
        typeof next.pageInfo.hasMore !== "boolean" ||
        next.pageInfo.hasMore !== (next.pageInfo.nextCursor !== null) ||
        (next.pageInfo.nextCursor !== null &&
          (typeof next.pageInfo.nextCursor !== "string" ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
              next.pageInfo.nextCursor,
            ) ||
            next.pageInfo.nextCursor === afterCaseId))
      )
        throw Error("Invalid clearance page");
      return next;
    },
    onInspectResolution: async (caseId) =>
      acceptResolution(await call("inspect_resolution", { caseId }), caseId),
    onCancelPending: async (request) =>
      acceptCancellation(await call("cancel_pending", { request }), request),
    onAdmit: async () => true,
    onInspectFence: (caseId) => call("inspect", { caseId }),
    onRefresh: (caseId) => call("refresh", { caseId }),
    onSign: (request) => call("sign", { request }),
    onVerifyManual: (request) => call("verify_manual", { request }),
    onRevoke: (request) => call("revoke", { request }),
  };
}
