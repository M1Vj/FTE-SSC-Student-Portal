import { ClearanceHostedAccountNotice } from "@/components/admin/clearance/hosted-account-notice";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/admin/ui/buttons";
import { getAdminAccess } from "@/server/admin/permissions";
import {
  clearanceReleaseAvailable,
  clearanceSetupAvailable,
  hasClearanceOfficerAccess,
} from "@/server/clearance/installed-runtime";
import { readClearanceOperatorSession } from "@/server/clearance/operator-session";
import { hasRosterOperatorAccess } from "@/server/clearance/roster-settings-runtime";
import { ClearanceOperatorSetup } from "@/components/admin/clearance/operator-setup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function ClearanceOperatorPage() {
  const access = await getAdminAccess();
  if (access.accountId?.startsWith("env:")) return <ClearanceHostedAccountNotice />;
  if (!access.isSuperAdmin && !access.sections.includes("clearance")) notFound();
  if (!clearanceSetupAvailable()) notFound();
  let session: Awaited<ReturnType<typeof readClearanceOperatorSession>>;
  try {
    session = await readClearanceOperatorSession();
  } catch {
    notFound();
  }
  if (!session) notFound();
  const officerDeskAccess = await hasClearanceOfficerAccess().catch(() => false);
  const deskAvailable = access.isSuperAdmin || officerDeskAccess;
  const deskHref = !officerDeskAccess
    ? null
    : access.isSuperAdmin
      ? clearanceReleaseAvailable()
        ? "/admin/clearance?view=desk"
        : null
      : "/admin/clearance";
  const canManageRoster =
    access.isSuperAdmin ||
    access.sections.includes("settings") ||
    (await hasRosterOperatorAccess(session));
  return (
    <>
      {access.isSuperAdmin && (
        <nav aria-label="Clearance administration" className="clearance-operator-setup__nav">
          <ButtonLink variant="ghost" href="/admin/settings?tab=accounts">
            Officer accounts
          </ButtonLink>
        </nav>
      )}
      <ClearanceOperatorSetup
        deskAvailable={deskAvailable}
        deskHref={deskHref}
        canManageRoster={canManageRoster}
      />
    </>
  );
}
