"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { logger } from "@/lib/logger";
import {
  allowedRequestOriginForAccount,
  clearAccountLoginFailures,
  normalizeAdminEmail,
  trustedClientThrottleKey,
  consumeLoginAttempt,
  createAccountSession,
  isAccountLoginLocked,
  recordFailedAccountLogin,
  reportUnavailableAdminConfig,
  revokeAccountSession,
  sessionCookieName,
  SESSION_COOKIE,
  SECURE_SESSION_COOKIE,
  SESSION_SECONDS,
  verifyAccountCredentials,
  verifyAccountSession,
  type AdminAccount,
} from "@/lib/auth/local-auth";
import { isAllowedRequestOrigin, resolveRequestOrigin } from "@/lib/auth/request-origin";

export async function login(_previous: string, formData: FormData): Promise<string> {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  const host = requestHeaders.get("host");
  const requestOrigin = resolveRequestOrigin(host);
  if (!requestOrigin || !isAllowedRequestOrigin(origin, host)) {
    return "Sign-in is unavailable on this address.";
  }
  const { resolvePrimaryAccounts } = await import("@/server/admin/primary-accounts");
  const accounts = await resolvePrimaryAccounts(requestOrigin);
  if (accounts.length === 0) reportUnavailableAdminConfig();
  // Hosted accounts bind to this serving origin; isolated sandbox accounts
  // retain their existing configured origin restrictions.
  const candidates = accounts.filter((account) =>
    allowedRequestOriginForAccount(account, origin, host),
  );
  if (accounts.length === 0 || candidates.length === 0) {
    return "Sign-in is unavailable on this address.";
  }
  const throttleKey = trustedClientThrottleKey(
    requestHeaders.get("x-forwarded-for"),
    requestHeaders.get("x-real-ip"),
  );
  if (!consumeLoginAttempt(Date.now(), throttleKey))
    return "Too many attempts. Wait a minute and try again.";
  const identifier = formData.get("username");
  const password = formData.get("password");
  if (
    typeof identifier !== "string" ||
    typeof password !== "string" ||
    formData.getAll("username").length !== 1 ||
    formData.getAll("password").length !== 1
  ) {
    await verifyAccountCredentials("", "invalid", candidates);
    return "Check your email and password.";
  }
  let account: AdminAccount | null = null;
  // M2: resolve the realm first. Env lockout applies ONLY to real env
  // usernames/emails; officer identifiers never touch the env lock map, so
  // one realm's failures cannot lock the other. Unknown officer identities
  // still run a dummy scrypt inside verifyOfficerCredentials.
  const normalizedIdentifier = normalizeAdminEmail(identifier);
  const isEnvIdentifier = candidates.some(
    (candidate) =>
      candidate.username === identifier ||
      (typeof candidate.email === "string" && candidate.email === normalizedIdentifier),
  );
  if (!isEnvIdentifier) {
    // Officer realm: no env lockout, no env failure counting. Successful
    // officer sign-in must not count as an env failure.
    const officerError = await tryOfficerSignIn(identifier, password);
    if (officerError === null) return "Check your email and password.";
    if (officerError === "unavailable") return "Sign-in is unavailable. Try again later.";
    return officerError;
  }
  // Env realm: locked check BEFORE scrypt so locked accounts skip hashing.
  if (isAccountLoginLocked(identifier, candidates)) return "Check your email and password.";
  try {
    account = await verifyAccountCredentials(identifier, password, candidates);
  } catch {
    return "Sign-in is unavailable. Try again later.";
  }
  if (!account) {
    recordFailedAccountLogin(identifier, candidates);
    return "Check your email and password.";
  }
  clearAccountLoginFailures(identifier, candidates);
  const cookieStore = await cookies();
  revokeAccountSession(cookieStore.get(sessionCookieName(account))?.value, candidates);
  // B3 fixation: an env sign-in clears any officer cookie so exactly one identity stays active.
  cookieStore.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: false,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  cookieStore.set(SECURE_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  cookieStore.set(sessionCookieName(account), createAccountSession(account), {
    httpOnly: true,
    secure: account.secure,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  redirect("/admin");
}

function parseV2PrimarySubject(token: string | undefined): string | null {
  if (!token || token.length > 1024) return null;
  try {
    const payload: unknown = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString());
    if (
      typeof payload === "object" &&
      payload !== null &&
      !Array.isArray(payload) &&
      (payload as { version?: unknown }).version === 2 &&
      typeof (payload as { subject?: unknown }).subject === "string" &&
      (payload as { subject: string }).subject.length > 0
    ) {
      return (payload as { subject: string }).subject;
    }
  } catch {
    return null;
  }
  return null;
}

export async function logout(expectedAdmissionId?: unknown) {
  let hasBoundAdmission = false;
  let boundAdmissionId: string | null = null;
  if (expectedAdmissionId !== undefined) {
    if (typeof FormData !== "undefined" && expectedAdmissionId instanceof FormData) {
      if (expectedAdmissionId.has("admissionId")) {
        hasBoundAdmission = true;
        const raw = expectedAdmissionId.get("admissionId");
        boundAdmissionId = typeof raw === "string" ? raw : null;
      }
    } else {
      hasBoundAdmission = true;
      boundAdmissionId = typeof expectedAdmissionId === "string" ? expectedAdmissionId : null;
    }
  }
  if (hasBoundAdmission) {
    const { timingSafeEqual } = await import("node:crypto");
    const { deriveAdminAdmissionId, isValidAdminAdmissionId } = await import(
      "@/server/admin/admission"
    );
    if (!isValidAdminAdmissionId(boundAdmissionId)) {
      redirect("/");
    }
    const matchesExpected = (actual: string | null): boolean =>
      Boolean(
        actual &&
          isValidAdminAdmissionId(actual) &&
          timingSafeEqual(Buffer.from(actual, "utf8"), Buffer.from(boundAdmissionId, "utf8")),
      );

    const cookieStore = await cookies();
    const plainCookie = cookieStore.get(SESSION_COOKIE)?.value;
    const secureCookie = cookieStore.get(SECURE_SESSION_COOKIE)?.value;
    if (plainCookie && secureCookie) {
      redirect("/");
    }

    const { readOfficerSessionCookie, resolveOfficerLogoutSession, revokeOfficerSessions } =
      await import("@/server/admin/admin-accounts");
    const { readOfficerSessionSecret, verifyOfficerSession } = await import(
      "@/lib/auth/officer-session"
    );
    const officerRaw = await readOfficerSessionCookie();
    const officerSecret = readOfficerSessionSecret();
    const verifiedOfficer =
      officerRaw && officerSecret ? verifyOfficerSession(officerRaw, officerSecret) : null;
    if (verifiedOfficer && officerRaw && officerSecret) {
      const currentOfficerAdmission = deriveAdminAdmissionId(
        "officer",
        verifiedOfficer.accountId,
        officerRaw,
        officerSecret,
      );
      if (!matchesExpected(currentOfficerAdmission)) {
        redirect("/");
      }
      let revokedOfficerId: string | null = verifiedOfficer.accountId;
      let revokeFailed = false;
      try {
        const session = await resolveOfficerLogoutSession(officerRaw);
        if (session.status === "unavailable") {
          revokedOfficerId = session.accountId;
          revokeFailed = true;
        } else if (session.status === "valid") {
          revokedOfficerId = session.account.id;
          const revoked = await revokeOfficerSessions(session.account.id);
          if (!revoked.ok) revokeFailed = true;
        }
      } catch {
        if (revokedOfficerId) revokeFailed = true;
      }
      if (revokeFailed) {
        logger.warn("officer_logout_revoke_failed", {
          officerId: revokedOfficerId ?? "unknown",
        });
      }
      cookieStore.set(SESSION_COOKIE, "", {
        httpOnly: true,
        secure: false,
        sameSite: "strict",
        path: "/",
        maxAge: 0,
      });
      cookieStore.set(SECURE_SESSION_COOKIE, "", {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        maxAge: 0,
      });
      redirect(revokeFailed ? "/access?signout=partial" : "/");
    }

    const requestHeaders = await headers();
    const logoutOrigin = resolveRequestOrigin(requestHeaders.get("host"));
    const { readPrimarySessionSecret, resolvePrimaryAccounts, revokePrimaryAccountSessions } =
      await import("@/server/admin/primary-accounts");
    const accounts = await resolvePrimaryAccounts(logoutOrigin);
    const candidates = accounts.filter((account) =>
      allowedRequestOriginForAccount(
        account,
        requestHeaders.get("origin"),
        requestHeaders.get("host"),
      ),
    );
    const active = candidates
      .map((candidate) => ({
        candidate,
        token: cookieStore.get(sessionCookieName(candidate))?.value,
      }))
      .find(({ candidate, token }) => verifyAccountSession(token, [candidate]) === candidate);
    if (!active?.token) {
      const { isExplicitSandbox } = await import("@/server/admin/data-mode");
      if (!isExplicitSandbox() && accounts.length === 0) {
        const token = plainCookie || secureCookie;
        const subject = parseV2PrimarySubject(token);
        if (subject && token) {
          if (!isAllowedRequestOrigin(requestHeaders.get("origin"), requestHeaders.get("host"))) {
            redirect("/");
          }
          const primarySecret = readPrimarySessionSecret();
          if (primarySecret) {
            const outageAdmission = deriveAdminAdmissionId(
              "primary",
              subject,
              token,
              primarySecret,
            );
            if (!matchesExpected(outageAdmission)) {
              redirect("/");
            }
            logger.warn("primary_logout_revoke_failed", { reason: "accounts_unavailable" });
            cookieStore.set(SESSION_COOKIE, "", {
              httpOnly: true,
              secure: false,
              sameSite: "strict",
              path: "/",
              maxAge: 0,
            });
            cookieStore.set(SECURE_SESSION_COOKIE, "", {
              httpOnly: true,
              secure: true,
              sameSite: "strict",
              path: "/",
              maxAge: 0,
            });
            redirect("/access?signout=partial");
          }
          redirect("/access?signout=partial");
        }
      }
      redirect("/");
    }
    const currentPrimaryAdmission = deriveAdminAdmissionId(
      "primary",
      active.candidate.username,
      active.token,
      active.candidate.secret,
    );
    if (!matchesExpected(currentPrimaryAdmission)) {
      redirect("/");
    }
    let revokeFailed = false;
    revokeAccountSession(active.token, candidates);
    try {
      if (!(await revokePrimaryAccountSessions(active.candidate.username, logoutOrigin))) {
        revokeFailed = true;
      }
    } catch {
      revokeFailed = true;
    }
    cookieStore.set(sessionCookieName(active.candidate), "", {
      httpOnly: true,
      secure: active.candidate.secure,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    cookieStore.set(SESSION_COOKIE, "", {
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    cookieStore.set(SECURE_SESSION_COOKIE, "", {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    redirect(revokeFailed ? "/access?signout=partial" : "/");
  }
  const requestHeaders = await headers();
  const logoutOrigin = resolveRequestOrigin(requestHeaders.get("host"));
  const { resolvePrimaryAccounts, revokePrimaryAccountSessions } = await import(
    "@/server/admin/primary-accounts"
  );
  const accounts = await resolvePrimaryAccounts(logoutOrigin);
  const candidates = accounts.filter((account) =>
    allowedRequestOriginForAccount(
      account,
      requestHeaders.get("origin"),
      requestHeaders.get("host"),
    ),
  );
  const cookieStore = await cookies();
  // M1: officer logout revokes ALL sessions for that officer by incrementing
  // the epoch, independently of env-account candidates. The officer identity
  // is authenticated on its own; a missing env candidate never skips this.
  // Lane DAL2 item S1: a failed durable revoke still clears the local cookies
  // below, but the access page reports that other sessions may survive.
  let revokedOfficerId: string | null = null;
  let revokeFailed = false;
  try {
    const { readOfficerSessionCookie, resolveOfficerLogoutSession, revokeOfficerSessions } =
      await import("@/server/admin/admin-accounts");
    const raw = await readOfficerSessionCookie();
    const session = await resolveOfficerLogoutSession(raw);
    if (session.status === "unavailable") {
      revokedOfficerId = session.accountId;
      revokeFailed = true;
    } else if (session.status === "valid") {
      revokedOfficerId = session.account.id;
      const revoked = await revokeOfficerSessions(session.account.id);
      if (!revoked.ok) revokeFailed = true;
    }
  } catch {
    // Revocation failure still clears cookies below (fail closed on cookies).
    if (revokedOfficerId) revokeFailed = true;
  }
  if (revokeFailed) {
    logger.warn("officer_logout_revoke_failed", { officerId: revokedOfficerId ?? "unknown" });
  }
  // A missing hosted row cannot confirm durable revocation of a primary
  // cookie. Officer invalid/unavailable outcomes stay distinct above.
  const { isExplicitSandbox } = await import("@/server/admin/data-mode");
  if (
    !isExplicitSandbox() &&
    accounts.length === 0 &&
    !revokedOfficerId &&
    [SESSION_COOKIE, SECURE_SESSION_COOKIE].some((name) => {
      const token = cookieStore.get(name)?.value;
      if (!token || token.length > 1024) return false;
      try {
        // This only selects a warning; it never authenticates a token or
        // selects a row to revoke. Invalid officer cookies stay quiet.
        const payload = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString());
        return payload?.version === 2 && typeof payload.subject === "string";
      } catch {
        return false;
      }
    })
  ) {
    revokeFailed = true;
  }
  if (candidates.length === 0) {
    cookieStore.set(SESSION_COOKIE, "", {
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    cookieStore.set(SECURE_SESSION_COOKIE, "", {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    redirect(revokeFailed ? "/access?signout=partial" : "/");
  }
  // Clear with the owning account's cookie flags so the deletion matches how
  // the session cookie was set (universal sessions are non-Secure).
  const active = candidates
    .map((candidate) => ({
      candidate,
      token: cookieStore.get(sessionCookieName(candidate))?.value,
    }))
    .find(({ candidate, token }) => verifyAccountSession(token, [candidate]) === candidate);
  if (active) {
    revokeAccountSession(active.token, candidates);
    try {
      if (!(await revokePrimaryAccountSessions(active.candidate.username, logoutOrigin))) {
        revokeFailed = true;
      }
    } catch {
      revokeFailed = true;
    }
    cookieStore.set(sessionCookieName(active.candidate), "", {
      httpOnly: true,
      secure: active.candidate.secure,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
  }
  // DAL3c B1/B3: sign-in, setup and logout set and clear the same officer
  // name, and logout always clears both names so no identity survives.
  cookieStore.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: false,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  cookieStore.set(SECURE_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  redirect(revokeFailed ? "/access?signout=partial" : "/");
}

/**
 * DAL3b officer sign-in fallback for the shared /access form. Returns null
 * for the generic "incorrect" error, "unavailable" when the account backend
 * cannot be reached, or a specific message only for rate limiting. Success
 * sets the officer session cookie and redirects to /admin (never returns).
 */
async function tryOfficerSignIn(
  identifier: string,
  password: string,
): Promise<null | "unavailable" | string> {
  const { issueOfficerSession, officerSessionCookieFlagsForOrigin } = await import(
    "@/lib/auth/officer-session"
  );
  const {
    clearOfficerLoginFailures,
    isOfficerLoginLocked,
    recordOfficerFailedLogin,
    recordOfficerSignIn,
    verifyOfficerCredentials,
  } = await import("@/server/admin/admin-accounts");
  let account = null;
  // M2: officer lock is checked BEFORE scrypt. Unknown identities still run
  // a dummy scrypt inside verifyOfficerCredentials.
  if (isOfficerLoginLocked(identifier)) return null;
  try {
    account = await verifyOfficerCredentials(identifier, password);
  } catch {
    return "unavailable";
  }
  if (!account) {
    recordOfficerFailedLogin(identifier);
    return null;
  }
  clearOfficerLoginFailures(identifier);
  await recordOfficerSignIn(account.id).catch(() => {});
  const sessionToken = issueOfficerSession(account.id, account.sessionEpoch);
  if (!sessionToken) return "unavailable";
  const cookieStore = await cookies();
  const servingOrigin = resolveRequestOrigin((await headers()).get("host"));
  if (!servingOrigin) return "unavailable";
  const officerFlags = officerSessionCookieFlagsForOrigin(servingOrigin);
  // B3 fixation: an officer sign-in clears any env-account cookie so exactly
  // one identity stays active. Revoke the env token first so it cannot be reused.
  const { resolvePrimaryAccounts } = await import("@/server/admin/primary-accounts");
  const envAccounts = await resolvePrimaryAccounts(servingOrigin);
  for (const envAccount of envAccounts) {
    revokeAccountSession(cookieStore.get(sessionCookieName(envAccount))?.value, envAccounts);
  }
  cookieStore.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: false,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  cookieStore.set(SECURE_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  cookieStore.set(officerFlags.name, sessionToken, {
    httpOnly: true,
    secure: officerFlags.secure,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  redirect("/admin");
}
