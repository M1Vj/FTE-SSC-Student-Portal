import {
  canonicalTransactionReference,
  halfPaymentCents,
  normalizeStudentId,
  parsePaymentReference,
  type PaymentSubmission,
  type PaymentLine,
  type PaymentPlan,
} from "@/domain/payments";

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
    signal: AbortSignal.timeout(30000),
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

type Receipt = { transactionReference: string; paidCents: number };
export type CashOrder = Receipt & {
  payableId: string;
  payableVersion: number;
  identity: Record<string, string>;
  lines: Pick<PaymentLine, "variantId" | "quantity" | "unitCents">[];
  methodId: string;
  paymentPlan?: PaymentPlan;
  [key: string]: unknown;
};

// Compare the posted order, not the current form or a refreshed payable.
// Cash received can exceed the amount due, so validate both independently.
export function matchesCashReceipt(
  payableId: string,
  details: Receipt | CashOrder,
  s: PaymentSubmission,
) {
  if (
    typeof s?.id !== "string" ||
    !s.id.trim() ||
    typeof s.reference !== "string" ||
    parsePaymentReference(s.reference) !== s.reference ||
    s.payableId !== payableId ||
    s.paymentStatus !== "verified" ||
    s.method?.kind !== "cash" ||
    s.paidCents !== details.paidCents ||
    !s.transactionReference ||
    s.transactionReference !== canonicalTransactionReference(details.transactionReference)
  )
    return false;
  // Receipt-only callers have no order to compare. A partial order cannot confirm a write.
  if (!("lines" in details))
    return !("identity" in details || "methodId" in details || "payableVersion" in details);
  const [line] = details.lines;
  const actual = Array.isArray(s.lines) && s.lines.length === 1 && s.lines[0];
  if (!line || details.lines.length !== 1 || !actual) return false;
  const full = line.quantity * line.unitCents;
  const plan = details.paymentPlan ?? "full";
  const studentId = normalizeStudentId(details.identity.studentId ?? "");
  return (
    details.payableId === payableId &&
    s.payableVersion === details.payableVersion &&
    s.method.id === details.methodId &&
    !!studentId &&
    s.identity?.studentId === studentId &&
    Object.keys(details.identity).every((field) => Object.hasOwn(s.identity, field)) &&
    Object.entries(s.identity).every(
      ([field, value]) =>
        field === "studentId" ||
        value === (Object.hasOwn(details.identity, field) ? details.identity[field].trim() : ""),
    ) &&
    (s.paymentPlan ?? "full") === plan &&
    (plan !== "half" || s.fullTotalCents === full) &&
    s.totalCents === (plan === "half" ? halfPaymentCents(full) : full) &&
    s.quantity === line.quantity &&
    actual.quantity === line.quantity &&
    actual.variantId === line.variantId &&
    actual.unitCents === line.unitCents &&
    (actual.totalCents === undefined || actual.totalCents === full)
  );
}

type PaymentAction =
  | { action: "cash"; payableId: string; details: Receipt | CashOrder }
  | {
      action: "update";
      id: string;
      change: { version: number; action: string; [key: string]: unknown };
    }
  | { action: "release_stale"; selected: unknown[]; [key: string]: unknown }
  | { action: "save_payable"; payable: unknown }
  | { action: "proof_inventory" };

export type CashObserver = (
  order: CashOrder,
  result: Promise<{ submission: PaymentSubmission }>,
) => void;

export async function paymentAction(value: PaymentAction) {
  const payload = await postPayment("/api/admin/payments", value);
  if (value.action === "proof_inventory" && !payload.inventory)
    throw new Error("Could not inspect proof inventory. Try again.");
  const s = payload.submission;
  if (value.action === "cash" && !matchesCashReceipt(value.payableId, value.details, s))
    throw new UnconfirmedPayment();
  if (value.action === "update") {
    if (!s?.id || typeof s.reference !== "string" || !parsePaymentReference(s.reference))
      throw new UnconfirmedPayment();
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
  if (value.action === "release_stale" && payload.released !== value.selected.length)
    throw new UnconfirmedPayment();
  return payload;
}
export async function paymentRead(query: URLSearchParams) {
  const failure = new Error("Could not reload payment records. Try again.");
  const response = await fetch(`/api/admin/payments?${query}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  const payload = await response?.json().catch(() => null);
  if (!response?.ok || payload?.error)
    throw typeof payload?.error === "string" ? new Error(payload.error) : failure;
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
