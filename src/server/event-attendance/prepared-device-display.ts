import "server-only";
import type { PreparedDevice } from "@/domain/event-pass";
import type { AdminAccess } from "@/server/admin/permissions";
import { listAdminAccounts } from "@/server/admin/admin-accounts";
import { getAdminStore } from "@/server/admin/get-store";

export async function preparedDeviceDisplay(devices: PreparedDevice[], access: AdminAccess) {
  if (!devices.length) return [];
  const names = new Map<string, string>();
  if (access.accountId?.startsWith("env:") && access.displayName)
    names.set(access.accountId, access.displayName);
  if (devices.some((device) => device.actor.startsWith("officer:"))) {
    try {
      const [accounts, officers] = await Promise.all([
        listAdminAccounts(),
        getAdminStore().listOfficers(),
      ]);
      for (const account of accounts) {
        const officer = officers.find((officer) => officer.id === account.officerId);
        if (officer) names.set(`officer:${account.id}`, officer.name);
      }
    } catch {
      // A missing profile must not prevent device reconciliation.
    }
  }
  return devices.map((device) => ({
    ...device,
    officerName: names.get(device.actor) ?? "Unknown officer",
  }));
}
