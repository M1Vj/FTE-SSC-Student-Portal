import { Suspense } from "react";
import { FinancesClient, FinancesLoadError } from "@/components/admin/finances/finances-client";
import { LegacyDocumentList } from "@/components/admin/shared/legacy-document-list";
import { LoadingRegion } from "@/components/admin/ui/states";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { dataHealthNotice, type ExpenseProject } from "@/components/admin/finances/finances-lib";
import { readProjectReceipts } from "@/domain/project-receipts";
import { EXPENSE_CATEGORIES } from "@/server/admin/store";
import type { PublicFundsEditor } from "@/domain/public-funds";
import "../../../../styles/admin-page-finances.css";

export default async function AdminFinancesPage() {
  const access = await requireAdminSection("finances");
  const reader = adminReader.for(access);
  let expenses;
  let summary;
  let currentTerm;
  try {
    currentTerm = await reader.getFinancesTerm();
    [expenses, summary] = await Promise.all([
      reader.listExpenses(true, currentTerm.id),
      reader.getFundsSummary(currentTerm.id),
    ]);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "forbidden"
    )
      throw error;
    return <FinancesLoadError />;
  }
  let publicFunds: PublicFundsEditor | null = null;
  try {
    publicFunds = await reader.getPublicFunds(currentTerm.id);
  } catch {
    publicFunds = null;
  }
  let projects: readonly ExpenseProject[] = [];
  // Adversary F4: never silently degrade. When the project list or admin
  // settings fail, the PROJECT filter group / Correct menu would vanish with
  // no notice — pass a non-blocking notice to the client instead. Funds and
  // expense load failures still propagate to the shared admin error boundary
  // (app/(admin)/admin/error.tsx) with Retry.
  let degraded: string | null = null;
  let projectsOk = true;
  let projectsForbidden = false;
  try {
    projects = (await reader.listProjects()).map((project) => ({
      slug: project.slug,
      title: project.name,
      details: { linkedReceipts: readProjectReceipts(project.details) },
    }));
  } catch (error) {
    projects = [];
    projectsOk = false;
    // Security S9: a section denial hides the filter by role; any other
    // failure is reported as a load failure with retry.
    projectsForbidden =
      typeof error === "object" && error !== null && "code" in error && error.code === "forbidden";
  }
  let allowCorrections = false;
  let settingsOk = true;
  try {
    allowCorrections = (await adminReader.getAdminSettings()).allowCorrections === true;
  } catch {
    allowCorrections = false;
    settingsOk = false;
  }
  degraded = dataHealthNotice({ projectsOk, settingsOk, projectsForbidden });
  const legacyDocuments = await reader
    .listLegacyDocumentCatalog("finances", currentTerm.id)
    .catch(() => null);

  return (
    <Suspense fallback={<LoadingRegion label="Loading finances" />}>
      <FinancesClient
        expenses={expenses}
        summary={summary}
        publicFunds={publicFunds}
        termId={currentTerm.id}
        termLabel={`${currentTerm.label || currentTerm.semester} · AY ${currentTerm.academicYear}`}
        categories={EXPENSE_CATEGORIES}
        projects={projects}
        allowCorrections={allowCorrections}
        dataDegraded={degraded}
        legacyDocuments={
          <LegacyDocumentList
            key={`legacy-finance-documents-${currentTerm.id}`}
            section="finances"
            catalog={legacyDocuments}
          />
        }
      />
    </Suspense>
  );
}
