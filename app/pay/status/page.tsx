import { StatusLookup } from "@/components/payments/status-lookup";

export const revalidate = 300;

export default function PaymentStatusPage() {
  return (
    <>
      <div className="pay-intro event-index-heading">
        <h1>Check payment status</h1>
        <p>Enter the reference code you got when you submitted, and your student ID.</p>
      </div>
      <StatusLookup />
    </>
  );
}
