import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdminSection } from "@/server/admin/permissions";
import { getSubmission } from "@/server/payments/store";
import { OfficerReceipt } from "@/components/payments/receipt-view";
import { OfficerReceiptTitle, ReceiptEmailCard } from "@/components/admin/payments/receipt-email";
import "../../../../../../styles/payment-receipt.css";
export const metadata: Metadata = {
  title: "Payment receipt",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default async function OfficerReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminSection("payments");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const s = await getSubmission(id);
  if (!s) notFound();
  return (
    <div className="pay-admin-stack pay-receipt-page">
      <OfficerReceiptTitle />
      <OfficerReceipt submissionId={s.id} expectedReference={s.reference} />
      <div className="pay-receipt-gate">
        <ReceiptEmailCard
          submission={{
            id: s.id,
            paymentStatus: s.paymentStatus,
            receiptEmailConsent: s.receiptEmailConsent,
            identity: { email: s.identity.email },
            version: s.version,
          }}
        />
      </div>
    </div>
  );
}
