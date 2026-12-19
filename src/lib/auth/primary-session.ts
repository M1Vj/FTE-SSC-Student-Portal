import "server-only";

import { cookies, headers } from "next/headers";
import {
  allowedOriginForAccount,
  recordAccountSessionActivity,
  reportUnavailableAdminConfig,
  sessionCookieName,
  verifyAccountSession,
  type AdminAccount,
} from "./local-auth";
import { readOfficerSessionSecret, verifyOfficerSession } from "./officer-session";
import { resolveRequestOrigin } from "./request-origin";
import { resolvePrimaryAccounts } from "@/server/admin/primary-accounts";

// Reuse the primary/officer session cookie names directly so partial
// local-auth mocks in unit tests stay compatible without extra exports.
const PRIMARY_SESSION_COOKIE = "fte-local-admin";
const PRIMARY_SECURE_SESSION_COOKIE = "__Host-fte-local-admin";

export type VerifiedPrimarySession = {
  account: AdminAccount;
  token: string;
};

export type PrimarySessionResolution =
  | { status: "no_request_scope" }
  | { status: "none" }
  | { status: "verified"; session: VerifiedPrimarySession };

/**
 * Single request-scoped primary-session resolver shared by hasAdminSession()
 * and getAdminAccess() so dual-cookie ambiguity rejection, officer-token fast
 * skip, origin checks, and single-match verification stay identical across routes.
 */
export async function resolveVerifiedPrimarySession(options?: {
  recordActivity?: boolean;
}): Promise<PrimarySessionResolution> {
  let host: string | null;
  try {
    host = (await headers()).get("host");
  } catch {
    return { status: "no_request_scope" };
  }
  const requestOrigin = resolveRequestOrigin(host);
  if (!requestOrigin) return { status: "none" };
  let cookieStore: Awaited<ReturnType<typeof cookies>>;
  try {
    cookieStore = await cookies();
  } catch {
    return { status: "none" };
  }
  // Reject ambiguous dual-cookie state in every mode, matching readOfficerSessionCookie.
  const plainCookie = cookieStore.get(PRIMARY_SESSION_COOKIE)?.value;
  const secureCookie = cookieStore.get(PRIMARY_SECURE_SESSION_COOKIE)?.value;
  if (plainCookie && secureCookie) return { status: "none" };
  const activeCookie = plainCookie || secureCookie;
  if (!activeCookie) return { status: "none" };
  // Skip primary lookup when the sole cookie already verifies as a signed officer token.
  const officerSecret = readOfficerSessionSecret();
  if (officerSecret && verifyOfficerSession(activeCookie, officerSecret)) {
    return { status: "none" };
  }

  let accounts;
  try {
    accounts = await resolvePrimaryAccounts(requestOrigin);
  } catch {
    return { status: "none" };
  }
  if (accounts.length === 0) {
    reportUnavailableAdminConfig();
    return { status: "none" };
  }
  const matches = accounts
    .map((account) => {
      const cookieName = sessionCookieName(account);
      const token =
        cookieName === PRIMARY_SECURE_SESSION_COOKIE
          ? secureCookie
          : cookieName === PRIMARY_SESSION_COOKIE
            ? plainCookie
            : undefined;
      return { account, token };
    })
    .filter(({ account, token }) => {
      if (!token) return false;
      if (verifyAccountSession(token, [account]) !== account) return false;
      // Origin-pinned binding: the account origin is the serving origin, so a
      // token issued for another host fails its HMAC check there. The Host check
      // below keeps the legacy loopback alias behavior for sandbox accounts.
      return (
        allowedOriginForAccount(requestOrigin, account) ||
        allowedOriginForAccount(`http://${host}`, account) ||
        allowedOriginForAccount(`https://${host}`, account)
      );
    });
  if (matches.length !== 1) return { status: "none" };
  const active = matches[0];
  if (!active?.token) return { status: "none" };
  if (options?.recordActivity) {
    recordAccountSessionActivity(active.token);
  }
  return {
    status: "verified",
    session: { account: active.account, token: active.token },
  };
}
