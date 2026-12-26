"use client";

import { useEffect, useRef, useState, type MouseEventHandler } from "react";
import { isOpen, money, type Payable, type PaymentMethod } from "@/domain/payments";
import { readPaymentJson } from "./read-payment-json";
import { copyText, receiverKey } from "./form-helpers";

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

function PayTo({
  method,
  dueCents,
  onClickCapture,
}: {
  method: PaymentMethod;
  dueCents: number;
  onClickCapture: MouseEventHandler;
}) {
  if (method.kind === "cash") return null;
  const { name, number } = methodDetails[method.kind];
  const bank = method.kind === "bank";
  return (
    <div className="pay-instructions pay-transfer" onClickCapture={onClickCapture}>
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
      {method.instructions && <p>{method.instructions}</p>}
    </div>
  );
}

// Keyed by the complete receiver and payable revision. Changing the amount
// alone doesn't require another read or remount any student inputs.
export function CheckedTransfer({
  payable,
  method,
  dueCents,
  review,
}: {
  payable: Payable;
  method: PaymentMethod;
  dueCents: number;
  review: boolean;
}) {
  const [state, setState] = useState<"checking" | "ready" | "unavailable">("checking");
  const [retry, setRetry] = useState(0);
  const expires = useRef(0);
  const { id, slug, version, instructions } = payable;
  const methodId = method.id;
  const expected = receiverKey(method);
  useEffect(() => {
    let active: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function withdraw() {
      active?.abort();
      active = null;
      clearTimeout(timer);
      expires.current = 0;
      setState("unavailable");
    }
    async function check() {
      if (document.hidden || !navigator.onLine) return withdraw();
      if (active) return;
      clearTimeout(timer);
      expires.current = 0;
      setState("checking");
      const request = new AbortController();
      active = request;
      const until = Date.now() + 60_000;
      try {
        const value = await readPaymentJson(
          `/api/pay/receiver?slug=${encodeURIComponent(slug)}&method=${encodeURIComponent(methodId)}`,
          request,
        );
        if (active !== request) return;
        if (
          value.id !== id ||
          value.slug !== slug ||
          value.version !== version ||
          value.instructions !== instructions ||
          receiverKey(value.method) !== expected ||
          document.hidden ||
          !navigator.onLine ||
          Date.now() >= until
        )
          return withdraw();
        expires.current = until;
        timer = setTimeout(withdraw, until - Date.now());
        setState("ready");
      } catch {
        if (active === request) withdraw();
      } finally {
        if (active === request) active = null;
      }
    }
    void check();
    const events = ["pageshow", "focus", "online"];
    const departures = ["pagehide", "blur", "offline"];
    events.forEach((event) => window.addEventListener(event, check));
    departures.forEach((event) => window.addEventListener(event, withdraw));
    document.addEventListener("visibilitychange", check);
    return () => {
      active?.abort();
      active = null;
      expires.current = 0;
      clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, check));
      departures.forEach((event) => window.removeEventListener(event, withdraw));
      document.removeEventListener("visibilitychange", check);
    };
  }, [id, slug, version, instructions, methodId, expected, retry]);

  if (state === "checking")
    return <p role="status">Checking the receiving account. Wait before sending money.</p>;
  if (state !== "ready")
    return (
      <>
        <p role="alert">
          We couldn’t confirm the receiving account. Don’t send money. Check your connection and try
          again. If the details changed, reload to review them before paying. If you already paid,
          keep your proof and contact the council. Don’t pay again.
        </p>
        {payable.privacyContact && <p>{payable.privacyContact}</p>}
        <button
          className="pay-button pay-button--secondary"
          type="button"
          onClick={() => setRetry((n) => n + 1)}
        >
          Check receiving account
        </button>
      </>
    );

  // Timers may be suspended in the background. Check at the interaction
  // boundary too, before copying either value or opening/saving the QR.
  const transfer = (
    <PayTo
      method={method}
      dueCents={dueCents}
      onClickCapture={(event) => {
        if (Date.now() < expires.current && !document.hidden && navigator.onLine && isOpen(payable))
          return;
        event.preventDefault();
        event.stopPropagation();
        setState("unavailable");
      }}
    />
  );
  return review ? (
    <details>
      <summary>Review transfer details. Already paid? Don’t send money again.</summary>
      {transfer}
    </details>
  ) : (
    <>
      <strong>Send your payment</strong>
      {transfer}
      {instructions && <p className="pay-collection-instructions">{instructions}</p>}
    </>
  );
}
