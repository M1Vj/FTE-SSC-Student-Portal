import "server-only";
import { after } from "next/server";
import type { PaymentSubmission } from "@/domain/payments";
import { deliverReceipt } from "./email";

export function scheduleVerifiedReceipt(s: PaymentSubmission) {
  if (s.paymentStatus !== "verified" || !s.receiptEmailConsent || !s.identity.email) return;
  // Next keeps the task alive after sending the verification response.
  // SMTP and delivery-store failures cannot turn a saved verification into an error.
  try {
    after(async () => {
      try {
        await deliverReceipt(s.id);
      } catch {
        /* Admin may retry via the delivery endpoint. */
      }
    });
  } catch {
    /* Scheduling unavailable: the officer can explicitly resend. */
  }
}
