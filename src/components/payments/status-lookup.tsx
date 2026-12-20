"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { money, parsePaymentReference } from "@/domain/payments";
import { PaymentSteps, verifyPromise, type PublicPaymentResult } from "./payment-form";
import { isPublicConfirmation, lastReference, PAYMENT_CONNECTION_ERROR } from "./form-helpers";
import { classifyLookupHttpFailure } from "./lookup-error";
import { PaymentErrorNotice } from "./payment-error";

const LOOKUP_NOT_FOUND =
  "We couldn't find that payment. Check the PAY code and student ID and try again.";
const STATUS_UNAVAILABLE = "Payment status is unavailable right now. Try again in a moment.";

type LookupError = {
  message: string;
  attempt: number;
  missing?: { reference: boolean; studentId: boolean };
};

export function StatusLookup() {
  const [result, setResult] = useState<PublicPaymentResult | null>(null),
    [error, setError] = useState<LookupError | null>(null),
    [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const referenceInput = useRef<HTMLInputElement>(null);
  const studentInput = useRef<HTMLInputElement>(null);
  const errorAttempt = useRef(0);
  const referenceInvalid = error?.missing?.reference || undefined;
  const studentInvalid = error?.missing?.studentId || undefined;
  useEffect(() => {
    if (result) heading.current?.focus();
  }, [result]);
  useEffect(() => {
    // Prefill only the PAY code saved by this tab's confirmation; never the student ID.
    const saved = lastReference();
    if (saved && referenceInput.current && !referenceInput.current.value)
      referenceInput.current.value = saved;
  }, []);
  async function lookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setResult(null);
    const data = new FormData(e.currentTarget);
    const missing = {
      reference: !String(data.get("reference") ?? "").trim(),
      studentId: !String(data.get("studentId") ?? "").trim(),
    };
    if (missing.reference || missing.studentId) {
      const message =
        missing.reference && missing.studentId
          ? "Enter your council PAY code and student ID."
          : missing.reference
            ? "Enter your council PAY code."
            : "Enter your student ID.";
      setError({ message, missing, attempt: ++errorAttempt.current });
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/pay/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reference: data.get("reference"),
          studentId: data.get("studentId"),
          website: data.get("website"),
        }),
      });
      if (!response.ok) {
        const failure = classifyLookupHttpFailure(response.status, {
          unavailable: STATUS_UNAVAILABLE,
          notFound: LOOKUP_NOT_FOUND,
        });
        setError({ message: failure.message, attempt: ++errorAttempt.current });
        return;
      }
      const payload = await response.json().catch(() => null);
      if (!isPublicConfirmation(payload?.submission)) {
        const failure = classifyLookupHttpFailure(
          response.status,
          { unavailable: STATUS_UNAVAILABLE, notFound: LOOKUP_NOT_FOUND },
          { okMissingPayload: true },
        );
        setError({ message: failure.message, attempt: ++errorAttempt.current });
        return;
      }
      if (studentInput.current) studentInput.current.value = "";
      setResult(payload.submission as PublicPaymentResult);
    } catch {
      setError({ message: PAYMENT_CONNECTION_ERROR, attempt: ++errorAttempt.current });
    } finally {
      setBusy(false);
    }
  }
  const receiptCode =
    result?.paymentStatus === "Verified" ? parsePaymentReference(result.reference) : null;
  return (
    <>
      <form
        className="pay-form pay-panel"
        method="post"
        onSubmit={lookup}
        noValidate
        aria-busy={busy || undefined}
        onChange={() => setError(null)}
      >
        <label>
          Council reference code
          <input
            ref={referenceInput}
            name="reference"
            aria-label="Council reference code"
            required
            maxLength={64}
            autoComplete="off"
            placeholder="PAY-XXXX-XXXX"
            aria-invalid={referenceInvalid}
            aria-describedby={
              referenceInvalid ? "pay-lookup-help pay-lookup-error" : "pay-lookup-help"
            }
          />
          <small id="pay-lookup-help">
            Use the council PAY code from your submission, rather than your wallet or bank
            transaction reference.
          </small>
        </label>
        <label>
          Student ID
          <input
            ref={studentInput}
            name="studentId"
            required
            maxLength={40}
            autoComplete="off"
            aria-invalid={studentInvalid}
            aria-describedby={studentInvalid ? "pay-lookup-error" : undefined}
          />
        </label>
        <label className="pay-honeypot" aria-hidden="true">
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
        {error && (
          <PaymentErrorNotice id="pay-lookup-error" key={`${error.attempt}:${error.message}`}>
            {error.message}
          </PaymentErrorNotice>
        )}
        <button className="pay-button" disabled={busy}>
          {busy ? "Looking up…" : "Check status"}
        </button>
      </form>
      {result && (
        <section className="pay-panel" aria-label="Payment status">
          <h2 ref={heading} tabIndex={-1}>
            {(
              {
                "Pending verification": "Waiting for an officer to check",
                Verified: "Payment verified",
                Rejected: "Submission rejected",
                Cancelled: "Submission cancelled",
                Refunded: "Refund recorded",
              } as Record<string, string>
            )[result.paymentStatus] ?? result.paymentStatus}
          </h2>
          <p>
            {result.payableTitle} · {money(result.totalCents)}
            {result.paymentPlan === "half"
              ? result.fullTotalCents
                ? ` · Half payment (50% of ${money(result.fullTotalCents)})`
                : " · Half payment (50%)"
              : ""}
          </p>
          {result.createdAt && (
            <p>
              Submitted on{" "}
              {new Date(result.createdAt).toLocaleString("en-PH", {
                timeZone: "Asia/Manila",
                dateStyle: "medium",
                timeStyle: "short",
              })}{" "}
              PHT
            </p>
          )}
          <PaymentSteps
            status={result.paymentStatus}
            goods={!!result.fulfilmentStatus}
            fulfilment={result.fulfilmentStatus}
          />
          <p>
            {result.name} · {result.studentId}
          </p>
          <p className="pay-reference">{result.reference}</p>
          <p>
            {
              (
                {
                  "Pending verification": `An officer still needs to check your payment. You don't need to pay again while you wait.${verifyPromise(result.verifyWithinDays) ? ` ${verifyPromise(result.verifyWithinDays)}` : ""}`,
                  Verified:
                    "An officer has confirmed this payment. That does not confirm clearance.",
                  Rejected:
                    "Contact the council for correction instructions. Give your council PAY code and keep your transaction proof. Check with an officer before sending another payment or submission.",
                  Cancelled:
                    "The council has cancelled this record. This status does not confirm a refund. Contact the council if you already paid.",
                  Refunded:
                    "An officer has recorded a refund. This page does not send money. Check your receiving account or confirm the cash return with the council.",
                } as Record<string, string>
              )[result.paymentStatus]
            }
          </p>
          {result.paymentStatus === "Verified" && (
            <p>
              <Link className="pay-task-link" href="/contact" prefetch={false}>
                Contact the council about clearance
              </Link>
            </p>
          )}
          {result.paymentStatus === "Verified" && result.fulfilmentStatus && (
            <>
              <p>{result.fulfilmentStatus}</p>
              <p>
                {
                  (
                    {
                      "Not yet released":
                        "Your payment is verified. Wait until the status changes to Ready to claim before collecting your item.",
                      "Ready to claim":
                        "Contact the council for the collection location and schedule. Bring your council PAY code and student ID.",
                      Claimed:
                        "An officer has marked your item as claimed. Contact the council if this is incorrect.",
                    } as Record<string, string>
                  )[result.fulfilmentStatus]
                }
              </p>
            </>
          )}
          <p>For corrections: {result.councilContact}</p>
          {receiptCode && (
            <Link className="pay-button" href={`/pay/receipt/${receiptCode}`} prefetch={false}>
              View receipt
            </Link>
          )}
        </section>
      )}
    </>
  );
}
