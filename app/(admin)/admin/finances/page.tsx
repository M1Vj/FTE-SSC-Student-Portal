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
  // Each optional read settles on its own, so one failure never hides the ledger.
  const [fundsRead, projectsRead, settingsRead, documentsRead] = await Promise.allSettled([
    reader.getPublicFunds(currentTerm.id),
    // The permission check throws before returning a promise, so defer the call.
    Promise.resolve().then(() => reader.listProjects()),
    adminReader.getAdminSettings(),
    reader.listLegacyDocumentCatalog("finances", currentTerm.id),
  ]);
  const publicFunds: PublicFundsEditor | null =
    fundsRead.status === "fulfilled" ? fundsRead.value : null;
  const projectsOk = projectsRead.status === "fulfilled";
  const projects: readonly ExpenseProject[] = projectsOk
    ? projectsRead.value.map((project) => ({
        slug: project.slug,
        title: project.name,
        details: { linkedReceipts: readProjectReceipts(project.details) },
      }))
    : [];
  // Security S9: a section denial hides the filter by role; any other
  // failure is reported as a load failure with retry.
  const projectsForbidden =
    projectsRead.status === "rejected" &&
    typeof projectsRead.reason === "object" &&
    projectsRead.reason !== null &&
    projectsRead.reason.code === "forbidden";
  const settingsOk = settingsRead.status === "fulfilled";
  const allowCorrections = settingsOk && settingsRead.value.allowCorrections === true;
  // Adversary F4: never silently degrade. When the project list or admin
  // settings fail, the PROJECT filter group / Correct menu would vanish with
  // no notice — pass a non-blocking notice to the client instead. Funds and
  // expense load failures still propagate to the shared admin error boundary
  // (app/(admin)/admin/error.tsx) with Retry.
  const degraded = dataHealthNotice({ projectsOk, settingsOk, projectsForbidden });
  const legacyDocuments = documentsRead.status === "fulfilled" ? documentsRead.value : null;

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
