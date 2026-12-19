import "server-only";

import { redirect, notFound } from "next/navigation";
import { hasAdminSession } from "@/lib/auth/require-admin";
import { readAdminAccounts, recordAccountSessionActivity } from "@/lib/auth/local-auth";
import { readOfficerSessionSecret, verifyOfficerSession } from "@/lib/auth/officer-session";
import { resolveVerifiedPrimarySession } from "@/lib/auth/primary-session";
import { deriveAdminAdmissionId } from "./admission";
import { isExplicitSandbox } from "./data-mode";

/**
 * Admin sections for nav filtering and per-page guards (lane DAL3a).
 * The single AdminSection definition lives in KIT2's
 * src/components/admin/ui/sections.ts; this module re-exports it.
 */
import { ALL_ADMIN_SECTIONS, type AdminSection } from "@/components/admin/ui/sections";
import { readOfficerSessionCookie, resolveOfficerSession } from "./admin-accounts";

export type { AdminSection } from "@/components/admin/ui/sections";

export type AdminAccess = {
  /** Stable account subject; optional only for legacy callers and fixtures. */
  accountId?: string;
  /** Opaque, domain-separated per-authentication ID derived at the verified session boundary. */
  admissionId?: string | null;
  isSuperAdmin: boolean;
  sections: AdminSection[];
  email: string;
  displayName: string;
};

/**
 * Guard namespace -> section mapping (lane DAL3b). ONE explicit table covers
 * every mutation entry point; an unknown namespace fails closed in
 * guardMutation. "admin-access" is super-admin-only and maps to no section.
 */
export const GUARD_NAMESPACE_SECTION: Record<string, AdminSection | "super"> = {
  "admin-expenses": "finances",
  "admin-public-funds": "finances",
  "admin-records": "records",
  "admin-meetings": "meetings",
  "admin-messages": "messages",
  "admin-projects": "projects",
  "admin-documents-projects": "projects",
  "admin-documents-finances": "finances",
  "admin-documents-meetings": "meetings",
  "admin-events": "events",
  "admin-event-attendance": "event-attendance",
  "admin-event-attendance-roster": "event-attendance",
  "admin-payments-roster": "payments",
  "admin-officers": "officers",
  "admin-terms": "super",
  "admin-settings": "settings",
  "site-settings": "settings",
  "admin-access": "super",
  "admin-hard-delete": "super",
};

async function resolvePrimaryAdminAccess(): Promise<{
  accountId: string;
  admissionId: string | null;
  email: string;
  displayName: string;
} | null> {
  const resolved = await resolveVerifiedPrimarySession();
  if (resolved.status === "no_request_scope") {
    // Unit tests without a request scope may fall back to the sandbox reader,
    // but only in the explicit isolated sandbox. Production / live mode always
    // fails closed and never falls back to env credentials.
    if (!isExplicitSandbox()) return null;
    if (!(await hasAdminSession())) return null;
    const accounts = readAdminAccounts();
    if (accounts.length !== 1) return null;
    const only = accounts[0];
    if (!only) return null;
    return {
      accountId: `env:${only.username}`,
      admissionId: null,
      email: (only.email ?? "").trim(),
      displayName: only.username || (only.email ?? "").trim() || "Council admin",
    };
  }
  if (resolved.status !== "verified") return null;
  const { account, token } = resolved.session;
  const admissionId = deriveAdminAdmissionId("primary", account.username, token, account.secret);
  if (!admissionId) return null;
  recordAccountSessionActivity(token);
  const prefix = isExplicitSandbox() ? "env" : "primary";
  return {
    accountId: `${prefix}:${account.username}`,
    admissionId,
    email: (account.email ?? "").trim(),
    displayName: account.username || (account.email ?? "").trim() || "Council admin",
  };
}

import { createElement } from "react";

/**
 * Renders the "no access" state for signed-in officers without the section
 * (lane DAL3b). Page lanes can restyle this component later; the guard calls
 * notFound() so the page URL is never confirmed to unauthorized users.
 */
export function NoAdminAccess() {
  return createElement(
    "p",
    null,
    "You don't have access to this page. Ask a council admin to add it.",
  );
}

/**
 * Returns the signed-in admin's access (redirects to /access without a
 * session). Env-configured accounts are super admins with all sections;
 * officer accounts (lane DAL3b) get exactly their granted sections.
 */
export async function getAdminAccess(): Promise<AdminAccess> {
  const primary = await resolvePrimaryAdminAccess();
  if (primary) {
    return {
      isSuperAdmin: true,
      accountId: primary.accountId,
      admissionId: primary.admissionId,
      sections: [...ALL_ADMIN_SECTIONS],
      email: primary.email,
      displayName: primary.displayName,
    };
  }
  const officerToken = await readOfficerSessionCookie();
  const session = await resolveOfficerSession(officerToken);
  if (!session) redirect("/access");
  const officerSecret = readOfficerSessionSecret();
  const verifiedOfficer =
    officerToken && officerSecret ? verifyOfficerSession(officerToken, officerSecret) : null;
  const admissionId =
    verifiedOfficer && verifiedOfficer.accountId === session.id && officerToken && officerSecret
      ? deriveAdminAdmissionId("officer", session.id, officerToken, officerSecret)
      : null;
  if (!admissionId && !isExplicitSandbox()) {
    redirect("/access");
  }
  return {
    isSuperAdmin: false,
    accountId: `officer:${session.id}`,
    admissionId,
    sections: [...session.sections],
    email: session.email,
    displayName: session.email,
  };
}

/**
 * Page guard: redirects to /access without a session; renders the "no
 * access" state (via notFound-style handling) when the signed-in account
 * lacks the section.
 */
export async function requireAdminSection(section: AdminSection): Promise<AdminAccess> {
  const access = await getAdminAccess();
  if (!access.sections.includes(section)) notFound();
  return access;
}

/** Settings/corrections guard: only the super admin passes (DAL3b extends this). */
export async function requireSuperAdmin(): Promise<AdminAccess> {
  const access = await getAdminAccess();
  if (!access.isSuperAdmin) redirect("/admin");
  return access;
}
