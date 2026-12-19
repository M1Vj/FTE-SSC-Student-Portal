import { redirect } from "next/navigation";
import { ListsProvider } from "@/components/admin/settings/lists-context";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { RoutePendingIndicator } from "@/components/public/route-pending-overlay";
import { AdminShell } from "@/components/admin/admin-shell";
import { fixtureRepository } from "@/domain/repository";
import { termLabel, termShortLabel } from "@/domain/terms";
import { getAdminStore, getWriteCapability } from "@/server/admin/get-store";
import { readAdminAdmissionId } from "@/server/admin/admission";
import { isExplicitSandbox } from "@/server/admin/data-mode";
import { getAdminAccess } from "@/server/admin/permissions";
import { listTrash } from "@/server/admin/actions/trash";
import "../../../styles/reference-admin.css";
import "../../../styles/admin-contrast-overrides.css";
import "../../../styles/admin-foundation.css";
import "../../../styles/admin-ui.css";
import "../../../styles/admin-kit.css";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const access = await getAdminAccess();
  const admissionId = readAdminAdmissionId(access);
  if (!admissionId && !isExplicitSandbox()) {
    redirect("/access");
  }
  const clearanceSetupVisible =
    !access.accountId?.startsWith("env:") &&
    (access.isSuperAdmin || access.sections.includes("clearance"));
  const org = await fixtureRepository.getOrg();
  const writeCapability = getWriteCapability();
  let period: string = org.period;
  let shortLabel: string | undefined;
  // The shell writes "<Section> · <board>" into the document title, so the tab
  // and the screen-reader page list name the page. The settings store owns the
  // board name; a store that cannot answer simply leaves the server template.
  let boardTitle: string | undefined;
  let optionSettings = DEFAULT_SITE_SETTINGS;
  try {
    const current = await getAdminStore().getCurrentTerm();
    period = termLabel(current);
    shortLabel = termShortLabel(current);
  } catch {
    shortLabel = undefined;
  }
  try {
    optionSettings = await getAdminStore().getSiteSettings();
    boardTitle = optionSettings.boardTitle;
  } catch {
    boardTitle = undefined;
  }
  let trashCount: number | undefined;
  if (access.isSuperAdmin) {
    try {
      trashCount = (await listTrash({ limit: 100 })).length;
    } catch {
      trashCount = undefined;
    }
  }
  return (
    <AdminShell
      period={period}
      preview={writeCapability.mode !== "live"}
      identity={{
        accountId: access.accountId,
        isSuperAdmin: access.isSuperAdmin,
        displayName: access.displayName,
        email: access.email,
      }}
      admissionId={admissionId}
      allowedSections={access.sections}
      clearanceSetupVisible={clearanceSetupVisible}
      trashCount={trashCount}
      termLabel={shortLabel}
      boardTitle={boardTitle}
      termHref={access.isSuperAdmin ? "/admin/settings?tab=terms" : undefined}
      testMode={writeCapability.mode === "sandbox"}
    >
      <ListsProvider settings={optionSettings}>{children}</ListsProvider>
      <Suspense fallback={null}>
        <RoutePendingIndicator />
      </Suspense>
    </AdminShell>
  );
}
