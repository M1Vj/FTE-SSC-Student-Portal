"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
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
  const [open, setOpen] = useState(false);
  return (
    <div className="pay-qr-disclosure">
      <button
        type="button"
        className="pay-button pay-button--secondary"
        aria-expanded={open}
        aria-disabled={checking}
        onClick={(event) => {
          if (checking) return;
          if (open) setOpen(false);
          else verify(event.currentTarget, () => setOpen(true));
        }}
      >
        {open ? "Hide QR code" : "Show QR code"}
      </button>
      {open && (
        <div className="pay-qr">
          {!checking && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={method.qrUrl} alt={`Payment QR code for ${method.accountName}`} />
          )}
          <small>Scan with {app}</small>
          <small>
            A saved QR code or screenshot can go out of date. Check the account again here before
            using one.
          </small>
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
      )}
    </div>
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
  review,
  ...check
}: {
  method: PaymentMethod;
  dueCents: number;
  review: boolean;
} & TransferCheck) {
  if (method.kind === "cash") return null;
  const { name, number } = methodDetails[method.kind];
  const bank = method.kind === "bank";
  return (
    <div className="pay-instructions pay-transfer">
      <strong tabIndex={-1}>{review ? "Review transfer details" : "Send your payment"}</strong>
      <p>
        {review
          ? "Compare these details with the transfer you already sent. Do not send money again. If anything differs, stop and contact the council."
          : "Before you send money, confirm the recipient’s name, number and amount in your payment app. If anything differs, stop and contact the council."}
      </p>
      <dl className="pay-to">
        <div>
          <dt>{review ? "Amount reviewed" : "Amount to send"}</dt>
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
        {!check.checking && bank && !/^bank(?: transfer)?$/i.test(method.label) && (
          <div>
            <dt>Bank</dt>
            <dd>{method.label}</dd>
          </div>
        )}
      </dl>
      {!review && method.qrUrl && <PaymentQr {...check} method={method} app={name} />}
      {!review && !check.checking && method.instructions && <p>{method.instructions}</p>}
    </div>
  );
}

const DISPLAY_SECONDS = 15;
type DisclosureState = "hidden" | "checking" | "ready" | "confirming" | "unavailable" | "expired";
type TransferProps = {
  payable: Payable;
  method: PaymentMethod;
  dueCents: number;
  review: boolean;
};

export function CheckedTransfer(props: TransferProps) {
  // PaymentForm keys this by revision and receiver. A new amount or a switch
  // to reviewing an earlier attempt also needs a fresh, explicit disclosure.
  return <ReceiverPanel key={`${props.dueCents}:${props.review}`} {...props} />;
}

function ReceiverPanel({ payable, method, dueCents, review }: TransferProps) {
  const [state, setState] = useState<DisclosureState>("hidden");
  const [selectionNotice, setSelectionNotice] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const active = useRef<AbortController | null>(null);
  const deadline = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = state === "ready" || state === "confirming";
  const checking = state === "checking" || state === "confirming";

  const transition = useCallback((next: DisclosureState) => {
    moveFocus.current = !!region.current?.contains(document.activeElement);
    setState(next);
  }, []);

  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (document.activeElement === document.body)
      region.current?.querySelector<HTMLElement>(".pay-reveal, .pay-transfer strong")?.focus();
  }, [state]);

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    clearTimeout(timer.current);
    timer.current = undefined;
    deadline.current = 0;
  }, []);

  const withdraw = useCallback(
    (next: DisclosureState) => {
      cancel();
      transition(next);
    },
    [cancel, transition],
  );

  useLayoutEffect(() => {
    // Remove the account before the browser can suspend or snapshot this page.
    // Returning to the tab never starts a new check.
    const hide = () => flushSync(() => withdraw("hidden"));
    const offline = () => flushSync(() => withdraw("unavailable"));
    const events = ["pagehide", "pageshow", "blur", "focus"];
    for (const event of events) window.addEventListener(event, hide);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", hide);
    return () => {
      cancel();
      for (const event of events) window.removeEventListener(event, hide);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [cancel, withdraw]);

  async function check(control: HTMLElement, run?: () => void) {
    if (active.current || !control.isConnected) return;
    if (document.hidden || !navigator.onLine || !isOpen(payable)) return withdraw("unavailable");
    if (run && Date.now() >= deadline.current) return withdraw("expired");
    setSelectionNotice(false);
    setState(run ? "confirming" : "checking");
    const request = new AbortController();
    active.current = request;
    try {
      const value = await readPaymentJson(
        `/api/pay/receiver?slug=${encodeURIComponent(payable.slug)}&method=${encodeURIComponent(method.id)}`,
        request,
      );
      if (active.current !== request) return;
      if (run && Date.now() >= deadline.current) return withdraw("expired");
      if (
        value.id !== payable.id ||
        value.slug !== payable.slug ||
        value.version !== payable.version ||
        value.instructions !== payable.instructions ||
        receiverKey(value.method) !== receiverKey(method) ||
        document.hidden ||
        !navigator.onLine ||
        !isOpen(payable) ||
        !control.isConnected ||
        control.closest("fieldset:disabled") ||
        control.matches(":disabled")
      )
        return withdraw("unavailable");
      // Arm the display window only once the initial reveal validates cleanly.
      // Rechecks never extend the original deadline or reset its timer.
      if (!run) {
        clearTimeout(timer.current);
        deadline.current = Date.now() + DISPLAY_SECONDS * 1000;
        timer.current = setTimeout(
          () => flushSync(() => withdraw("expired")),
          DISPLAY_SECONDS * 1000,
        );
      }
      transition("ready");
      run?.();
    } catch {
      if (active.current === request) withdraw("unavailable");
    } finally {
      if (active.current === request) active.current = null;
    }
  }

  return (
    <div
      ref={region}
      className="pay-receiver"
      onKeyDown={(event) => {
        if (event.key === "Escape" && (shown || checking)) withdraw("hidden");
      }}
      onCopy={(event) => {
        if (shown) {
          event.preventDefault();
          setSelectionNotice(true);
        }
      }}
    >
      {review && <strong>Review only. Already paid? Don’t send money again.</strong>}
      <p>
        Account details stay visible for up to {DISPLAY_SECONDS} seconds and hide when you leave.
        Check again to show them.
      </p>
      {state === "expired" && (
        <p role="status">The account check expired. Check again before paying.</p>
      )}
      {state === "unavailable" && (
        <>
          <p role="alert">
            We couldn’t confirm the receiving account. Don’t send money. Check your connection and
            try again. If the details changed, reload to review them before paying. If you already
            paid, keep your proof and contact the council. Don’t pay again.
          </p>
          {payable.privacyContact && <p>{payable.privacyContact}</p>}
        </>
      )}
      {selectionNotice && state === "ready" && (
        <p role="status">Use the Copy button so we can check the receiving account first.</p>
      )}
      {checking && <p role="status">Checking the receiving account. Wait before sending money.</p>}
      {shown ? (
        <>
          <PayTo
            method={method}
            dueCents={dueCents}
            review={review}
            checking={checking}
            verify={check}
          />
          {!review && !checking && payable.instructions && (
            <p className="pay-collection-instructions">{payable.instructions}</p>
          )}
          <button
            type="button"
            className="pay-button pay-button--secondary"
            onClick={() => withdraw("hidden")}
          >
            Hide account details
          </button>
        </>
      ) : (
        <button
          className="pay-button pay-button--secondary pay-reveal"
          type="button"
          aria-disabled={checking}
          onClick={(event) => check(event.currentTarget)}
        >
          Check receiving account
        </button>
      )}
    </div>
  );
}
