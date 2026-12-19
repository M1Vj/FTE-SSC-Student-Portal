"use client";
import { useCallback, useEffect, useState } from "react";
import type { PaymentSubmission } from "@/domain/payments";
import {
  Button,
  ButtonLink,
  Card,
  StatusChip,
  useAnnounce,
  usePageTitle,
} from "@/components/admin/ui";
import { formatManila, maskEmail } from "@/components/payments/format";

type Delivery = { status: "sending" | "sent" | "failed"; reason: string; at: string } | null;
type Submission = Pick<
  PaymentSubmission,
  "id" | "paymentStatus" | "receiptEmailConsent" | "identity" | "version"
>;

export function ReceiptEmailCard({ submission }: { submission: Submission }) {
  const announce = useAnnounce();
  const [delivery, setDelivery] = useState<Delivery>(null),
    [loaded, setLoaded] = useState(false),
    [setup, setSetup] = useState<"ready" | "off" | "key_missing">("ready"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const email = maskEmail(submission.identity.email);
  const endpoint = `/api/admin/payments/upgrade?submissionId=${encodeURIComponent(submission.id)}`;
  const load = useCallback(async () => {
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setDelivery(data.delivery);
      setSetup(data.emailSetup ?? "ready");
      setError("");
    } catch {
      setError("Couldn't load the email status. Reload the submission to try again.");
    } finally {
      setLoaded(true);
    }
  }, [endpoint]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount; state updates after the response
    void load();
  }, [load, submission.version, submission.paymentStatus]);
  async function send() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/payments/upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend_receipt", submissionId: submission.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Receipt email failed.");
      setDelivery(data.delivery);
      if (data.delivery?.status === "sent") announce(`Receipt emailed to ${email}.`);
      else if (data.delivery?.status === "failed")
        announce(`Receipt email failed: ${data.delivery.reason}.`);
      else announce("Receipt email is still sending. Reload the submission to check.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Receipt email failed.";
      setError(message);
      announce(`Receipt email failed: ${message}`);
    } finally {
      setBusy(false);
    }
  }
  const verified = submission.paymentStatus === "verified";
  const requested = !!submission.receiptEmailConsent && !!submission.identity.email;
  let chip: { tone: "muted" | "info" | "success" | "danger" | "warning"; label: string };
  let text: string;
  let action: "send" | "resend" | "retry" | null = null;
  const emailOff = requested && setup !== "ready" && delivery?.status !== "sent";
  if (emailOff) {
    chip = { tone: "warning", label: "Email is off" };
    text =
      setup === "key_missing"
        ? "The email password can't be read because the server's encryption key is missing, so no receipt was sent."
        : "Email (SMTP) isn't set up in Settings, so no receipt was sent.";
  } else if (delivery?.status === "sent") {
    chip = { tone: "success", label: "Sent" };
    text = `Sent to ${email} on ${formatManila(delivery.at)}.`;
    action = verified ? "resend" : null;
  } else if (delivery?.status === "failed") {
    chip = { tone: "danger", label: "Failed" };
    text = `Not sent: ${delivery.reason.replace(/[.\s]+$/, "")}. Verification was still saved.`;
    action = verified ? "retry" : null;
  } else if (delivery?.status === "sending") {
    chip = { tone: "info", label: "Sending" };
    text = "Sending… If this stays for more than a minute, reload the submission.";
  } else if (!requested) {
    chip = { tone: "muted", label: "Not requested" };
    text = "This payment is not set up for email delivery.";
  } else if (submission.paymentStatus === "pending") {
    chip = { tone: "info", label: "Sends on verify" };
    text = `A receipt goes to ${email} when you verify.`;
  } else {
    chip = { tone: "muted", label: "Not sent" };
    text = verified ? `No receipt has been sent to ${email} yet.` : "";
    action = verified ? "send" : null;
  }
  return (
    <Card title="Receipt email">
      {!loaded ? (
        <p role="status">Checking email status…</p>
      ) : (
        <>
          <p>
            <StatusChip tone={chip.tone}>{chip.label}</StatusChip> {text}
          </p>
          {emailOff && (
            <ButtonLink size="sm" variant="ghost" href="/admin/settings?tab=email">
              Open email settings
            </ButtonLink>
          )}
          {!verified && delivery && (
            <p className="pay-admin-hint">Receipts are only sent for verified payments.</p>
          )}
          {action && (
            <Button
              size="sm"
              variant={action === "retry" ? "primary" : "secondary"}
              loading={busy}
              onClick={() => void send()}
            >
              {action === "retry"
                ? "Retry sending"
                : action === "resend"
                  ? "Resend receipt"
                  : "Send receipt now"}
            </Button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="pay-error">
          {error}
        </p>
      )}
    </Card>
  );
}

export function OfficerReceiptTitle() {
  usePageTitle({
    title: "Payment receipt",
    parent: { label: "Payments", href: "/admin/payments" },
  });
  return null;
}
