import { getAdminStore } from "@/server/admin/get-store";
import "../../../../styles/admin-page-settings.css";
import "../../../../styles/admin-page-terms.css";
import { SettingsClient } from "@/components/admin/settings/settings-client";
import { AccountSetupClient } from "@/components/admin/settings/account-setup-client";
import { EmailSettingsSection } from "@/components/admin/settings/email-section";
import { StudentRosterSection } from "@/components/admin/settings/student-roster-section";
import { CorrectionsE2ETestControl } from "@/components/admin/settings/corrections-e2e-test-control";
import { requireAdminSection, requireSuperAdmin } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { resolveSettingsTab } from "@/components/admin/settings/settings-tab-state";
import { getSettingsRosterAccess } from "@/server/admin/settings-roster-access";

async function refreshAccounts() {
  "use server";
  const access = await requireSuperAdmin();
  return adminReader.for(access).listAdminAccounts();
}

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await requireAdminSection("settings");
  const query = await searchParams;
  const roster =
    !access.isSuperAdmin || query.tab === "roster" ? await getSettingsRosterAccess(access) : null;
  const capabilities = {
    canManageTerms: access.isSuperAdmin,
    canManageAccounts: access.isSuperAdmin,
    canManageRoster: roster?.canManageRoster ?? access.isSuperAdmin,
    canManageEmail: access.isSuperAdmin,
  };
  const requestedTab = typeof query.tab === "string" ? query.tab : undefined;
  const initialTab = resolveSettingsTab(requestedTab, capabilities);
  const restrictedTab =
    requestedTab === "terms" || requestedTab === "accounts" || requestedTab === "email";
  const accessMessage =
    !access.isSuperAdmin && restrictedTab
      ? "Only a council admin can manage Terms, Officer accounts, and Email."
      : requestedTab === "roster" && !capabilities.canManageRoster
        ? "Managing the student roster requires roster access for this term."
        : undefined;
  // The scoped reader, not the unscoped one: filterAuditByAccess classifies
  // site_settings audit rows as super-only, so a plain settings editor must not
  // receive another officer's actor email through this list.
  const reader = adminReader.for(access);
  const [initial, auditResult, terms, adminSettings, accounts] = await Promise.all([
    reader.getSiteSettings(),
    reader
      .listAudit(200)
      .then((entries) =>
        entries.filter((entry) => entry.entityType === "site_settings").slice(0, 10),
      )
      .catch(() => null),
    access.isSuperAdmin ? reader.listTerms().catch(() => null) : Promise.resolve([]),
    access.isSuperAdmin ? reader.getAdminSettings() : Promise.resolve({ allowCorrections: false }),
    initialTab === "accounts" ? reader.listAdminAccounts().catch(() => null) : null,
  ]);

  const optionListUsage =
    initial.optionListsAvailable === false
      ? null
      : await getAdminStore()
          .getOptionListUsage()
          .catch(() => null);

  return (
    <>
      <SettingsClient
        initialTab={initialTab}
        accessMessage={accessMessage}
        initial={initial}
        optionListUsage={optionListUsage}
        recentChanges={auditResult ?? []}
        auditUnavailable={auditResult === null}
        terms={terms ?? []}
        termsUnavailable={terms === null}
        capabilities={capabilities}
        accountsPanel={
          initialTab === "accounts" ? (
            <AccountSetupClient initialAccounts={accounts} refreshAccounts={refreshAccounts} />
          ) : null
        }
        rosterPanel={
          initialTab === "roster" && roster ? (
            <StudentRosterSection {...roster.props} embedded />
          ) : null
        }
        emailPanel={initialTab === "email" ? <EmailSettingsSection /> : null}
        allowCorrections={adminSettings.allowCorrections}
      />
      <CorrectionsE2ETestControl isSuperAdmin={access.isSuperAdmin} />
    </>
  );
}
