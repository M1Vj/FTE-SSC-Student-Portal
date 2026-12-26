"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { money, parsePaymentReference } from "@/domain/payments";
import type { paymentReceipt } from "@/domain/payments-up1";
import { formatManila } from "./format";
import { installmentGuidance, installmentLabel } from "./installment";
import { isPublicConfirmation, PAYMENT_CONNECTION_ERROR } from "./form-helpers";
import { classifyLookupHttpFailure } from "./lookup-error";
import { PaymentErrorNotice } from "./payment-error";

export type Receipt = ReturnType<typeof paymentReceipt>;
type Validity = "valid" | "pending" | "check" | "invalid";
type ReceiptError = {
  message: string;
  blamesStudentId: boolean;
  focusAlert: boolean;
  attempt: number;
};

const NOT_FOUND =
  "We couldn't find a receipt for that code and student ID. Check both and try again.";
const RECEIPT_UNAVAILABLE = "The receipt is unavailable right now. Try again in a moment.";

const maskedIdentity = /^.?\*{3}$/u;

function isReceiptFor(value: unknown, code: string | null): value is Receipt {
  if (!isPublicConfirmation(value) || value.reference !== code) return false;
  const verified =
    value.paymentStatus === "Verified" &&
    typeof value.verifiedAt === "string" &&
    Number.isFinite(Date.parse(value.verifiedAt));
  if (!(
    value.validity === (verified ? "VALID" : "NOT VALID") &&
    typeof value.checkedAt === "string" &&
    Number.isFinite(Date.parse(value.checkedAt)) &&
    typeof value.method === "string" &&
    typeof value.studentId === "string" &&
    maskedIdentity.test(value.studentId) &&
    typeof value.name === "string" &&
    maskedIdentity.test(value.name) &&
    typeof value.councilContact === "string" &&
    Array.isArray(value.lines) &&
    value.lines.length > 0 &&
    value.lines.every(
      (line) =>
        typeof line?.label === "string" &&
        Number.isSafeInteger(line.quantity) &&
        line.quantity > 0 &&
        Number.isSafeInteger(line.unitCents) &&
        line.unitCents >= 0 &&
        Number.isSafeInteger(line.totalCents) &&
        line.totalCents === line.quantity * line.unitCents,
    )
  ))
    return false;

  // Check the full order before either view offers a printable copy.
  const gross = value.lines.reduce((sum, line) => sum + line.totalCents, 0);
  const half = value.paymentPlan === "half";
  return (
    Number.isSafeInteger(gross) &&
    value.totalCents === (half ? Math.ceil(gross / 2) : gross) &&
    (!half || value.fullTotalCents == null || value.fullTotalCents === gross)
  );
}

function validityOf(receipt: Receipt): Validity {
  if (receipt.validity === "VALID") return "valid";
  if (receipt.paymentStatus === "Pending verification") return "pending";
  if (receipt.paymentStatus === "Verified") return "check";
  return "invalid";
}

const BAND: Record<Validity, { word: string; line: (r: Receipt) => string }> = {
  valid: { word: "VALID", line: () => "The council verified this payment." },
  pending: {
    word: "NOT YET VALID",
    line: () => "Waiting for an officer to verify this payment. This is not a receipt yet.",
  },
  check: {
    word: "CHECK WITH THE COUNCIL",
    line: (r) => `We can't confirm when this was verified. ${r.councilContact}`,
  },
  invalid: {
    word: "NOT VALID",
    line: (r) =>
      ({
        Rejected: "The council rejected this payment record.",
        Cancelled: "The council cancelled this payment record.",
        Refunded: "The council recorded a refund for this payment.",
      })[r.paymentStatus] ?? "This payment record is not valid.",
  },
};

export function ReceiptSheet({
  receipt,
  officer = false,
}: {
  receipt: Receipt;
  officer?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  useEffect(() => {
    heading.current?.focus();
  }, [receipt]);
  const validity = validityOf(receipt);
  const band = BAND[validity];
  const valid = validity === "valid";
  const installment = installmentGuidance(receipt);
  const goods = receipt.fulfilmentStatus !== null;
  return (
    <article className="pay-receipt" data-validity={validity} aria-labelledby="pay-receipt-title">
      <div className="pay-receipt__validity">
        <p className="pay-receipt__word">{band.word}</p>
        <p>{band.line(receipt)}</p>
      </div>
      <header className="pay-receipt__head">
        <p className="pay-receipt__org">FTE-SSC</p>
        <h2 id="pay-receipt-title" ref={heading} tabIndex={-1}>
          Council payment receipt
        </h2>
        <p className="pay-receipt__ref">
          Council reference: <span>{receipt.reference}</span>
        </p>
      </header>
      <dl className="pay-receipt__facts">
        <dt>Payer</dt>
        <dd>{receipt.name}</dd>
        <dt>Student ID</dt>
        <dd>{receipt.studentId}</dd>
        <dt>Collection</dt>
        <dd>{receipt.payableTitle}</dd>
        <dt>Payment method</dt>
        <dd>{receipt.method}</dd>
        <dt>Payment status</dt>
        <dd>{receipt.paymentStatus}</dd>
        {receipt.paymentPlan === "half" && (
          <>
            <dt>Payment option</dt>
            <dd>{installmentLabel(receipt)}</dd>
          </>
        )}
        <dt>Verified on</dt>
        <dd>{valid ? formatManila(receipt.verifiedAt) : "Not verified"}</dd>
        <dt>Status checked on</dt>
        <dd>{formatManila(receipt.checkedAt)}</dd>
        {goods && (
          <>
            <dt>Goods status</dt>
            <dd>{receipt.fulfilmentStatus}</dd>
          </>
        )}
      </dl>
      <table className="pay-receipt__items">
        <caption>Items</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Qty</th>
            <th scope="col" className="pay-receipt__unit">
              Unit price
            </th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receipt.lines.map((line, i) => (
            <tr key={i}>
              <td>{line.label}</td>
              <td>{line.quantity}</td>
              <td className="pay-receipt__unit">{money(line.unitCents)}</td>
              <td>{money(line.totalCents)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2}>
              {receipt.paymentPlan === "half"
                ? valid
                  ? "Verified half payment"
                  : "Half payment (not verified)"
                : valid
                  ? "Verified order value"
                  : "Order value (not verified)"}
            </th>
            <td className="pay-receipt__unit" aria-hidden="true" />
            <td>
              {money(receipt.totalCents)}
              {!valid && (
                <span className="pay-receipt__flag">
                  <span className="pay-receipt__flag-dot"> · </span>
                  {band.word}
                </span>
              )}
            </td>
          </tr>
        </tfoot>
      </table>
      {installment && <p className="pay-receipt__note">{installment}</p>}
      <p className="pay-receipt__note">
        This record is not a bank statement. If you paid more or need a correction, contact the
        council: {receipt.councilContact}
      </p>
      <p className="pay-receipt__note">
        To check this receipt, go to {origin}/pay/status and enter the PAY code with the
        payer&apos;s student ID. The online status always wins over a printed or saved copy.
      </p>
      <div className="pay-receipt__actions">
        {valid ? (
          <button
            type="button"
            className={officer ? "adm-btn adm-btn--primary" : "pay-button"}
            onClick={() => window.print()}
          >
            Print or save as PDF
          </button>
        ) : (
          <p>Printing is turned off because this payment is not valid.</p>
        )}
        {!officer && (
          <Link href="/pay/status" className="pay-receipt__link">
            Check another payment
          </Link>
        )}
      </div>
    </article>
  );
}

export function ReceiptView({ reference }: { reference: string }) {
  const [receipt, setReceipt] = useState<Receipt | null>(null),
    [error, setError] = useState<ReceiptError | null>(null),
    [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const errorAttempt = useRef(0);
  const code = parsePaymentReference(reference);
  if (!code)
    return (
      <section className="pay-intro event-index-heading">
        <p className="pay-eyebrow">Receipt</p>
        <h1>Payment receipt</h1>
        <PaymentErrorNotice>{NOT_FOUND}</PaymentErrorNotice>
        <p>
          <Link className="pay-task-link" href="/pay/status">
            Check payment status
          </Link>
        </p>
      </section>
    );
  async function lookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    if (!String(data.get("studentId") ?? "").trim()) {
      setError({
        message: "Enter your student ID.",
        blamesStudentId: true,
        focusAlert: false,
        attempt: ++errorAttempt.current,
      });
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/pay/receipt", {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reference: code,
          studentId: data.get("studentId"),
          website: data.get("website"),
        }),
      });
      if (!response.ok) {
        const failure = classifyLookupHttpFailure(response.status, {
          unavailable: RECEIPT_UNAVAILABLE,
          notFound: NOT_FOUND,
        });
        const blamesStudentId = failure.kind === "not_found";
        setError({
          message: failure.message,
          blamesStudentId,
          focusAlert: !blamesStudentId,
          attempt: ++errorAttempt.current,
        });
        if (blamesStudentId) requestAnimationFrame(() => input.current?.focus());
        return;
      }
      const result = await response.json().catch(() => ({}));
      if (!isReceiptFor(result?.receipt, code)) {
        const failure = classifyLookupHttpFailure(
          response.status,
          { unavailable: RECEIPT_UNAVAILABLE, notFound: NOT_FOUND },
          { okMissingPayload: true },
        );
        setError({
          message: failure.message,
          blamesStudentId: false,
          focusAlert: true,
          attempt: ++errorAttempt.current,
        });
        return;
      }
      setReceipt(result.receipt);
    } catch {
      setError({
        message: PAYMENT_CONNECTION_ERROR,
        blamesStudentId: false,
        focusAlert: true,
        attempt: ++errorAttempt.current,
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="pay-intro event-index-heading pay-receipt-gate">
        <p className="pay-eyebrow">Receipt</p>
        <h1>Payment receipt</h1>
        {!receipt && <p>Enter the student ID used for this payment to see its receipt.</p>}
      </section>
      {receipt ? null : (
        <form
          className="pay-form pay-panel pay-receipt-gate"
          method="post"
          noValidate
          onSubmit={lookup}
          aria-busy={busy || undefined}
        >
          <p className="pay-reference">
            Council reference code: <strong>{code}</strong>
          </p>
          <label>
            Student ID
            <input
              ref={input}
              readOnly={busy}
              name="studentId"
              required
              maxLength={40}
              autoComplete="off"
              inputMode="text"
              aria-invalid={error?.blamesStudentId ? true : undefined}
              aria-describedby={error?.blamesStudentId ? "pay-receipt-error" : undefined}
              onChange={() => setError(null)}
            />
          </label>
          <label className="pay-honeypot" aria-hidden="true">
            Website
            <input name="website" tabIndex={-1} autoComplete="off" />
          </label>
          {error && (
            <PaymentErrorNotice
              id="pay-receipt-error"
              key={`${error.attempt}:${error.message}`}
              focus={error.focusAlert}
            >
              {error.message}
            </PaymentErrorNotice>
          )}
          <button className="pay-button" disabled={busy}>
            {busy ? "Checking…" : "Show receipt"}
          </button>
        </form>
      )}
      {receipt && (
        <>
          <ReceiptSheet receipt={receipt} />
          {/* The gate held the full student ID; it stays hidden while the masked sheet shows. */}
          <p className="pay-actions pay-receipt-gate">
            <button
              type="button"
              className="pay-button pay-button--secondary"
              onClick={() => {
                setReceipt(null);
                requestAnimationFrame(() => input.current?.focus());
              }}
            >
              Check another student ID
            </button>
          </p>
        </>
      )}
    </>
  );
}

export async function readOfficerReceipt(
  submissionId: string,
  expectedReference: string,
  request: AbortController,
): Promise<Receipt> {
  const code = parsePaymentReference(expectedReference);
  const { signal } = request;
  if (!code || signal.aborted) throw new Error(RECEIPT_UNAVAILABLE);

  let removeAbortListener: (() => void) | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    const stop = () => reject(new Error(RECEIPT_UNAVAILABLE));
    signal.addEventListener("abort", stop, { once: true });
    removeAbortListener = () => signal.removeEventListener("abort", stop);
  });
  const timeout = setTimeout(() => request.abort(), 10000);
  try {
    return await Promise.race([
      cancelled,
      (async () => {
        const response = await fetch(
          `/api/admin/payments/upgrade?submissionId=${encodeURIComponent(submissionId)}`,
          { cache: "no-store", signal },
        );
        if (!response.ok) throw new Error(RECEIPT_UNAVAILABLE);
        const body: { receipt?: unknown } | null = await response.json();
        const receipt = body?.receipt;
        if (!isReceiptFor(receipt, code)) throw new Error(RECEIPT_UNAVAILABLE);
        return receipt;
      })(),
    ]);
  } finally {
    clearTimeout(timeout);
    removeAbortListener?.();
  }
}

type OfficerReceiptProps = { submissionId: string; expectedReference: string };

export function OfficerReceipt(props: OfficerReceiptProps) {
  return (
    <OfficerReceiptRead
      key={JSON.stringify([props.submissionId, props.expectedReference])}
      {...props}
    />
  );
}

function OfficerReceiptRead({ submissionId, expectedReference }: OfficerReceiptProps) {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    let current = true;
    void readOfficerReceipt(submissionId, expectedReference, request).then(
      (receipt) => {
        if (current) setReceipt(receipt);
      },
      () => {
        if (current) setUnavailable(true);
      },
    );
    return () => {
      current = false;
      request.abort();
    };
  }, [submissionId, expectedReference, attempt]);

  function retry() {
    setReceipt(null);
    setUnavailable(false);
    setAttempt((value) => value + 1);
  }
  return (
    <>
      <p className="pay-receipt-officer">
        Officer view. The printed copy shows the same masked details the payer sees.
      </p>
      {unavailable && (
        <div>
          <p role="alert" className="pay-error">
            We couldn&apos;t confirm this receipt. No copy is available to print.
          </p>
          <button type="button" className="adm-btn adm-btn--primary" onClick={retry}>
            Retry loading receipt
          </button>
        </div>
      )}
      {receipt ? (
        <ReceiptSheet receipt={receipt} officer />
      ) : (
        !unavailable && <p role="status">Loading receipt…</p>
      )}
    </>
  );
}
