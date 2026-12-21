import { StatusLookup } from "@/components/payments/status-lookup";

export const revalidate = 300;

export default function PaymentStatusPage() {
  return (
    <>
      <div className="pay-intro event-index-heading">
        <p className="pay-eyebrow">Follow up</p>
        <h1>Check payment status</h1>
        <p>Enter your reference code and student ID. Personal details stay masked.</p>
      </div>
      <StatusLookup />
    </>
  );
}
