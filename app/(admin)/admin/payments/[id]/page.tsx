import { notFound } from "next/navigation";
import { requireAdminSection } from "@/server/admin/permissions";
import { getPayable, paymentSummaries, submissionPage } from "@/server/payments/store";
import { parseSubmissionFilters } from "@/domain/payments";
import { PayableDetail } from "@/components/admin/payments/payable-detail";
export default async function PayableAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminSection("payments");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = await getPayable(id);
  if (!p) notFound();
  const search = await searchParams;
  const filters = parseSubmissionFilters(
    new URLSearchParams(
      Object.entries(search).flatMap(([key, value]) =>
        typeof value === "string" ? [[key, value]] : [],
      ),
    ),
  );
  const [page, summaries] = await Promise.all([submissionPage(id, filters), paymentSummaries(id)]);
  return (
    <PayableDetail
      payable={p}
      submissions={page.submissions}
      totalRows={page.total}
      filters={filters}
      summary={summaries[0]}
    />
  );
}
