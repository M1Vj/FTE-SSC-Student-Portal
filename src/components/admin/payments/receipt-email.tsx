"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PaymentSubmission } from "@/domain/payments";
import { Button, ButtonLink, Card, StatusChip, usePageTitle } from "@/components/admin/ui";
import { formatManila, maskEmail } from "@/components/payments/format";

type Delivery = {
  status: "sending" | "sent" | "failed";
  reason: string;
  at: string;
  attempt: string;
  unconfirmed: boolean;
} | null;
type Submission = Pick<
  PaymentSubmission,
  "id" | "paymentStatus" | "receiptEmailConsent" | "identity" | "version"
>;

type Setup = "ready" | "off" | "key_missing";
type ReceiptStatus =
  | { kind: "checking" }
  | { kind: "unknown"; rechecking: boolean }
  | { kind: "known"; delivery: Delivery; setup: Setup; waitMs: number; reviewed: boolean };

// A row can remount while its outgoing request is still in flight in this page.
const pendingReceiptWrites = new Map<string, Promise<void>>();
const SEND_WINDOW_MS = 60_000;
const COOLDOWN_NOTICE =
  "A receipt send is still within its 1-minute protection window. Wait a moment, then check email status before trying again.";
const DEFAULT_STALE_NOTICE =
  "Receipt email status changed. Review the current status before sending another copy.";

// Bound the request and body read. Stopping our wait does not undo a send.
async function receiptRequest(url: string, init: RequestInit, controller = new AbortController()) {
  const { signal } = controller;
  const timeout = setTimeout(
    () => controller.abort(),
    init.method === "POST" ? SEND_WINDOW_MS : 15_000,
  );
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  try {
    const response = await Promise.race([fetch(url, { ...init, signal }), aborted]);
    const payload = await Promise.race([response.json(), aborted]);
    return { response, payload };
  } finally {
    clearTimeout(timeout);
  }
}

function knownStatus(
  delivery: Delivery,
  setup: Setup,
  response: Response,
  source: "initial" | "recheck" | "post",
): ReceiptStatus {
  // Prefer the server clock. The checked claim still enforces the actual cooldown.
  const serverTime = Date.parse(response.headers.get("date") ?? "");
  const now = Number.isFinite(serverTime) ? serverTime : Date.now();
  const waitMs =
    delivery?.status === "sending"
      ? Math.max(0, Math.min(SEND_WINDOW_MS, Date.parse(delivery.at) + SEND_WINDOW_MS - now))
      : 0;
  const reviewed =
    source !== "post" && (delivery?.status !== "sending" || (source === "recheck" && waitMs === 0));
  return { kind: "known", delivery, setup, waitMs, reviewed };
}

// A missing row after a pending attempt is not evidence that nothing was sent.
function rememberAttempt(uncertain: Set<string>, id: string, delivery: Delivery) {
  if (delivery?.status === "sending") uncertain.add(id);
  else if (delivery) uncertain.delete(id);
}

function readDelivery(data: unknown): Delivery {
  if (data === null || typeof data !== "object" || !("delivery" in data)) {
    throw new Error("Receipt delivery status unavailable");
  }
  const delivery = data.delivery;
  if (delivery === null) return null;
  if (
    typeof delivery !== "object" ||
    delivery === null ||
    !("status" in delivery) ||
    (delivery.status !== "sending" && delivery.status !== "sent" && delivery.status !== "failed") ||
    !("reason" in delivery) ||
    typeof delivery.reason !== "string" ||
    !("at" in delivery) ||
    typeof delivery.at !== "string" ||
    !Number.isFinite(Date.parse(delivery.at)) ||
    !("attempt" in delivery) ||
    typeof delivery.attempt !== "string" ||
    delivery.attempt.length === 0 ||
    ("unconfirmed" in delivery &&
      delivery.unconfirmed !== undefined &&
      typeof delivery.unconfirmed !== "boolean")
  ) {
    throw new Error("Receipt delivery status unavailable");
  }
  return {
    status: delivery.status,
    reason: delivery.reason,
    at: delivery.at,
    attempt: delivery.attempt,
    unconfirmed: "unconfirmed" in delivery && delivery.unconfirmed === true,
  };
}

export function ReceiptEmailCard({
  submission,
  reloadNonce = 0,
  interruptedReceipts,
}: {
  submission: Submission;
  reloadNonce?: number;
  interruptedReceipts?: RefObject<Set<string>>;
}) {
  const localInterruptions = useRef(new Set<string>());
  return (
    <ReceiptEmailCardForSubmission
      key={JSON.stringify([submission.id, submission.version, submission.paymentStatus])}
      submission={submission}
      reloadNonce={reloadNonce}
      interruptedReceipts={interruptedReceipts ?? localInterruptions}
    />
  );
}

function ReceiptEmailCardForSubmission({
  submission,
  reloadNonce,
  interruptedReceipts,
}: {
  submission: Submission;
  reloadNonce: number;
  interruptedReceipts: RefObject<Set<string>>;
}) {
  const [status, setStatus] = useState<ReceiptStatus>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const [recheckingKnown, setRecheckingKnown] = useState(false);
  const [confirmUnconfirmedResend, setConfirmUnconfirmedResend] = useState(false);
  const [cooldownNotice, setCooldownNotice] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const mounted = useRef<object | null>(null);
  const reading = useRef<AbortController | null>(null);
  const loadSeq = useRef(0);
  const sending = useRef(false);
  const lastReloadNonce = useRef(reloadNonce);
  const retryRegion = useRef<HTMLDivElement>(null);
  const statusText = useRef<HTMLParagraphElement>(null);
  const restoreFocus = useRef<"status" | "retry" | null>(null);
  const sendControl = useRef<HTMLButtonElement>(null);
  const checkControl = useRef<HTMLButtonElement>(null);
  const warning = useRef<HTMLParagraphElement>(null);
  const email = maskEmail(submission.identity.email);
  const endpoint = `/api/admin/payments/upgrade?submissionId=${encodeURIComponent(submission.id)}`;

  useLayoutEffect(() => {
    const instance = {};
    mounted.current = instance;
    return () => {
      mounted.current = null;
      reading.current?.abort();
      reading.current = null;
    };
  }, []);

  const load = useCallback(
    async (mode: "initial" | "unknown_retry" | "known_recheck" | "reload" = "initial") => {
      const instance = mounted.current;
      if (!instance || sending.current) return;
      if (mode === "reload") {
        // Keep the local outstanding-write fence intact: never start a fresh read while sending.
        if (pendingReceiptWrites.has(submission.id)) return;
        reading.current?.abort();
        reading.current = null;
      } else if (reading.current) {
        return;
      }
      const seq = ++loadSeq.current;
      const controller = new AbortController();
      reading.current = controller;
      if (mode === "unknown_retry") setStatus({ kind: "unknown", rechecking: true });
      if (mode === "known_recheck" || mode === "reload") setRecheckingKnown(true);
      const focusedCheck =
        mode === "known_recheck" && document.activeElement === checkControl.current;
      const ownsFocus = () =>
        focusedCheck &&
        (document.activeElement === checkControl.current ||
          document.activeElement === document.body);
      try {
        // Keep the new card read-only until its earlier send settles. Other rows are unaffected.
        const previousWrite = pendingReceiptWrites.get(submission.id);
        if (previousWrite) await previousWrite;
        if (mounted.current !== instance || controller.signal.aborted || loadSeq.current !== seq)
          return;
        const { response, payload: data } = await receiptRequest(
          endpoint,
          { cache: "no-store" },
          controller,
        );
        if (!response.ok) throw new Error("Receipt delivery status unavailable");
        const delivery = readDelivery(data);
        const setup: Setup = data.emailSetup;
        if (setup !== "ready" && setup !== "off" && setup !== "key_missing") {
          throw new Error("Receipt email setup unavailable");
        }
        if (mounted.current !== instance || controller.signal.aborted || loadSeq.current !== seq)
          return;
        if (
          ownsFocus() ||
          (mode === "unknown_retry" && retryRegion.current?.contains(document.activeElement))
        )
          restoreFocus.current = "status";
        setConfirmUnconfirmedResend(false);
        setCooldownNotice(false);
        setStaleNotice(null);
        rememberAttempt(interruptedReceipts.current, submission.id, delivery);
        if (delivery?.status !== "sending")
          setInterrupted(interruptedReceipts.current.has(submission.id));
        setStatus(
          knownStatus(delivery, setup, response, mode === "initial" ? "initial" : "recheck"),
        );
      } catch {
        if (mounted.current === instance && loadSeq.current === seq) {
          if (ownsFocus()) restoreFocus.current = "retry";
          setConfirmUnconfirmedResend(false);
          setCooldownNotice(false);
          setStaleNotice(null);
          setStatus({ kind: "unknown", rechecking: false });
        }
      } finally {
        if (reading.current === controller) reading.current = null;
        if (mounted.current === instance && loadSeq.current === seq) setRecheckingKnown(false);
      }
    },
    [endpoint, submission.id, interruptedReceipts],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state changes after the status response
    void load("initial");
  }, [load]);

  useEffect(() => {
    if (status.kind !== "known" || !status.waitMs) return;
    // Age a stranded claim into uncertainty. Only a new GET can enable recovery.
    const timer = setTimeout(() => {
      setStatus((current) => (current === status ? { ...status, waitMs: 0 } : current));
    }, status.waitMs);
    return () => clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (lastReloadNonce.current === reloadNonce) return;
    lastReloadNonce.current = reloadNonce;
    // Keep the local outstanding-write fence intact: never start a fresh read while sending.
    if (sending.current || pendingReceiptWrites.has(submission.id)) return;
    void load("reload");
  }, [reloadNonce, load, submission.id]);

  useLayoutEffect(() => {
    if (status.kind === "known" && restoreFocus.current === "status") {
      restoreFocus.current = null;
      statusText.current?.focus();
    } else if (status.kind === "unknown" && restoreFocus.current === "retry") {
      restoreFocus.current = null;
      retryRegion.current?.querySelector("button")?.focus();
    }
  }, [status]);

  useLayoutEffect(() => {
    if (confirmUnconfirmedResend) warning.current?.focus();
  }, [confirmUnconfirmedResend]);

  const uncertain =
    status.kind === "known" &&
    (status.delivery?.status === "sending" || (interrupted && !status.delivery));
  async function send() {
    const instance = mounted.current;
    if (
      !instance ||
      status.kind !== "known" ||
      !status.reviewed ||
      (uncertain && !confirmUnconfirmedResend) ||
      sending.current ||
      reading.current ||
      pendingReceiptWrites.has(submission.id)
    )
      return;
    const ownFocus = document.activeElement === sendControl.current;
    const stillOwnsFocus = () =>
      ownFocus &&
      (document.activeElement === sendControl.current || document.activeElement === document.body);
    let finishWrite!: () => void;
    const write = new Promise<void>((resolve) => {
      finishWrite = resolve;
    });
    pendingReceiptWrites.set(submission.id, write);
    sending.current = true;
    setBusy(true);
    const expected =
      status.delivery === null
        ? {
            expectedStatus: "none" as const,
            expectedAttempt: null,
            expectedUnconfirmed: false as const,
          }
        : {
            expectedStatus: status.delivery.status,
            expectedAttempt: status.delivery.attempt,
            expectedUnconfirmed: status.delivery.unconfirmed,
          };
    try {
      const { response, payload } = await receiptRequest("/api/admin/payments/upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resend_receipt_checked",
          submissionId: submission.id,
          ...expected,
        }),
      });
      if (response.status === 409) {
        if (
          payload === null ||
          typeof payload !== "object" ||
          !("stale" in payload) ||
          payload.stale !== true ||
          !("claimed" in payload) ||
          payload.claimed !== false ||
          !("reason" in payload) ||
          payload.reason !== "stale"
        ) {
          throw new Error("Receipt delivery status unavailable");
        }
        const delivery = readDelivery(payload);
        rememberAttempt(interruptedReceipts.current, submission.id, delivery);
        if (mounted.current !== instance) return;
        const message =
          "error" in payload && typeof payload.error === "string" && payload.error.trim().length > 0
            ? payload.error.trim()
            : DEFAULT_STALE_NOTICE;
        if (stillOwnsFocus()) restoreFocus.current = "status";
        setConfirmUnconfirmedResend(false);
        setCooldownNotice(false);
        setStaleNotice(message);
        setInterrupted(!delivery && interruptedReceipts.current.has(submission.id));
        setStatus(knownStatus(delivery, status.setup, response, "post"));
        return;
      }
      if (!response.ok) throw new Error("Receipt delivery status unavailable");
      const delivery = readDelivery(payload);
      // A send response must describe the attempt; absence here is not a confirmed GET.
      if (!delivery) throw new Error("Receipt delivery status unavailable");
      rememberAttempt(interruptedReceipts.current, submission.id, delivery);
      if (mounted.current !== instance) return;
      const cooldownBlocked =
        payload !== null &&
        typeof payload === "object" &&
        "claimed" in payload &&
        payload.claimed === false &&
        "reason" in payload &&
        payload.reason === "cooldown" &&
        delivery.status === "sending";
      if (stillOwnsFocus()) restoreFocus.current = "status";
      setConfirmUnconfirmedResend(false);
      setStaleNotice(null);
      setCooldownNotice(cooldownBlocked);
      setInterrupted(false);
      setStatus(knownStatus(delivery, status.setup, response, "post"));
    } catch {
      interruptedReceipts.current.add(submission.id);
      if (mounted.current === instance) {
        if (stillOwnsFocus()) restoreFocus.current = "retry";
        setInterrupted(true);
        setConfirmUnconfirmedResend(false);
        setCooldownNotice(false);
        setStaleNotice(null);
        setStatus({ kind: "unknown", rechecking: false });
      }
    } finally {
      pendingReceiptWrites.delete(submission.id);
      finishWrite();
      if (mounted.current === instance) {
        sending.current = false;
        setBusy(false);
      }
    }
  }

  if (status.kind !== "known") {
    return (
      <Card title="Receipt email">
        <p role="status" aria-atomic="true">
          {status.kind === "checking" || status.rechecking
            ? "Checking email status…"
            : interrupted
              ? "Email status unavailable. The receipt may already have been sent. Check status before sending another copy."
              : "Email status unavailable. Check the status before sending another copy."}
        </p>
        {status.kind === "unknown" && (
          <div ref={retryRegion}>
            <Button
              size="sm"
              variant="secondary"
              aria-disabled={status.rechecking}
              onClick={() => void load("unknown_retry")}
            >
              Check email status again
            </Button>
          </div>
        )}
      </Card>
    );
  }

  const { delivery, setup } = status;
  const verified = submission.paymentStatus === "verified";
  const requested = !!submission.receiptEmailConsent && !!submission.identity.email;
  let chip: { tone: "muted" | "info" | "success" | "danger" | "warning"; label: string };
  let text: string;
  let action: "send" | "resend" | "retry" | null = null;
  const emailOff = requested && setup !== "ready";
  const canSend = verified && requested && !emailOff;
  const needsCheck = uncertain || (canSend && !status.reviewed);
  const needsResendWarning = uncertain && status.reviewed;
  if (delivery?.status === "sent") {
    chip = { tone: "success", label: "Sent" };
    text = `Sent to ${email} on ${formatManila(delivery.at)}.`;
    action = canSend ? "resend" : null;
  } else if (interrupted && !delivery) {
    chip = { tone: "warning", label: "Unconfirmed" };
    text =
      "No send record was found after the interruption. The receipt may already have been sent.";
  } else if (delivery?.status === "sending") {
    if (status.waitMs && !delivery.unconfirmed && !interrupted) {
      chip = { tone: "info", label: "Sending…" };
      text = "Delivery is not confirmed yet. Check email status again in a minute.";
    } else {
      chip = { tone: "warning", label: "Unconfirmed" };
      text = delivery.unconfirmed
        ? "The mail server reply was lost. The receipt may already have been accepted."
        : "The receipt may already have been sent. No final delivery status was recorded.";
      if (status.waitMs) text += " Check email status again in a minute.";
      else if (!status.reviewed) text += " Check status before sending another copy.";
    }
  } else if (delivery?.status === "failed") {
    chip = { tone: "danger", label: "Failed" };
    text = `Not sent: ${delivery.reason.replace(/[.\s]+$/, "")}. Verification was still saved.`;
    action = canSend ? "retry" : null;
  } else if (emailOff) {
    chip = { tone: "warning", label: "Email is off" };
    text =
      setup === "key_missing"
        ? "New sends are unavailable because the server's encryption key is missing."
        : "New sends are unavailable because Email (SMTP) isn't set up in Settings.";
  } else if (!requested) {
    chip = { tone: "muted", label: "Not requested" };
    text = "This payment is not set up for email delivery.";
  } else if (submission.paymentStatus === "pending") {
    chip = { tone: "info", label: "Sends on verify" };
    text = `A receipt goes to ${email} when you verify.`;
  } else {
    chip = { tone: "muted", label: "Not sent" };
    text = verified ? `No receipt has been sent to ${email} yet.` : "";
    action = canSend ? "send" : null;
  }
  return (
    <Card title="Receipt email">
      <p ref={statusText} role="status" aria-atomic="true" tabIndex={-1}>
        <StatusChip tone={chip.tone}>{chip.label}</StatusChip>{" "}
        {cooldownNotice && delivery?.status === "sending" ? COOLDOWN_NOTICE : text}
      </p>
      {staleNotice && (
        <p role="alert" className="pay-admin-note">
          {staleNotice}
        </p>
      )}
      {emailOff && (
        <ButtonLink size="sm" variant="ghost" href="/admin/settings?tab=email">
          Open email settings
        </ButtonLink>
      )}
      {!verified && delivery && (
        <p className="pay-admin-hint">Receipts are only sent for verified payments.</p>
      )}
      {needsCheck && (
        <div className="pay-admin-actions">
          <Button
            size="sm"
            variant="secondary"
            ref={checkControl}
            loading={recheckingKnown}
            disabled={busy}
            onClick={() => void load("known_recheck")}
          >
            Check email status
          </Button>
          {needsResendWarning && canSend && !confirmUnconfirmedResend && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || recheckingKnown}
              onClick={() => setConfirmUnconfirmedResend(true)}
            >
              Send another copy
            </Button>
          )}
        </div>
      )}
      {needsResendWarning && canSend && confirmUnconfirmedResend && (
        <div role="alert" className="pay-admin-note">
          <p ref={warning} tabIndex={-1}>
            The first receipt may already have been accepted by the mail server. Sending another
            copy may email the student twice.
          </p>
          <div className="pay-admin-actions">
            <Button
              ref={sendControl}
              size="sm"
              variant="danger"
              loading={busy}
              disabled={recheckingKnown}
              onClick={() => void send()}
            >
              Send another copy anyway
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setConfirmUnconfirmedResend(false);
                checkControl.current?.focus();
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {action && status.reviewed && (
        <Button
          ref={sendControl}
          size="sm"
          variant={action === "retry" ? "primary" : "secondary"}
          loading={busy}
          disabled={recheckingKnown}
          onClick={() => void send()}
        >
          {action === "retry"
            ? "Retry sending"
            : action === "resend"
              ? "Resend receipt"
              : "Send receipt now"}
        </Button>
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
