import "server-only";

import type { AdminAccess } from "@/server/admin/permissions";
import {
  clearanceSetupAvailable,
  hasClearanceOfficerAccess,
} from "@/server/clearance/installed-runtime";
import { readClearanceOperatorSession } from "@/server/clearance/operator-session";
import { hasRosterOperatorAccess } from "@/server/clearance/roster-settings-runtime";

export async function getSettingsRosterAccess(access: AdminAccess) {
  const canAccessSettings = access.isSuperAdmin || access.sections.includes("settings");
  const connected = clearanceSetupAvailable();
  const session = connected ? await readClearanceOperatorSession().catch(() => null) : null;
  const operatorAuthorized = session !== null && (await hasRosterOperatorAccess(session));
  const deskAvailable =
    operatorAuthorized && !canAccessSettings && (await hasClearanceOfficerAccess());
  const clearanceFallbackHref = deskAvailable ? "/admin/clearance" : "/admin/clearance/setup";

  return {
    canManageRoster: access.isSuperAdmin || operatorAuthorized,
    props: { connected, operatorAuthorized, canAccessSettings, clearanceFallbackHref },
  } as const;
}
