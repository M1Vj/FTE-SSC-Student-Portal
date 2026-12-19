import "server-only";

import { headers } from "next/headers";
import {
  allowedRequestOriginForAccount,
  consumeWriteAttempt,
  isLoopbackSameOrigin,
  trustedClientThrottleKey,
} from "@/lib/auth/local-auth";
import { isAllowedRequestOrigin, resolveRequestOrigin } from "@/lib/auth/request-origin";
import { resolvePrimaryAccounts } from "./primary-accounts";
import { getWriteCapability } from "./get-store";
import { getAdminActor, resolveRequestId } from "./actor";
import { GUARD_NAMESPACE_SECTION, type AdminSection } from "./permissions";
import { readOfficerSessionCookie, resolveOfficerSession } from "./admin-accounts";
import { fail, ok, type AdminResult } from "./result";

export type GuardedMutation = { actor: string; requestId: string };

export async function guardMutation(
  namespace: string,
  additionalSection?: AdminSection,
  options?: { officersOnly?: boolean },
): Promise<AdminResult<GuardedMutation>> {
  // NOTE: headers() throws outside a request scope (plain unit tests), so it
  // is only read after a session of either kind has been established.
  const actor = await getAdminActor();

  let sections: readonly string[] | null = null;
  let isSuperAdmin = false;
  let guarded: GuardedMutation | null = null;
  let origin: string | null = null;
  let host: string | null = null;
  let forwardedFor: string | null = null;
  let realIp: string | null = null;

  if (actor) {
    const requestHeaders = await headers();
    host = requestHeaders.get("host");
    const requestOrigin = resolveRequestOrigin(host);
    const accounts = requestOrigin ? await resolvePrimaryAccounts(requestOrigin) : [];
    const account = accounts.filter(
      (candidate) => (candidate.email || candidate.username) === actor.actor,
    );
    if (account.length !== 1 || !account[0]) {
      return fail("unauthorized", "An administrator session is required.");
    }
    const active = account[0];
    origin = requestHeaders.get("origin");
    forwardedFor = requestHeaders.get("x-forwarded-for");
    realIp = requestHeaders.get("x-real-ip");
    // Per-domain sessions: Origin must exactly match the serving Host/scheme.
    // The legacy pinned-account alias stays as a sandbox fallback so existing
    // loopback tests keep their behavior.
    if (!isAllowedRequestOrigin(origin, host)) {
      return fail("forbidden_origin", "This request origin is not allowed.");
    }
    if (!allowedRequestOriginForAccount(active, origin, host)) {
      return fail("forbidden_origin", "This request origin is not allowed.");
    }
    isSuperAdmin = true;
  } else {
    const session = await resolveOfficerSession(await readOfficerSessionCookie());
    if (!session) return fail("unauthorized", "An administrator session is required.");
    const requestHeaders = await headers();
    origin = requestHeaders.get("origin");
    host = requestHeaders.get("host");
    forwardedFor = requestHeaders.get("x-forwarded-for");
    realIp = requestHeaders.get("x-real-ip");
    // Officers follow the serving origin (not a stale canonical URL) so a
    // localhost dev server stays usable while connected to the hosted DB.
    const officerAllowed =
      isAllowedRequestOrigin(origin, host) || isLoopbackSameOrigin(origin, host);
    if (!officerAllowed) {
      return fail("forbidden_origin", "This request origin is not allowed.");
    }
    sections = session.sections;
    guarded = { actor: session.email, requestId: resolveRequestId(null) };
  }

  const required = GUARD_NAMESPACE_SECTION[namespace];
  if (!required) return fail("forbidden", "This action is not available.");
  if (required === "super") {
    if (!isSuperAdmin) return fail("forbidden", "Only a council admin can do this.");
  } else if (!isSuperAdmin && !(sections ?? []).includes(required)) {
    return fail("forbidden", "This section is not available to your account.");
  }
  if (additionalSection && !isSuperAdmin && !sections?.includes(additionalSection)) {
    return fail("forbidden", "Your account does not have access to make this change.");
  }

  if (isSuperAdmin && options?.officersOnly)
    return fail("forbidden", "Use the permanent delete confirmation to delete this item.");

  if (!consumeWriteAttempt(namespace, Date.now(), trustedClientThrottleKey(forwardedFor, realIp))) {
    return fail("rate_limited", "Too many changes. Wait a moment and try again.");
  }

  const capability = getWriteCapability();
  if (capability.mode === "sandbox" && process.env.NODE_ENV === "production") {
    return fail("upstream_error", "Database writes are unavailable. No changes were saved.");
  }

  return ok(capability.mode, actor ?? guarded ?? { actor: "", requestId: "" });
}
