import { notFound } from "next/navigation";
import { requireAdminSection } from "@/server/admin/permissions";
import { getPayable, paymentSummaries, submissionPage } from "@/server/payments/store";
import { parseSubmissionFilters } from "@/domain/payments";
import { PayableEditor } from "@/components/admin/payments/payable-editor";
import { optionalPayableClearanceTerms } from "@/server/payments/clearance-terms";
export default async function EditPayablePage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminSection("payments");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = await getPayable(id);
  if (!p) notFound();
  const [clearanceTerms, deleteImpact] = await Promise.all([
    optionalPayableClearanceTerms(),
    access.isSuperAdmin
      ? Promise.all([
          submissionPage(id, parseSubmissionFilters(new URLSearchParams())),
          paymentSummaries(id),
        ])
          .then(([page, summaries]) => ({
            submissions: page.total,
            verifiedCents: summaries[0]?.verifiedCents ?? 0,
          }))
          .catch(() => null)
      : null,
  ]);
  return <PayableEditor payable={p} clearanceTerms={clearanceTerms} deleteImpact={deleteImpact} />;
}
