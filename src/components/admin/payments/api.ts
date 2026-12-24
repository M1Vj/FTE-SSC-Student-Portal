import { canonicalTransactionReference, parsePaymentReference } from "@/domain/payments";

export class UnconfirmedPayment extends Error {
  constructor() {
    super(
      "The change could not be confirmed. Reload and check the current records before retrying.",
    );
  }
}

export async function postPayment(endpoint: string, value: unknown) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  }).catch(() => {
    throw new UnconfirmedPayment();
  });
  const payload = await response.json().catch(() => null);
  if (
    response.status >= 400 &&
    response.status < 500 &&
    response.status !== 408 &&
    typeof payload?.error === "string" &&
    payload.error.trim()
  )
    throw new Error(payload.error);
  if (
    !response.ok ||
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    payload.error
  )
    throw new UnconfirmedPayment();
  return payload;
}

type PaymentAction =
  | {
      action: "cash";
      payableId: string;
      details: { transactionReference: string; paidCents: number; [key: string]: unknown };
    }
  | {
      action: "update";
      id: string;
      change: { version: number; action: string; [key: string]: unknown };
    }
  | { action: "release_stale"; selected: unknown[]; [key: string]: unknown }
  | { action: "save_payable"; payable: unknown }
  | { action: "proof_inventory" };

export async function paymentAction(value: PaymentAction) {
  const payload = await postPayment("/api/admin/payments", value);
  if (value.action === "proof_inventory" && !payload.inventory)
    throw new Error("Could not inspect proof inventory. Try again.");
  const s = payload.submission;
  if (value.action === "cash" || value.action === "update") {
    if (!s?.id || typeof s.reference !== "string" || !parsePaymentReference(s.reference))
      throw new UnconfirmedPayment();
    if (value.action === "cash") {
      if (
        s.payableId !== value.payableId ||
        s.paymentStatus !== "verified" ||
        s.method?.kind !== "cash" ||
        s.paidCents !== value.details.paidCents ||
        s.transactionReference !== canonicalTransactionReference(value.details.transactionReference)
      )
        throw new UnconfirmedPayment();
    } else {
      const { action, version } = value.change;
      const status =
        action === "ready" || action === "claimed" ? s.fulfilmentStatus : s.paymentStatus;
      if (
        s.id !== value.id ||
        s.version !== version + 1 ||
        status !== action ||
        !s.identity ||
        !s.method ||
        !Array.isArray(s.lines) ||
        !Array.isArray(s.audit)
      )
        throw new UnconfirmedPayment();
    }
  }
  if (value.action === "release_stale" && payload.released !== value.selected.length)
    throw new UnconfirmedPayment();
  return payload;
}
export async function paymentRead(query: URLSearchParams) {
  const failure = new Error("Could not reload payment records. Try again.");
  const response = await fetch(`/api/admin/payments?${query}`, { cache: "no-store" }).catch(
    () => null,
  );
  const payload = await response?.json().catch(() => null);
  if (!response?.ok) throw typeof payload?.error === "string" ? new Error(payload.error) : failure;
  if (query.has("id")) {
    const s = payload?.submission;
    if (
      s?.id !== query.get("id") ||
      !s.identity ||
      !s.method ||
      !Array.isArray(s.lines) ||
      !Array.isArray(s.audit)
    )
      throw failure;
  } else if (
    !Array.isArray(payload?.submissions) ||
    (!query.has("staleDays") && (!Number.isSafeInteger(payload.total) || payload.total < 0)) ||
    payload.submissions.some(
      (s: { payableId?: string } | null) => s?.payableId !== query.get("payableId"),
    )
  )
    throw failure;
  return payload;
}
