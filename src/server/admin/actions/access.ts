"use server";

import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  SECURE_SESSION_COOKIE,
  SESSION_COOKIE,
  SESSION_SECONDS,
  consumeLoginAttempt,
  isValidAdminEmail,
  normalizeAdminEmail,
  trustedClientThrottleKey,
} from "@/lib/auth/local-auth";
import { guardMutation } from "@/server/admin/guard";
import {
  completeSetup,
  inviteAdmin,
  resendInvite,
  updateAdminAccess,
  OFFICER_SETUP_EXPIRED_MESSAGE,
  OFFICER_SETUP_UNAVAILABLE_MESSAGE,
  type OfficerAccountPublic,
} from "@/server/admin/admin-accounts";
import { getAdminAccess } from "@/server/admin/permissions";
import { fail, type AdminResult } from "@/server/admin/result";
import {
  parseFormData,
  parseId,
  parseOfficerSections,
  parseReasonText,
} from "@/server/admin/validation";

function reviewedVersion(raw: string | undefined) {
  if (!raw || !/^[1-9]\d{0,15}$/.test(raw)) return null;
  const version = Number(raw);
  return Number.isSafeInteger(version) ? version : null;
}

async function requireSuperAdminAction(): Promise<AdminResult<never> | null> {
  const access = await getAdminAccess();
  if (access.isSuperAdmin) return null;
  return fail("forbidden", "Only a council admin can manage access.");
}

/**
 * Invites an officer admin account (lane DAL3b). Super admin only. Returns
 * the public account plus the one-time setup URL; the raw token is never
 * stored and never returned again.
 */
export async function inviteAdminAction(
  _previous: AdminResult<{ account: OfficerAccountPublic; setupUrl: string }> | null,
  formData: FormData,
): Promise<AdminResult<{ account: OfficerAccountPublic; setupUrl: string }>> {
  const denied = await requireSuperAdminAction();
  if (denied) return denied;
  const fields = parseFormData(formData, ["email", "officerId", "sections"]);
  if (!fields.ok) return fail("invalid_input", "Invite input is invalid.", fields.fieldErrors);
  const email = normalizeAdminEmail(fields.value.email ?? "");
  if (!isValidAdminEmail(email)) {
    return fail("invalid_input", "Invite input is invalid.", {
      email: "Enter a valid email address.",
    });
  }
  const sections = parseOfficerSections(
    (fields.value.sections ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
  if (!sections.ok) return fail("invalid_input", "Invite input is invalid.", sections.fieldErrors);
  const officerId = (fields.value.officerId ?? "").trim() || undefined;
  const guarded = await guardMutation("admin-access");
  if (!guarded.ok) return guarded;
  const result = await inviteAdmin({ email, officerId, sections: sections.value }, guarded.data);
  return result;
}

/**
 * Changes an officer's sections or active flag (lane DAL3b). Super admin
 * only. Section changes and deactivation bump the session epoch, signing the
 * officer out on their next request.
 */
export async function updateAdminAccessAction(
  _previous: AdminResult<OfficerAccountPublic> | null,
  formData: FormData,
): Promise<AdminResult<OfficerAccountPublic>> {
  const denied = await requireSuperAdminAction();
  if (denied) return denied;
  const fields = parseFormData(formData, ["id", "sections", "active", "reason", "expectedVersion"]);
  if (!fields.ok) return fail("invalid_input", "Access input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id ?? "", 64);
  if (!id.ok) return fail("invalid_input", "Account ID is invalid.", id.fieldErrors);
  const patch: { sections?: OfficerAccountPublic["sections"]; active?: boolean } = {};
  if (fields.value.sections !== undefined) {
    const sections = parseOfficerSections(
      fields.value.sections
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
    );
    if (!sections.ok)
      return fail("invalid_input", "Access input is invalid.", sections.fieldErrors);
    patch.sections = sections.value;
  }
  if (fields.value.active !== undefined) {
    const rawActive = fields.value.active;
    if (rawActive !== "true" && rawActive !== "false") {
      return fail("invalid_input", "Access input is invalid.", {
        active: "Active must be true or false.",
      });
    }
    patch.active = rawActive === "true";
  }
  const reason =
    fields.value.reason === undefined ? undefined : parseReasonText(fields.value.reason);
  if (reason && !reason.ok)
    return fail("invalid_input", "Access input is invalid.", reason.fieldErrors);
  const expectedVersion = reviewedVersion(fields.value.expectedVersion);
  if (!expectedVersion) return fail("conflict", "Reload and review this account before saving.");
  const guarded = await guardMutation("admin-access");
  if (!guarded.ok) return guarded;
  return updateAdminAccess(id.value, patch, {
    ...guarded.data,
    expectedVersion,
    ...(reason?.ok ? { reason: reason.value } : {}),
  });
}

/**
 * Issues a fresh setup link, invalidating the previous one (lane DAL3b).
 * Super admin only.
 */
export async function resendInviteAction(
  _previous: AdminResult<{ account: OfficerAccountPublic; setupUrl: string }> | null,
  formData: FormData,
): Promise<AdminResult<{ account: OfficerAccountPublic; setupUrl: string }>> {
  const denied = await requireSuperAdminAction();
  if (denied) return denied;
  const fields = parseFormData(formData, ["id", "expectedVersion"]);
  if (!fields.ok) return fail("invalid_input", "Invite input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id ?? "", 64);
  if (!id.ok) return fail("invalid_input", "Account ID is invalid.", id.fieldErrors);
  const expectedVersion = reviewedVersion(fields.value.expectedVersion);
  if (!expectedVersion) return fail("conflict", "Reload and review this account before resending.");
  const guarded = await guardMutation("admin-access");
  if (!guarded.ok) return guarded;
  return resendInvite(id.value, { ...guarded.data, expectedVersion });
}

/**
 * Completes first-time password setup from /access/setup (lane DAL3b).
 * Public endpoint, rate-limited like sign-in. Success signs the officer in.
 */
export async function completeSetupAction(_previous: string, formData: FormData): Promise<string> {
  const fields = parseFormData(formData, ["token", "newPassword", "confirmPassword"]);
  if (!fields.ok) return "This link is invalid. Ask a council admin for a new one.";
  const token = fields.value.token ?? "";
  const password = fields.value.newPassword ?? "";
  const confirm = fields.value.confirmPassword ?? "";
  if (!token) return OFFICER_SETUP_EXPIRED_MESSAGE;
  if (password !== confirm) return "The passwords do not match. Try again.";
  // Per-domain gate applied BEFORE consuming the token, so a cross-origin
  // setup POST can never burn a legitimate invite link.
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  const host = requestHeaders.get("host");
  const { isAllowedRequestOrigin } = await import("@/lib/auth/request-origin");
  const { isLoopbackSameOrigin } = await import("@/lib/auth/local-auth");
  const originOk = isAllowedRequestOrigin(origin, host) || isLoopbackSameOrigin(origin, host);
  if (!originOk) return OFFICER_SETUP_EXPIRED_MESSAGE;
  if (
    !consumeLoginAttempt(
      Date.now(),
      trustedClientThrottleKey(
        requestHeaders.get("x-forwarded-for"),
        requestHeaders.get("x-real-ip"),
      ),
    )
  ) {
    return "Too many attempts. Wait a minute and try again.";
  }
  let result;
  try {
    result = await completeSetup(token, password);
  } catch {
    return OFFICER_SETUP_UNAVAILABLE_MESSAGE;
  }
  if (!result.ok) return result.error.message;
  const cookieStore = await cookies();
  const { resolveRequestOrigin } = await import("@/lib/auth/request-origin");
  const { officerSessionCookieFlagsForOrigin } = await import("@/lib/auth/officer-session");
  const officerFlags = officerSessionCookieFlagsForOrigin(resolveRequestOrigin(host));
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
  cookieStore.set(officerFlags.name, result.data.sessionToken, {
    httpOnly: true,
    secure: officerFlags.secure,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  redirect("/admin");
}
