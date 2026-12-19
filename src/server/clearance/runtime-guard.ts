import "server-only";
import { consumeWriteAttempt } from "../../lib/auth/local-auth";
import { ClearanceAccessError } from "./access";
import { isAllowedRequestOrigin } from "../../lib/auth/request-origin";
import { readClearanceOperatorSession } from "./operator-session";
import type { ExistingClearanceSession } from "./session-rpc-binding";

const reads = new Map<string, { start: number; count: number }>();
const countedReads = new WeakSet<Request>();
const countedWrites = new WeakSet<Request>();
function consumeRead(subject: string) {
  const now = Date.now();
  for (const [key, value] of reads) if (now - value.start >= 60_000) reads.delete(key);
  const window = reads.get(subject);
  if (window) return ++window.count <= 3000;
  if (reads.size >= 1024) return false;
  reads.set(subject, { start: now, count: 1 });
  return true;
}

export async function readClearanceOfficerSession(): Promise<ExistingClearanceSession | null> {
  return readClearanceOperatorSession();
}
async function guardRequest(request: Request, mutation: boolean, operator: boolean) {
  const session = operator
    ? await readClearanceOperatorSession()
    : await readClearanceOfficerSession();
  if (!session) throw new ClearanceAccessError(401);
  const origin = request.headers.get("origin"),
    host = request.headers.get("host");
  const allowed = isAllowedRequestOrigin(origin, host);
  if (!allowed || request.headers.get("sec-fetch-site") === "cross-site")
    throw new ClearanceAccessError(403);
  if (!countedReads.has(request)) {
    if (!consumeRead(session.subject)) throw new ClearanceAccessError(503);
    countedReads.add(request);
  }
  // Existing limiter is process-local: this is abuse reduction, not a distributed guarantee.
  if (mutation && !countedWrites.has(request)) {
    if (!consumeWriteAttempt("clearance-http", Date.now(), session.subject))
      throw new ClearanceAccessError(503);
    countedWrites.add(request);
  }
}

export const guardClearanceRequest = (request: Request, mutation = false) =>
  guardRequest(request, mutation, false);
export const guardClearanceOperatorRequest = (request: Request, mutation = false) =>
  guardRequest(request, mutation, true);
