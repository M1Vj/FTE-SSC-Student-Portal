import { requireAdminSection } from "@/server/admin/permissions";
import { listPayables, paymentSummaries } from "@/server/payments/store";
import { PaymentsList } from "@/components/admin/payments/payments-list";
export const dynamic = "force-dynamic";
export default async function AdminPaymentsPage() {
  await requireAdminSection("payments");
  const [payables, totals] = await Promise.all([listPayables(), paymentSummaries()]);
  const summaries = payables.map((p) => {
    const total = totals.find((s) => s.payableId === p.id);
    return {
      ...p,
      submittedCents: total?.submittedCents ?? 0,
      verifiedCents: total?.verifiedCents ?? 0,
      pendingCount: total?.pendingCount ?? 0,
    };
  });
  return <PaymentsList payables={summaries} />;
}
