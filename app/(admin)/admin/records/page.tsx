import { Suspense } from "react";
import Link from "next/link";
import { RecordsExplorer } from "@/components/admin/records/records-explorer";
import { LegacyDocumentList } from "@/components/admin/shared/legacy-document-list";
import { RecordsLoadError, RecordsLoading } from "@/components/admin/records/records-load-error";
import { manilaToday } from "@/components/admin/records/records-helpers";
import type { AdminRecord } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import "../../../../styles/admin-page-records.css";

async function RecordsLoader() {
  const access = await requireAdminSection("records");
  const reader = adminReader.for(access);

  let records: readonly AdminRecord[] = [];
  let currentTerm;
  try {
    currentTerm = await reader.getCurrentTerm();
    records = await reader.listRecords(currentTerm.id);
  } catch {
    return <RecordsLoadError />;
  }

  let allowCorrections: boolean | null;
  try {
    // Only after the scoped records read succeeds. A missing flag must
    // remain distinguishable from a deliberate decision to disable corrections.
    const settings = await getAdminStore().getAdminSettings({ requireCorrectionsFlag: true });
    allowCorrections =
      typeof settings.allowCorrections === "boolean" ? settings.allowCorrections : null;
  } catch {
    allowCorrections = null;
  }
  const [reports, financeDocuments] = await Promise.all([
    reader.listLegacyDocumentCatalog("records", currentTerm.id).catch(() => null),
    access.sections.includes("finances")
      ? reader.listLegacyDocumentCatalog("finances", currentTerm.id).catch(() => null)
      : null,
  ]);

  return (
    <RecordsExplorer
      records={structuredClone(records)}
      term={{
        id: currentTerm.id,
        label: `${currentTerm.label || currentTerm.semester} · AY ${currentTerm.academicYear}`,
      }}
      today={manilaToday()}
      allowCorrections={allowCorrections}
      reports={
        <>
          <LegacyDocumentList
            key={`reports-${reports?.termId}`}
            section="records"
            catalog={reports}
          />
          {!!financeDocuments?.entries.length && (
            <Link
              className="rec-finance-documents-link adm-t-body"
              href="/admin/finances#legacy-finance-documents"
            >
              Manage legacy finance documents
            </Link>
          )}
        </>
      }
    />
  );
}

export default function AdminRecordsPage() {
  return (
    <Suspense fallback={<RecordsLoading />}>
      <RecordsLoader />
    </Suspense>
  );
}
