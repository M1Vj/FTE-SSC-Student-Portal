"use client";

import { ButtonLink, usePageTitle } from "@/components/admin/ui";

export default function ReceiptNotFound() {
  usePageTitle({
    title: "Receipt not found",
    parent: { label: "Payments", href: "/admin/payments" },
  });
  return (
    <section
      className="admin-error-state pay-receipt-recovery"
      aria-labelledby="receipt-not-found-title"
    >
      <h2 id="receipt-not-found-title">Receipt not found</h2>
      <p>Check the address or return to Payments to find the submission.</p>
      <div className="admin-error-actions">
        <ButtonLink href="/admin/payments" variant="primary">
          Back to Payments
        </ButtonLink>
        <ButtonLink href="/admin" variant="secondary">
          Go to dashboard
        </ButtonLink>
      </div>
    </section>
  );
}
