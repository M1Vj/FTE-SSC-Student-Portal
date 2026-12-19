import "server-only";
import { readBoundedJson } from "../../lib/auth/api-input";
import { ClearanceAccessError } from "./access";
import type { OfficerHttpDependencies } from "./officer-http-host";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
/** Freshly authenticated read-only bootstrap for one selected case. The cursor
 * only selects its bounded authorized page; it grants no access itself. */
export async function clearancePrintHttpResponse(request: Request, deps: OfficerHttpDependencies) {
  const fail = (status: number) =>
    Response.json(
      { error: "Clearance slip unavailable. Refresh access and review the case before printing." },
      { status, headers },
    );
  if (request.method !== "POST") return fail(405);
  try {
    await deps.guard(request);
    if (
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return fail(415);
    let input: unknown;
    try {
      input = await readBoundedJson(request, 2048);
    } catch {
      return fail(400);
    }
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Object.keys(input).sort().join() !== "afterCaseId,caseId"
    )
      return fail(400);
    const { caseId, afterCaseId } = input as Record<string, unknown>;
    if (!uuid(caseId) || (afterCaseId !== null && !uuid(afterCaseId))) return fail(400);
    const app = await deps.open(request, {
      loadInitialCases: false,
      ...(typeof afterCaseId === "string" ? { afterCaseId } : {}),
    });
    const result = await app.onPrint(caseId);
    return Response.json({ result, sessionKey: app.sessionKey }, { headers });
  } catch (error) {
    return fail(error instanceof ClearanceAccessError ? error.status : 503);
  }
}
