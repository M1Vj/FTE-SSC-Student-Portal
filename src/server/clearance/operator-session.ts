import "server-only";
import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { resolvePrimaryAccounts } from "../admin/primary-accounts";
import { resolveOfficerLogoutSession } from "../admin/admin-accounts";
import {
  SESSION_COOKIE,
  SECURE_SESSION_COOKIE,
  sessionCookieName,
  verifyAccountSession,
  recordAccountSessionActivity,
} from "../../lib/auth/local-auth";
import { resolveRequestOrigin } from "../../lib/auth/request-origin";
import { readOfficerSessionSecret, verifyOfficerSession } from "../../lib/auth/officer-session";
import { checkedOperatorSession, clearanceSessionEpoch } from "./operator-principal";
import { ClearanceAccessError } from "./access";
import type { OperatorSession } from "./operator-http";

/** Read the current account from its existing host-bound admin cookie. */
async function readOperatorCredential(): Promise<{
  session: OperatorSession;
  token: string;
} | null> {
  const jar = await cookies();
  const origin = resolveRequestOrigin((await headers()).get("host"));
  if (!origin) return null;
  const plain = jar.get(SESSION_COOKIE)?.value,
    secure = jar.get(SECURE_SESSION_COOKIE)?.value;
  if (plain && secure) return null;
  const token = origin.startsWith("https://") ? secure : plain;
  if (!token) return null;
  const secret = readOfficerSessionSecret();
  const officerCredential = secret && verifyOfficerSession(token, secret);
  const [accounts, officer] = await Promise.all([
    officerCredential ? [] : resolvePrimaryAccounts(origin),
    resolveOfficerLogoutSession(token),
  ]);
  const verified = accounts.filter(
    (account) =>
      account.origin === origin &&
      !account.universal &&
      jar.get(sessionCookieName(account))?.value === token &&
      verifyAccountSession(token, [account]) === account,
  );
  if (officer.status === "unavailable") throw new ClearanceAccessError(503);
  if (verified.length > 1 || (verified.length && officer.status === "valid")) return null;
  let session;
  if (verified.length === 1) {
    const account = verified[0];
    if (!account.primaryId || !/^[1-9][0-9]*$/.test(account.sessionEpoch ?? "")) return null;
    session = {
      subject: `primary:${account.primaryId}`,
      primaryEpoch: Number(account.sessionEpoch),
    };
  } else if (officer.status === "valid") {
    if (!officer.account.sections?.includes("clearance")) throw new ClearanceAccessError(403);
    session = {
      subject: `officer:${officer.account.id}`,
      officerEpoch: officer.account.sessionEpoch,
    };
  } else return null;
  try {
    session = checkedOperatorSession(session);
  } catch {
    return null;
  }
  if (
    jar.get(origin.startsWith("https://") ? SECURE_SESSION_COOKIE : SESSION_COOKIE)?.value !== token
  )
    return null;
  return {
    session: { ...session, sessionScope: createHash("sha256").update(token).digest("hex") },
    token,
  };
}
export async function readOperatorSession(): Promise<OperatorSession | null> {
  return (await readOperatorCredential())?.session ?? null;
}
/** Called only after a successful validated HTTP operation. No cookie-read
 * renewal, expired-session revival or extension of absolute cookie expiry. */
export async function recordOperatorSessionActivity(expected: OperatorSession) {
  checkedOperatorSession(expected);
  const credential = await readOperatorCredential();
  if (
    !credential ||
    credential.session.subject !== expected.subject ||
    clearanceSessionEpoch(credential.session) !== clearanceSessionEpoch(expected) ||
    credential.session.sessionScope !== expected.sessionScope
  )
    throw new ClearanceAccessError(401);
  if (credential.session.subject.startsWith("primary:"))
    recordAccountSessionActivity(credential.token);
}
export async function readClearanceOperatorSession() {
  const session = await readOperatorSession();
  if (!session) return null;
  const { sessionScope: _scope, ...principal } = session;
  void _scope;
  return principal;
}
