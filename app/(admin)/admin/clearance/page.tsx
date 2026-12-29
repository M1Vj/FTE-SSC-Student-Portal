import { ClearanceHostedAccountNotice } from "@/components/admin/clearance/hosted-account-notice";
import { getAdminAccess } from "@/server/admin/permissions";
import { notFound, redirect } from "next/navigation";
import {
  clearanceReleaseAvailable,
  clearanceSetupAvailable,
  hasClearanceOfficerAccess,
  hasClearanceSetupAccess,
} from "@/server/clearance/installed-runtime";
import { ClearanceSetup } from "@/components/admin/clearance/clearance-setup";
import { InstalledClearanceDesk } from "@/components/admin/clearance/installed-desk";
import "../../../../styles/admin-clearance.css";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata = { title: "Clearance" };
export default async function ClearancePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const access = await getAdminAccess();
  if (access.accountId?.startsWith("env:")) return <ClearanceHostedAccountNotice />;
  if (!access.isSuperAdmin && !access.sections.includes("clearance")) notFound();
  const setupAvailable = clearanceSetupAvailable();
  const deskAvailable = clearanceReleaseAvailable();
  const canSign = deskAvailable && (await hasClearanceOfficerAccess().catch(() => false));
  const view = (await searchParams)?.view;
  if (canSign && (view === "desk" || (!access.isSuperAdmin && view !== "setup"))) {
    const canOpenSetup = setupAvailable && (await hasClearanceSetupAccess().catch(() => false));
    return <InstalledClearanceDesk setupAvailable={canOpenSetup} />;
  }
  if (!access.isSuperAdmin && setupAvailable) redirect("/admin/clearance/setup");
  return (
    <ClearanceSetup
      setupAvailable={setupAvailable}
      deskAvailable={deskAvailable}
      canSign={canSign}
      canManageAccounts={access.isSuperAdmin}
    />
  );
}
