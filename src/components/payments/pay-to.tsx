"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

type ReceiverAction = { control: HTMLElement; run: () => void };
type Verify = (control: HTMLElement, run: () => void) => void;
type TransferCheck = { checking: boolean; verify: Verify };

function CopyValue({
  text,
  label,
  checking,
  verify,
}: { text: string; label: string } & TransferCheck) {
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
        aria-label={checking ? "Checking receiving account" : label}
        aria-disabled={checking}
        onClick={(event) =>
          verify(event.currentTarget, async () => {
            const copied = await copyText(text);
            if (!mounted.current) return;
            if (timer.current) clearTimeout(timer.current);
            setFeedback(
              copied ? "Copied ✓" : "Couldn’t copy. Check clipboard permissions and try again.",
            );
            timer.current = setTimeout(() => setFeedback(""), 2_000);
          })
        }
      >
        Copy
      </button>
      {!checking && feedback && (
        <span className="pay-copy-feedback" role="status">
          {feedback}
        </span>
      )}
    </>
  );
}

function PaymentQr({
  method,
  app,
  checking,
  verify,
}: { method: PaymentMethod; app: string } & TransferCheck) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    // The initial disclosure follows the verified render. Later expansions
    // go through the same live check as keyboard activation.
    if (details.current) details.current.open = media.matches;
    const collapse = () => {
      if (details.current && !media.matches) details.current.open = false;
    };
    media.addEventListener("change", collapse);
    return () => media.removeEventListener("change", collapse);
  }, []);
  return (
    <details ref={details} className="pay-qr-disclosure">
      <summary
        onClick={(event) => {
          if (details.current?.open) return;
          event.preventDefault();
          verify(event.currentTarget, () => {
            if (details.current) details.current.open = true;
          });
        }}
      >
        Show QR code
      </summary>
      <div className="pay-qr">
        {!checking && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={method.qrUrl} alt={`Payment QR code for ${method.accountName}`} />
        )}
        <small>Scan with {app}</small>
        <button
          type="button"
          className="pay-button pay-button--secondary"
          aria-disabled={checking}
          onClick={(event) =>
            verify(event.currentTarget, () => {
              const link = document.createElement("a");
              link.href = method.qrUrl;
              link.download = "";
              link.target = "_blank";
              link.rel = "noreferrer";
              link.click();
            })
          }
        >
          Save QR image
        </button>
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
  ...check
}: {
  method: PaymentMethod;
  dueCents: number;
} & TransferCheck) {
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
              {...check}
              key={dueCents}
              text={(dueCents / 100).toFixed(2)}
              label={`Copy amount ${money(dueCents)}`}
            />
          </dd>
        </div>
        <div>
          <dt>Account name</dt>
          <dd>{!check.checking && method.accountName}</dd>
        </div>
        <div>
          <dt>{number}</dt>
          <dd>
            <span className="pay-to-number">
              {!check.checking && groupedNumber(method.accountNumber, method.kind)}
            </span>
            <CopyValue
              {...check}
              text={method.accountNumber}
              label={`Copy number ${method.accountNumber}`}
            />
          </dd>
        </div>
        {bank && !/^bank(?: transfer)?$/i.test(method.label) && (
          <div>
            <dt>Bank</dt>
            <dd>{method.label}</dd>
          </div>
        )}
      </dl>
      {method.qrUrl && <PaymentQr {...check} method={method} app={name} />}
      {!check.checking && method.instructions && <p>{method.instructions}</p>}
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
  const [state, setState] = useState<
    "checking" | "ready" | "confirming" | "unavailable" | "retrying"
  >("checking");
  const [selectionNotice, setSelectionNotice] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const checkNow = useRef<((action?: ReceiverAction) => void) | null>(null);
  const { id, slug, version, instructions } = payable;
  const methodId = method.id;
  const expected = receiverKey(method);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (document.activeElement === document.body)
      region.current?.querySelector<HTMLElement>("summary,button")?.focus();
  }, [state]);

  useEffect(() => {
    let active: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expires = 0;
    function transition(next: typeof state) {
      moveFocus.current = !!region.current?.contains(document.activeElement);
      setState(next);
    }
    function withdraw() {
      active?.abort();
      active = null;
      clearTimeout(timer);
      expires = 0;
      transition("unavailable");
    }
    async function check(action?: ReceiverAction) {
      if (document.hidden || !navigator.onLine || !isOpen(payable)) return withdraw();
      if (active) return;
      if (action && Date.now() >= expires) return withdraw();
      clearTimeout(timer);
      setSelectionNotice(false);
      const until = action ? expires : Date.now() + 60_000;
      if (action) setState("confirming");
      else
        setState((previous) =>
          previous === "unavailable" || previous === "retrying" ? "retrying" : "checking",
        );
      const request = new AbortController();
      active = request;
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
          !isOpen(payable) ||
          Date.now() >= until
        )
          return withdraw();
        expires = until;
        timer = setTimeout(withdraw, until - Date.now());
        transition("ready");
        // Never carry a delayed action across an amount/order change or submission.
        if (
          action?.control.isConnected &&
          !action.control.closest("fieldset:disabled") &&
          !action.control.matches(":disabled")
        )
          action.run();
      } catch {
        if (active === request) withdraw();
      } finally {
        if (active === request) active = null;
      }
    }
    checkNow.current = check;
    const refresh = () => void check();
    refresh();
    const events = ["pageshow", "focus", "online"];
    const departures = ["pagehide", "blur", "offline"];
    events.forEach((event) => window.addEventListener(event, refresh));
    departures.forEach((event) => window.addEventListener(event, withdraw));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      checkNow.current = null;
      active?.abort();
      active = null;
      clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, refresh));
      departures.forEach((event) => window.removeEventListener(event, withdraw));
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, slug, version, instructions, methodId, expected, payable]);

  const checking = state === "confirming";
  const transfer = (
    <PayTo
      method={method}
      dueCents={dueCents}
      checking={checking}
      verify={(control, run) => checkNow.current?.({ control, run })}
    />
  );
  return (
    <div
      ref={region}
      onCopy={(event) => {
        // A browser selection must not bypass the live receiver check.
        if (state === "ready" || checking) {
          event.preventDefault();
          setSelectionNotice(true);
        }
      }}
    >
      {selectionNotice && state === "ready" && (
        <p role="status">Use the Copy button so we can check the receiving account first.</p>
      )}
      {state !== "ready" && state !== "unavailable" && (
        <p role="status">Checking the receiving account. Wait before sending money.</p>
      )}
      {(state === "unavailable" || state === "retrying") && (
        <>
          {state === "unavailable" && (
            <p role="alert">
              We couldn’t confirm the receiving account. Don’t send money. Check your connection and
              try again. If the details changed, reload to review them before paying. If you already
              paid, keep your proof and contact the council. Don’t pay again.
            </p>
          )}
          {payable.privacyContact && <p>{payable.privacyContact}</p>}
          <button
            className="pay-button pay-button--secondary"
            type="button"
            aria-disabled={state === "retrying"}
            onClick={() => checkNow.current?.()}
          >
            Check receiving account
          </button>
        </>
      )}
      {(state === "ready" || checking) &&
        (review ? (
          <details>
            <summary
              onClick={(event) => {
                const details = event.currentTarget.parentElement;
                if (details?.hasAttribute("open")) return;
                event.preventDefault();
                checkNow.current?.({
                  control: event.currentTarget,
                  run: () => details?.setAttribute("open", ""),
                });
              }}
            >
              Review transfer details. Already paid? Don’t send money again.
            </summary>
            {transfer}
          </details>
        ) : (
          <>
            {!checking && <strong>Send your payment</strong>}
            {transfer}
            {!checking && instructions && (
              <p className="pay-collection-instructions">{instructions}</p>
            )}
          </>
        ))}
    </div>
  );
}
