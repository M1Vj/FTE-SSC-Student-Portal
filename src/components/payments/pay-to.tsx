"use client";

import { useEffect, useRef, useState } from "react";
import { money, type PaymentMethod } from "@/domain/payments";
import { copyText } from "./form-helpers";

const methodDetails = {
  gcash: { name: "GCash", number: "GCash number", reference: "GCash reference no." },
  maya: { name: "Maya", number: "Maya number", reference: "Maya reference no." },
  bank: {
    name: "your bank app",
    number: "Account number",
    reference: "Bank transaction / reference no.",
  },
};

export function paymentReferenceLabel(kind: PaymentMethod["kind"] | undefined) {
  return kind && kind !== "cash" ? methodDetails[kind].reference : "Transaction reference no.";
}

function CopyValue({ text, label }: { text: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return (
    <>
      <button
        type="button"
        className="pay-button pay-button--secondary pay-copy"
        aria-label={label}
        onClick={async () => {
          const copied = await copyText(text);
          if (!mounted.current) return;
          if (timer.current) clearTimeout(timer.current);
          setFeedback(copied ? "Copied ✓" : "Couldn’t copy. Press and hold the value to copy it.");
          timer.current = setTimeout(() => setFeedback(""), 2_000);
        }}
      >
        Copy
      </button>
      {feedback && (
        <span className="pay-copy-feedback" role="status">
          {feedback}
        </span>
      )}
    </>
  );
}

function PaymentQr({ method, app }: { method: PaymentMethod; app: string }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const applyDefault = () => {
      if (details.current) details.current.open = media.matches;
    };
    applyDefault();
    media.addEventListener("change", applyDefault);
    return () => media.removeEventListener("change", applyDefault);
  }, []);
  return (
    <details ref={details} className="pay-qr-disclosure">
      <summary>Show QR code</summary>
      <div className="pay-qr">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={method.qrUrl} alt={`Payment QR code for ${method.accountName}`} />
        <small>Scan with {app}</small>
        <a href={method.qrUrl} download target="_blank" rel="noreferrer">
          Save QR image
        </a>
      </div>
    </details>
  );
}

function groupedNumber(accountNumber: string, kind: PaymentMethod["kind"]) {
  if (kind !== "bank" && /^\d{11}$/.test(accountNumber))
    return accountNumber.replace(/^(\d{4})(\d{3})(\d{4})$/, "$1 $2 $3");
  return /^\d{8,}$/.test(accountNumber)
    ? accountNumber.replace(/\B(?=(\d{4})+$)/g, " ")
    : accountNumber;
}

export function PayTo({ method, dueCents }: { method: PaymentMethod; dueCents: number }) {
  if (method.kind === "cash") return null;
  const { name, number } = methodDetails[method.kind];
  const bank = method.kind === "bank";
  return (
    <div className="pay-instructions pay-transfer">
      <dl className="pay-to">
        <div>
          <dt>Amount to send</dt>
          <dd>
            <strong className="pay-to-amount">{money(dueCents)}</strong>
            <CopyValue
              key={dueCents}
              text={(dueCents / 100).toFixed(2)}
              label={`Copy amount ${money(dueCents)}`}
            />
          </dd>
        </div>
        <div>
          <dt>Account name</dt>
          <dd>{method.accountName}</dd>
        </div>
        <div>
          <dt>{number}</dt>
          <dd>
            <span className="pay-to-number">
              {groupedNumber(method.accountNumber, method.kind)}
            </span>
            <CopyValue text={method.accountNumber} label={`Copy number ${method.accountNumber}`} />
          </dd>
        </div>
        {bank && !/^bank(?: transfer)?$/i.test(method.label) && (
          <div>
            <dt>Bank</dt>
            <dd>{method.label}</dd>
          </div>
        )}
      </dl>
      {method.qrUrl && <PaymentQr method={method} app={name} />}
      <ol className="pay-steps">
        <li>
          {bank
            ? "Use InstaPay or PESONet in your bank app, or pay over the counter."
            : `Open ${name} and choose Send${method.qrUrl ? ", or scan the QR code" : ""}.`}
        </li>
        <li>
          Check the account name and number. Send the amount shown above.
          {bank && " Put your student ID in the transfer notes."}
        </li>
        <li>Save your transaction reference and receipt, then report your payment below.</li>
      </ol>
      {method.instructions && <p>{method.instructions}</p>}
    </div>
  );
}
