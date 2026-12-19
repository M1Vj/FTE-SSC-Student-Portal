import "server-only";
import { ClearanceAccessError } from "./access";
import type { ScopedSourceRequest, ScopedSourceRpc } from "./scoped-source-reader";

export type ExistingClearanceSession = {
  subject: string;
  officerEpoch?: number;
  primaryEpoch?: number;
};
/** A server assertion, NOT a JWT, credential or permission grant. Never serialize
 * this into browser data or pass it as untrusted request metadata. */
export type ClearanceSessionAssertion = Readonly<{
  role: "authenticated";
  sub: string;
  clearance_subject: string;
  clearance_session_epoch?: string;
}>;
export type VerifiedSessionRpcDependencies<Request = ScopedSourceRequest> = {
  readSession(): Promise<ExistingClearanceSession | null>;
  /** Must bind assertions through an independently reviewed trusted transport.
   * No live implementation, signing key or claim issuance is supplied here. */
  execute(request: Readonly<Request>, assertion: ClearanceSessionAssertion): Promise<unknown>;
};
const validSubject = (v: unknown): v is string =>
  typeof v === "string" && /^(env|officer):[^\s]{1,190}$/.test(v) && !/[\p{Cc}\p{Cf}]/u.test(v);
function checked(session: ExistingClearanceSession | null, expected: string) {
  if (!session || !validSubject(session.subject) || session.subject !== expected)
    throw new ClearanceAccessError(401);
  if (
    session.subject.startsWith("officer:") &&
    (!Number.isSafeInteger(session.officerEpoch) || session.officerEpoch! < 1)
  )
    throw new ClearanceAccessError(401);
  if (session.subject.startsWith("env:") && session.officerEpoch !== undefined)
    throw new ClearanceAccessError(401);
  return { subject: session.subject, officerEpoch: session.officerEpoch };
}
/** Revalidates the existing session before every scoped read and before releasing
 * its result. SQL must still enforce active grants/account epoch at execution. */
export function bindExistingSessionScopedRpc(
  expectedSubject: string,
  dependencies: VerifiedSessionRpcDependencies,
): ScopedSourceRpc {
  if (!validSubject(expectedSubject)) throw new ClearanceAccessError(401);
  return async (input) => {
    const request = structuredClone(input);
    if (
      !request ||
      typeof request !== "object" ||
      Array.isArray(request) ||
      Object.keys(request).sort().join(",") !== "p_actor,p_case,p_requirement,p_source,p_term" ||
      request.p_actor !== expectedSubject ||
      Object.values(request).some(
        (v) => typeof v !== "string" || !v || v.length > 200 || /[\p{Cc}\p{Cf}]/u.test(v),
      )
    )
      throw new ClearanceAccessError(403);
    return sessionBoundRead(expectedSubject, request, dependencies);
  };
}

async function sessionBoundRead<Request>(
  expectedSubject: string,
  request: Request,
  dependencies: VerifiedSessionRpcDependencies<Request>,
) {
  const before = checked(await dependencies.readSession(), expectedSubject);
  const assertion: ClearanceSessionAssertion = Object.freeze({
    role: "authenticated",
    sub: before.subject,
    clearance_subject: before.subject,
    ...(before.officerEpoch === undefined
      ? {}
      : { clearance_session_epoch: String(before.officerEpoch) }),
  });
  const result = await dependencies.execute(Object.freeze(request), assertion);
  const after = checked(await dependencies.readSession(), expectedSubject);
  if (before.officerEpoch !== after.officerEpoch) throw new ClearanceAccessError(401);
  return result;
}

export type SessionBoundRecoveryRequest = {
  p_case: string;
  p_actor: string;
  p_request: string;
  p_digest: string;
  p_expected_version: number;
};
/** Same existing-session checks for the read-only recovery observer. No mutation
 * dispatch capability is supplied and no unknown outcome is retried. */
export function bindExistingSessionRecoveryRpc(
  expectedSubject: string,
  dependencies: VerifiedSessionRpcDependencies<SessionBoundRecoveryRequest>,
) {
  if (!validSubject(expectedSubject)) throw new ClearanceAccessError(401);
  return async (input: SessionBoundRecoveryRequest): Promise<unknown> => {
    const request = structuredClone(input);
    if (
      !request ||
      typeof request !== "object" ||
      Array.isArray(request) ||
      Object.keys(request).sort().join(",") !==
        "p_actor,p_case,p_digest,p_expected_version,p_request" ||
      request.p_actor !== expectedSubject ||
      !Number.isSafeInteger(request.p_expected_version) ||
      request.p_expected_version < 0 ||
      request.p_expected_version >= Number.MAX_SAFE_INTEGER ||
      typeof request.p_digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(request.p_digest) ||
      [request.p_case, request.p_actor, request.p_request].some(
        (v) => typeof v !== "string" || !v || v.length > 200 || /[\p{Cc}\p{Cf}]/u.test(v),
      )
    )
      throw new ClearanceAccessError(403);
    return sessionBoundRead(expectedSubject, request, dependencies);
  };
}

/** Uses current app cookie verifiers. Does not issue or refresh a credential.
 * Invalid, ambiguous or unavailable durable sessions fail closed. */
export async function readExistingClearanceSession(): Promise<ExistingClearanceSession | null> {
  const [{ cookies, headers }, auth, officer] = await Promise.all([
    import("next/headers"),
    import("../../lib/auth/local-auth"),
    import("../admin/admin-accounts"),
  ]);
  const jar = await cookies(),
    host = (await headers()).get("host");
  if (!host) return null;
  const plain = jar.get(auth.SESSION_COOKIE)?.value,
    secure = jar.get(auth.SECURE_SESSION_COOKIE)?.value;
  if (plain && secure) return null;
  const verified = auth.readAdminAccounts().filter((account) => {
    const token = jar.get(auth.sessionCookieName(account))?.value;
    return (
      auth.verifyAccountSession(token, [account]) === account &&
      (auth.allowedOriginForAccount(`http://${host}`, account) ||
        auth.allowedOriginForAccount(`https://${host}`, account))
    );
  });
  const officerToken = await officer.readOfficerSessionCookie();
  const resolved = officerToken
    ? await officer.resolveOfficerLogoutSession(officerToken)
    : { status: "invalid" as const };
  if (resolved.status === "unavailable") throw new ClearanceAccessError(503);
  if (verified.length > 1 || (verified.length && resolved.status === "valid")) return null;
  if (verified.length === 1) return { subject: `env:${verified[0].username}` };
  if (resolved.status === "valid")
    return {
      subject: `officer:${resolved.account.id}`,
      officerEpoch: resolved.account.sessionEpoch,
    };
  return null;
}

/** Admission may persist a fence even if the session changes before its response.
 * That is deliberately ambiguous and must never be retried automatically. */
export function bindExistingSessionFenceRpc(
  expectedSubject: string,
  dependencies: VerifiedSessionRpcDependencies<import("./durable-fence").ClearanceFenceRequest>,
): import("./durable-fence").ClearanceFenceRpc {
  if (!validSubject(expectedSubject)) throw new ClearanceAccessError(401);
  return async (input) => {
    const request = structuredClone(input);
    const prepare = request?.operation === "prepare";
    const keys = prepare
      ? "operation,p_actor,p_case,p_digest,p_expected_version,p_request"
      : "operation,p_actor,p_case";
    if (
      !request ||
      typeof request !== "object" ||
      Array.isArray(request) ||
      !["prepare", "inspect"].includes(request.operation) ||
      Object.keys(request).sort().join(",") !== keys ||
      request.p_actor !== expectedSubject ||
      typeof request.p_case !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(request.p_case) ||
      (prepare &&
        (typeof request.p_request !== "string" ||
          !request.p_request ||
          request.p_request.length > 128 ||
          /[\p{Cc}\p{Cf}]/u.test(request.p_request) ||
          typeof request.p_digest !== "string" ||
          !/^[a-f0-9]{64}$/.test(request.p_digest) ||
          !Number.isSafeInteger(request.p_expected_version) ||
          request.p_expected_version < 0 ||
          request.p_expected_version >= Number.MAX_SAFE_INTEGER))
    )
      throw new ClearanceAccessError(403);
    return sessionBoundRead(expectedSubject, request, dependencies);
  };
}
