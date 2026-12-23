import type { Metadata } from "next";
import { ReceiptView } from "@/components/payments/receipt-view";
import "../../../../../styles/payment-receipt.css";
export const metadata: Metadata = {
  title: "Payment receipt",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";
export default async function ReceiptPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  return <ReceiptView reference={reference.slice(0, 64)} />;
}
