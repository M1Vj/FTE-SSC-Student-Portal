import "server-only";

import type { AdminAccess } from "@/server/admin/permissions";
import { clearanceSetupAvailable } from "@/server/clearance/installed-runtime";
import { readClearanceOperatorSession } from "@/server/clearance/operator-session";
import { hasRosterOperatorAccess } from "@/server/clearance/roster-settings-runtime";

export async function getRosterAccess(access: AdminAccess) {
  const connected = clearanceSetupAvailable();
  const session = connected ? await readClearanceOperatorSession().catch(() => null) : null;
  const operatorAuthorized = session !== null && (await hasRosterOperatorAccess(session));

  return {
    // Matches the menu, so its link always opens a page. Only operators receive student data.
    canView: access.isSuperAdmin || access.sections.includes("clearance") || operatorAuthorized,
    props: { connected, operatorAuthorized, canManageAccounts: access.isSuperAdmin },
  } as const;
}
