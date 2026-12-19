import "server-only";
import { readBoundedJson } from "../../lib/auth/api-input";
import { ClearanceAccessError } from "./access";
import type { openOfficerApplication } from "./officer-application";
import type {
  ManualVerificationRequest,
  SignoffRequest,
  RevokeSignoffRequest,
} from "../../domain/clearance-workspace";
import type { CancelPendingClearanceRequest } from "../../domain/clearance-request-resolution";

export type OfficerPageInfo = {
  pageSize: 25;
  nextCursor: string | null;
  hasMore: boolean;
};
type Application = Awaited<ReturnType<typeof openOfficerApplication>> & {
  pageInfo?: OfficerPageInfo;
};
export type OfficerBootstrap = Pick<
  Application,
  "sessionKey" | "termLabel" | "templateLabel" | "initialCases" | "unavailableCaseCount"
> & {
  pageInfo: OfficerPageInfo;
  afterCaseId: string | null;
};
export type OfficerHttpDependencies = {
  /** Authenticate, enforce same-origin/CSRF and rate limits before any reads. */
  guard(request: Request): Promise<void>;
  /** Recreate from the current verified session and server-owned scope per request. */
  open(
    request: Request,
    options: {
      loadInitialCases: boolean;
      afterCaseId?: string;
    },
  ): Promise<Application>;
};
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
/** Fixed-operation HTTP host. Route activation and credentials are controlled
 * by the installed release-gated runtime. Admission and commit share one fresh
 * application instance; no process memory or client admission authorizes a save. */
export async function officerHttpResponse(
  request: Request,
  deps: OfficerHttpDependencies,
): Promise<Response> {
  const fail = (status: number) =>
    Response.json(
      {
        error:
          "Clearance request could not be confirmed. Refresh or check its status before trying again.",
      },
      { status, headers },
    );
  if (request.method !== "POST") return fail(405);
  try {
    await deps.guard(request);
    if (
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return fail(415);
    let body: unknown;
    try {
      body = await readBoundedJson(request, 16_384);
    } catch {
      return fail(400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400);
    const input = body as Record<string, unknown>;
    const shapes: Record<string, string[]> = {
      bootstrap: ["action"],
      page: ["action", "sessionKey", "afterCaseId"],
      refresh: ["action", "sessionKey", "caseId"],
      inspect: ["action", "sessionKey", "caseId"],
      inspect_resolution: ["action", "sessionKey", "caseId"],
      cancel_pending: ["action", "sessionKey", "request"],
      recover: ["action", "sessionKey", "request"],
      sign: ["action", "sessionKey", "request"],
      verify_manual: ["action", "sessionKey", "request"],
      revoke: ["action", "sessionKey", "request"],
    };
    if (
      typeof input.action !== "string" ||
      !Object.hasOwn(shapes, input.action) ||
      Object.keys(input)
        .filter((key) => key !== "afterCaseId" || input.action === "page")
        .sort()
        .join() !== shapes[input.action].sort().join()
    )
      return fail(400);
    if (
      input.action !== "bootstrap" &&
      (typeof input.sessionKey !== "string" || !/^[a-f0-9]{64}$/.test(input.sessionKey))
    )
      return fail(400);
    if (
      ["refresh", "inspect", "inspect_resolution"].includes(input.action) &&
      (typeof input.caseId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.caseId))
    )
      return fail(400);
    if (
      ["sign", "verify_manual", "revoke", "recover", "cancel_pending"].includes(input.action) &&
      (!input.request || typeof input.request !== "object" || Array.isArray(input.request))
    )
      return fail(400);
    if (
      Object.hasOwn(input, "afterCaseId") &&
      input.afterCaseId !== null &&
      (typeof input.afterCaseId !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.afterCaseId))
    )
      return fail(400);
    if (input.action === "bootstrap" && Object.hasOwn(input, "afterCaseId")) return fail(400);
    const app = await deps.open(request, {
      loadInitialCases: input.action === "bootstrap" || input.action === "page",
      ...(typeof input.afterCaseId === "string" ? { afterCaseId: input.afterCaseId } : {}),
    });
    if (input.action !== "bootstrap" && input.sessionKey !== app.sessionKey) return fail(401);
    let result: unknown;
    switch (input.action) {
      case "bootstrap":
      case "page": {
        const pageInfo = app.pageInfo ?? {
          pageSize: 25,
          nextCursor: null,
          hasMore: false,
        };
        if (
          app.initialCases.length > 25 ||
          pageInfo.pageSize !== 25 ||
          typeof pageInfo.hasMore !== "boolean" ||
          (pageInfo.nextCursor !== null &&
            (typeof pageInfo.nextCursor !== "string" ||
              !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
                pageInfo.nextCursor,
              ))) ||
          pageInfo.hasMore !== (pageInfo.nextCursor !== null) ||
          (pageInfo.nextCursor !== null && pageInfo.nextCursor === input.afterCaseId)
        )
          return fail(503);
        result = {
          pageInfo,
          afterCaseId: typeof input.afterCaseId === "string" ? input.afterCaseId : null,
          sessionKey: app.sessionKey,
          termLabel: app.termLabel,
          templateLabel: app.templateLabel,
          initialCases: app.initialCases,
          unavailableCaseCount: app.unavailableCaseCount,
        } satisfies OfficerBootstrap;
        break;
      }
      case "refresh":
        result = await app.onRefresh(input.caseId as string);
        break;
      case "inspect":
        result = await app.onInspectFence(input.caseId as string);
        break;
      case "inspect_resolution":
        result = await app.onInspectResolution(input.caseId as string);
        break;
      case "cancel_pending":
        result = await app.onCancelPending(input.request as CancelPendingClearanceRequest);
        break;
      case "recover":
        result = await app.onRecover(
          input.request as SignoffRequest | ManualVerificationRequest | RevokeSignoffRequest,
        );
        break;
      case "sign": {
        const command = input.request as SignoffRequest;
        if ("action" in command) return fail(400);
        if (!(await app.onAdmit(command))) return fail(409);
        result = await app.onSign(command);
        break;
      }
      case "verify_manual": {
        const command = input.request as ManualVerificationRequest;
        if (command.action !== "verify_manual") return fail(400);
        if (!(await app.onAdmit(command))) return fail(409);
        result = await app.onVerifyManual(command);
        break;
      }
      case "revoke": {
        const command = input.request as RevokeSignoffRequest;
        if (command.action !== "revoke" || command.confirmed !== true) return fail(400);
        if (!(await app.onAdmit(command))) return fail(409);
        result = await app.onRevoke(command);
        break;
      }
    }
    return Response.json({ result, sessionKey: app.sessionKey }, { headers });
  } catch (error) {
    return fail(error instanceof ClearanceAccessError ? error.status : 503);
  }
}
