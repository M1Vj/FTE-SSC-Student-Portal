import { isSandboxPublicMediaUrl } from "./admin-public-media";
import { isWebpFile } from "./officer-portrait";
import { formatMoney as money } from "./format-money";
import { readStudentId } from "./student-id";
export const IDENTITY_FIELDS = {
  studentId: "Student ID",
  name: "Full name",
  program: "Program / course",
  year: "Year level",
  email: "Email",
  mobile: "Mobile number",
} as const;
export type IdentityKey = keyof typeof IDENTITY_FIELDS;
export type PaymentPlan = "full" | "half";
export const HALF_PAYMENT_GUIDANCE =
  "This amount is for one installment. Ask the council about any remaining balance before paying again.";
export type PaymentStatus = "pending" | "verified" | "rejected" | "cancelled" | "refunded";
export type FulfilmentStatus = "not_released" | "ready" | "claimed";
export type PaymentMethod = {
  id: string;
  kind: "gcash" | "maya" | "bank" | "cash";
  label: string;
  accountName: string;
  accountNumber: string;
  instructions: string;
  qrUrl: string;
};
export type ExtraField = {
  id: string;
  label: string;
  type: "text" | "select" | "checkbox";
  required: boolean;
  options: string[];
};
export type Payable = {
  /** Explicit optional clearance association. Omission preserves legacy behavior. */
  termId?: string | null;
  councilId?: "fte-ssc" | null;
  closedOutAt?: string;
  closedOutBy?: string;
  id: string;
  version: number;
  title: string;
  slug: string;
  description: string;
  category: string;
  coverUrl: string;
  status: "draft" | "open" | "closed" | "archived";
  opensAt: string;
  closesAt: string;
  pricing: "fixed" | "variants" | "contribution";
  priceCents: number;
  minimumCents: number;
  optionGroups: { name: string; values: string[] }[];
  variants: { id: string; options: string[]; priceCents: number; stock: number | null }[];
  maxQuantity: number;
  perPayerLimit: number;
  goods: boolean;
  allowHalfPayment?: boolean;
  identityFields: { key: IdentityKey; required: boolean }[];
  extraFields: ExtraField[];
  methods: PaymentMethod[];
  instructions: string;
  privacyContact: string;
  retentionNotice: string;
  privacyBasis?: "consent" | "notice";
  privacyBasisNotice?: string;
  privacyRecipients?: string;
  privacyNoticeUrl?: string;
  privacyApproved?: boolean;
  privacySummary?: string;
  verifyWithinDays?: number | null;
};
export type PaymentLine = {
  variantId: string;
  label: string;
  quantity: number;
  unitCents: number;
  totalCents: number;
};
export type PaymentAudit = {
  actor: string;
  at: string;
  action: string;
  reason: string;
};
export type PaymentSubmission = {
  receiptEmailConsent?: boolean;
  id: string;
  reference: string;
  payableId: string;
  payableTitle: string;
  payableVersion: number;
  version: number;
  identity: Partial<Record<IdentityKey, string>>;
  extras: Record<string, string | boolean>;
  lines: PaymentLine[];
  quantity: number;
  totalCents: number;
  paidCents: number;
  paymentPlan?: PaymentPlan;
  fullTotalCents?: number;
  method: PaymentMethod;
  transactionReference: string;
  proofPath: string;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  goods: boolean;
  consentAt: string;
  clientKey?: string;
  /** Read-only list projection for the officer email filter; never stored. */
  receiptDelivery?: ReceiptEmailState;
  privacyEvidence?: {
    noticeVersion: string;
    payableVersion: number;
    basis: "consent" | "notice";
    paragraphs: string[];
    statement: string;
    noticeUrl: string;
    action:
      | "payer_consent"
      | "payer_acknowledgement"
      | "officer_attested_consent"
      | "officer_attested_notice";
  };
  createdAt: string;
  audit: PaymentAudit[];
};

export class PaymentError extends Error {
  constructor(
    message: string,
    public status = 400,
    public readonly code?: "payment_details_unavailable",
  ) {
    super(message);
  }
}
export function demand(condition: unknown, message: string): asserts condition {
  if (!condition) throw new PaymentError(message);
}
function record(value: unknown): Record<string, unknown> {
  demand(value && typeof value === "object" && !Array.isArray(value), "Invalid payment details.");
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number, required = false): string {
  demand(
    typeof value === "string" &&
      value.length <= max &&
      !/[\p{Cc}]/u.test(value.replaceAll("\n", "").replaceAll("\r", "")),
    "Check text fields and their length.",
  );
  const result = value.trim();
  demand(!required || result.length > 0, "Complete all required fields.");
  return result;
}
function integer(value: unknown, min: number, max: number): number {
  demand(
    typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max,
    "Enter a valid amount or quantity.",
  );
  return value;
}
function array(value: unknown, max: number): unknown[] {
  demand(Array.isArray(value) && value.length <= max, "Too many or invalid options.");
  return value;
}
function key(value: unknown): string {
  const result = text(value, 64, true);
  demand(
    /^[a-zA-Z0-9_-]+$/.test(result),
    "Use letters, numbers, hyphens or underscores for field IDs.",
  );
  return result;
}
function unique(values: string[]) {
  demand(new Set(values).size === values.length, "Remove duplicate options or fields.");
}
function bool(value: unknown): boolean {
  demand(typeof value === "boolean", "Invalid checkbox value.");
  return value;
}
function url(value: unknown, image = false): string {
  const result = text(value, 1500);
  if (!result) return "";
  if (image && process.env.NODE_ENV !== "production" && isSandboxPublicMediaUrl(result, "payments"))
    return result;
  demand(/^https:\/\/[^\s]+$/i.test(result), "Images must use an HTTPS URL.");
  let parsed: URL;
  try {
    parsed = new URL(result);
  } catch {
    throw new PaymentError("Enter a valid HTTPS image URL.");
  }
  demand(!parsed.username && !parsed.password, "Image URLs cannot contain credentials.");
  return result;
}
function date(value: unknown): string {
  const result = text(value, 40);
  demand(
    !result || (/Z$|[+-]\d\d:\d\d$/.test(result) && Number.isFinite(Date.parse(result))),
    "Choose a date with a timezone.",
  );
  return result ? new Date(result).toISOString() : "";
}
export function parsePayable(value: unknown): Payable {
  const v = record(value);
  let termId: string | null | undefined;
  if (Object.hasOwn(v, "termId")) {
    demand(
      v.termId === null ||
        (typeof v.termId === "string" &&
          v.termId.length > 0 &&
          v.termId.length <= 200 &&
          v.termId.trim() === v.termId &&
          !/[\p{Cc}\p{Cf}]/u.test(v.termId)),
      "Choose an exact clearance academic term, or explicitly leave it unassigned.",
    );
    termId = v.termId as string | null;
    demand(
      v.councilId === undefined ||
        (termId === null ? v.councilId === null : v.councilId === "fte-ssc"),
      "The clearance term must belong to FTE-SSC.",
    );
  } else {
    demand(v.councilId === undefined, "Choose the clearance term before its council.");
  }
  const slug = text(v.slug, 100, true);
  demand(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !["status", "new", "receipt"].includes(slug),
    "Choose a lowercase URL slug, other than status or new.",
  );
  demand(
    ["draft", "open", "closed", "archived"].includes(String(v.status)),
    "Choose a payable status.",
  );
  demand(
    ["fixed", "variants", "contribution"].includes(String(v.pricing)),
    "Choose a pricing mode.",
  );
  const optionGroups = array(v.optionGroups, 4).map((item) => {
    const g = record(item);
    const values = array(g.values, 16).map((x) => text(x, 60, true));
    demand(values.length, "Each option group needs values.");
    unique(values);
    return { name: text(g.name, 60, true), values };
  });
  unique(optionGroups.map((g) => g.name));
  const variants = array(v.variants, 128).map((item) => {
    const x = record(item);
    const options = array(x.options, 4).map((o) => text(o, 60, true));
    demand(
      options.length === optionGroups.length &&
        options.every((o, i) => optionGroups[i].values.includes(o)),
      "Variant options must match the option groups.",
    );
    return {
      id: key(x.id),
      options,
      priceCents: integer(x.priceCents, 1, 100_000_000),
      stock: x.stock === null ? null : integer(x.stock, 0, 100_000),
    };
  });
  unique(variants.map((x) => x.id));
  unique(variants.map((x) => JSON.stringify(x.options)));
  if (v.pricing === "variants")
    demand(optionGroups.length && variants.length, "Add option groups and variants.");
  const identityFields = array(v.identityFields, 8).flatMap((item) => {
    const f = record(item);
    if (f.key === "section") return [];
    demand(Object.hasOwn(IDENTITY_FIELDS, String(f.key)), "Unknown identity field.");
    return [{ key: f.key as IdentityKey, required: bool(f.required) }];
  });
  unique(identityFields.map((f) => f.key));
  demand(
    ["studentId", "name"].every((k) => identityFields.some((f) => f.key === k && f.required)),
    "Student ID and full name must be required.",
  );
  const extraFields = array(v.extraFields, 12).map((item) => {
    const f = record(item);
    demand(["text", "select", "checkbox"].includes(String(f.type)), "Choose a custom field type.");
    const options = array(f.options, 30).map((x) => text(x, 120, true));
    unique(options);
    if (f.type === "select") demand(options.length, "Select fields need options.");
    return {
      id: key(f.id),
      label: text(f.label, 100, true),
      type: f.type as ExtraField["type"],
      required: bool(f.required),
      options,
    };
  });
  unique(extraFields.map((f) => f.id));
  const methods = array(v.methods, 8).map((item) => {
    const m = record(item);
    demand(["gcash", "maya", "bank", "cash"].includes(String(m.kind)), "Choose a payment method.");
    return {
      id: key(m.id),
      kind: m.kind as PaymentMethod["kind"],
      label: text(m.label, 80, true),
      accountName: text(m.accountName, 160, m.kind !== "cash"),
      accountNumber: text(m.accountNumber, 100, m.kind !== "cash"),
      instructions: text(m.instructions, 1500),
      qrUrl: url(m.qrUrl, true),
    };
  });
  demand(methods.length, "Add a payment method.");
  unique(methods.map((m) => m.id));
  const opensAt = date(v.opensAt),
    closesAt = date(v.closesAt);
  demand(
    !opensAt || !closesAt || opensAt < closesAt,
    "The closing date must follow the opening date.",
  );
  const privacyBasis = v.privacyBasis ?? "consent";
  demand(
    privacyBasis === "consent" || privacyBasis === "notice",
    "Choose a privacy basis / notice action.",
  );
  const privacyApproved = v.privacyApproved === true;
  demand(
    v.status !== "open" || privacyApproved,
    "Confirm the approved collection basis, notice and disposal arrangements before opening.",
  );
  const privacyNoticeUrl = url(v.privacyNoticeUrl ?? "");
  demand(
    v.status !== "open" || privacyNoticeUrl,
    "Link the approved full privacy notice before opening.",
  );
  return {
    ...(termId === undefined
      ? {}
      : { termId, councilId: termId === null ? null : ("fte-ssc" as const) }),
    id: typeof v.id === "string" ? text(v.id, 64) : "",
    version: integer(v.version ?? 0, 0, 1_000_000_000),
    title: text(v.title, 160, true),
    slug,
    description: text(v.description, 5000),
    category: text(v.category, 80, true),
    coverUrl: url(v.coverUrl, true),
    status: v.status as Payable["status"],
    opensAt,
    closesAt,
    pricing: v.pricing as Payable["pricing"],
    priceCents: integer(v.priceCents, v.pricing === "fixed" ? 1 : 0, 100_000_000),
    minimumCents: integer(v.minimumCents, v.pricing === "contribution" ? 1 : 0, 100_000_000),
    optionGroups,
    variants,
    maxQuantity: integer(v.maxQuantity, 1, 100),
    perPayerLimit: integer(v.perPayerLimit, 1, 1000),
    goods: bool(v.goods),
    allowHalfPayment: v.allowHalfPayment === undefined ? false : bool(v.allowHalfPayment),
    identityFields,
    extraFields,
    methods,
    instructions: text(v.instructions, 5000),
    privacyContact: text(v.privacyContact, 500, v.status === "open"),
    retentionNotice: text(v.retentionNotice, 1000, v.status === "open"),
    privacyBasis,
    privacyApproved,
    privacyBasisNotice: text(v.privacyBasisNotice ?? "", 1000, v.status === "open"),
    privacyRecipients: text(v.privacyRecipients ?? "", 1000, v.status === "open"),
    privacyNoticeUrl,
    privacySummary: text(v.privacySummary ?? "", 400),
    verifyWithinDays:
      v.verifyWithinDays === undefined || v.verifyWithinDays === null || v.verifyWithinDays === ""
        ? null
        : integer(v.verifyWithinDays, 1, 60),
  };
}

export function isOpen(p: Payable, now = Date.now()): boolean {
  return (
    p.status === "open" &&
    !p.closedOutAt &&
    (!p.opensAt || now >= Date.parse(p.opensAt)) &&
    (!p.closesAt || now < Date.parse(p.closesAt))
  );
}
export const reserves = (s: PaymentSubmission) =>
  s.paymentStatus === "verified" || s.paymentStatus === "pending";
export const RECEIPT_EMAIL_FILTERS = {
  failed: "Failed",
  sent: "Sent",
  not_requested: "Not requested",
} as const;
export type ReceiptEmailState = "none" | "not_requested" | "sending" | "sent" | "failed";
export type SubmissionFilters = {
  query: string;
  status: string;
  fulfilment: string;
  page: number;
  email?: string;
};
export function receiptEmailState(
  s: Pick<PaymentSubmission, "receiptEmailConsent" | "identity">,
  delivery?: string | null,
): ReceiptEmailState {
  if (!s.receiptEmailConsent || !s.identity.email) return "not_requested";
  return delivery === "sending" || delivery === "sent" || delivery === "failed" ? delivery : "none";
}
export type PaymentSummary = {
  payableId: string;
  submittedCents: number;
  verifiedCents: number;
  pendingCount: number;
  toClaimCount: number;
  claimedCount: number;
};
export function parseSubmissionFilters(params: URLSearchParams): SubmissionFilters {
  const status = params.get("status") ?? "",
    fulfilment = params.get("fulfilment") ?? "";
  demand(!status || Object.hasOwn(PAYMENT_LABELS, status), "Invalid payment status.");
  demand(!fulfilment || Object.hasOwn(FULFILMENT_LABELS, fulfilment), "Invalid fulfilment status.");
  const email = params.get("email") ?? "";
  demand(!email || Object.hasOwn(RECEIPT_EMAIL_FILTERS, email), "Invalid receipt email filter.");
  const page = Number(params.get("page") ?? 1);
  demand(Number.isSafeInteger(page) && page >= 1 && page <= 100000, "Invalid page.");
  return { query: text(params.get("query") ?? "", 160), status, fulfilment, email, page };
}
/**
 * One spelling per receipt. An allowlist, not partial stripping: spacing,
 * punctuation, zero-width and full-width variants of one reference collide.
 * Same order as the SQL index expression so both sides agree exactly.
 */
export function canonicalTransactionReference(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
}
export function filterSubmissions(
  rows: PaymentSubmission[],
  f: Pick<SubmissionFilters, "query" | "status" | "fulfilment">,
) {
  const reference = canonicalTransactionReference(f.query);
  return rows.filter(
    (s) =>
      (!f.status || s.paymentStatus === f.status) &&
      (!f.fulfilment || s.fulfilmentStatus === f.fulfilment) &&
      (`${s.reference} ${s.identity.name ?? ""} ${s.identity.studentId ?? ""} ${s.transactionReference}`
        .toLowerCase()
        .includes(f.query.toLowerCase()) ||
        (!!reference && s.transactionReference.includes(reference))),
  );
}
export function summarizePayments(rows: PaymentSubmission[]): PaymentSummary[] {
  const result = new Map<string, PaymentSummary>();
  for (const s of rows) {
    const summary = result.get(s.payableId) ?? {
      payableId: s.payableId,
      submittedCents: 0,
      verifiedCents: 0,
      pendingCount: 0,
      toClaimCount: 0,
      claimedCount: 0,
    };
    if (["pending", "verified"].includes(s.paymentStatus)) summary.submittedCents += s.totalCents;
    if (s.paymentStatus === "pending") summary.pendingCount++;
    if (s.paymentStatus === "verified") {
      summary.verifiedCents += s.totalCents;
      if (s.goods) {
        if (s.fulfilmentStatus === "claimed") summary.claimedCount++;
        else summary.toClaimCount++;
      }
    }
    result.set(s.payableId, summary);
  }
  return [...result.values()];
}
export function normalizeStudentId(value: string): string {
  return readStudentId(value) ?? value.trim().toUpperCase();
}

export function parsePaymentReference(value: string): string | null {
  const reference = value.trim().toUpperCase();
  const compact = reference.replaceAll("-", "");
  if (/^PAY[0-9A-HJKMNP-TV-Z]{8}$/.test(compact))
    return `PAY-${compact.slice(3, 7)}-${compact.slice(7)}`;
  return /^PAY-(?:[A-F0-9]{6}-){3}[A-F0-9]{6}$/.test(reference) ? reference : null;
}

export const CLIENT_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const DEFAULT_PRIVACY_SUMMARY =
  "We use your details and receipt only to check this payment and contact you about it. Council officers see them; the public doesn't.";
export function privacySummary(p: Payable): string {
  return p.privacySummary?.trim() || DEFAULT_PRIVACY_SUMMARY;
}
export function prepareSubmission(
  p: Payable,
  input: unknown,
  existing: PaymentSubmission[],
  manual = false,
  now = Date.now(),
): Omit<PaymentSubmission, "id" | "reference" | "proofPath" | "audit"> {
  if (!isOpen(p, now))
    throw new PaymentError(
      "This payable is not open for submissions.",
      400,
      "payment_details_unavailable",
    );
  const v = record(input);
  if (v.payableVersion !== undefined && v.payableVersion !== p.version)
    throw new PaymentError(
      "This payable or privacy notice changed. Reload and review it before submitting.",
      409,
      "payment_details_unavailable",
    );
  demand(!v.website, "Submission could not be accepted.");
  demand(
    v.consent === true,
    p.privacyBasis === "notice"
      ? "Please acknowledge the payment privacy notice."
      : "Please consent to payment-record processing.",
  );
  const rawIdentity = record(v.identity);
  const identity: PaymentSubmission["identity"] = {};
  for (const f of p.identityFields) {
    if (!Object.hasOwn(IDENTITY_FIELDS, f.key)) continue;
    const typed = text(rawIdentity[f.key] ?? "", f.key === "studentId" ? 40 : 160, f.required);
    const val = f.key === "studentId" ? normalizeStudentId(typed) : typed;
    if (f.key === "studentId") demand(/^[A-Z0-9-]+$/.test(val), "Enter a valid student ID.");
    if (f.key === "email" && val)
      demand(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), "Enter a valid email.");
    if (f.key === "mobile" && val)
      demand(/^\+?[\d ()-]{7,24}$/.test(val), "Enter a valid mobile number.");
    identity[f.key] = val;
  }
  const rawExtras = record(v.extras ?? {});
  const extras: PaymentSubmission["extras"] = {};
  for (const f of p.extraFields) {
    if (f.type === "checkbox") {
      extras[f.id] = rawExtras[f.id] === true;
      demand(!f.required || extras[f.id], `Complete ${f.label}.`);
    } else {
      const val = text(rawExtras[f.id] ?? "", 500, f.required);
      demand(f.type !== "select" || !val || f.options.includes(val), `Choose a valid ${f.label}.`);
      extras[f.id] = val;
    }
  }
  const lines = array(v.lines, 20).map((item): PaymentLine => {
    const line = record(item);
    const quantity = integer(line.quantity, 1, p.maxQuantity);
    const variant =
      p.pricing === "variants" ? p.variants.find((x) => x.id === line.variantId) : null;
    demand(p.pricing !== "variants" || variant, "Unknown variant. Choose an available option.");
    if (p.pricing === "contribution")
      demand(
        typeof line.unitCents === "number" && line.unitCents >= p.minimumCents,
        `Minimum contribution is ${money(p.minimumCents)} per item.`,
      );
    const unitCents = variant
      ? variant.priceCents
      : p.pricing === "contribution"
        ? integer(line.unitCents, p.minimumCents, 100_000_000)
        : p.priceCents;
    return {
      variantId: variant?.id ?? "base",
      label: variant ? `${p.title} · ${variant.options.join(" / ")}` : p.title,
      quantity,
      unitCents,
      totalCents: unitCents * quantity,
    };
  });
  demand(lines.length, "Choose at least one item.");
  unique(lines.map((l) => l.variantId));
  const quantity = lines.reduce((sum, l) => sum + l.quantity, 0);
  demand(quantity <= p.maxQuantity, "Quantity exceeds the per-order limit.");
  demand(
    manual ||
      !existing.some(
        (s) =>
          s.payableId === p.id &&
          s.paymentStatus === "pending" &&
          normalizeStudentId(s.identity.studentId ?? "") === identity.studentId,
      ),
    "This student already has a pending submission for this payable. Check /pay/status with your council PAY code, or contact the council before submitting again.",
  );
  assertReservationAvailable(p, { identity, lines, quantity }, existing);
  const method = p.methods.find((m) => m.id === v.methodId);
  demand(method, "Choose an available payment method.");
  demand(
    manual ? method.kind === "cash" : method.kind !== "cash",
    "Cash is recorded by an officer at the council office.",
  );
  const transactionReference = canonicalTransactionReference(
    text(v.transactionReference, 100, true),
  );
  demand(transactionReference, "Enter the transaction reference.");
  demand(
    v.paymentPlan === undefined || v.paymentPlan === "full" || v.paymentPlan === "half",
    "Choose full or half payment.",
  );
  const paymentPlan: PaymentPlan = v.paymentPlan ?? "full";
  if (paymentPlan === "half") {
    demand(
      p.allowHalfPayment === true,
      "Half payment is not enabled for this payable. Pay the full amount.",
    );
  }
  const fullTotalCents = lines.reduce((n, l) => n + l.totalCents, 0);
  demand(fullTotalCents <= 100_000_000, "Order total exceeds the supported limit.");
  const totalCents = paymentPlan === "half" ? halfPaymentCents(fullTotalCents) : fullTotalCents;
  demand(totalCents <= 100_000_000, "Order total exceeds the supported limit.");
  demand(
    typeof v.paidCents === "number" && v.paidCents >= totalCents,
    `Amount paid must cover ${money(totalCents)}.`,
  );
  const paidCents = integer(v.paidCents, totalCents, 100_000_000);
  demand(
    !existing.some(
      (s) =>
        s.paymentStatus !== "rejected" &&
        s.paymentStatus !== "cancelled" &&
        s.method.kind === method.kind &&
        s.method.accountNumber === method.accountNumber &&
        s.transactionReference === transactionReference,
    ),
    DUPLICATE_TRANSACTION_MESSAGE,
  );
  const at = new Date(now).toISOString();
  return {
    payableId: p.id,
    payableTitle: p.title,
    payableVersion: p.version,
    version: 1,
    identity,
    extras,
    lines,
    quantity,
    totalCents,
    paidCents,
    paymentPlan,
    ...(paymentPlan === "half" ? { fullTotalCents } : {}),
    method: { ...method },
    transactionReference,
    paymentStatus: manual ? "verified" : "pending",
    fulfilmentStatus: "not_released",
    goods: p.goods,
    consentAt: at,
    ...(typeof v.clientKey === "string" && CLIENT_KEY.test(v.clientKey)
      ? { clientKey: v.clientKey }
      : {}),
    receiptEmailConsent:
      !!identity.email &&
      (manual
        ? v.receiptEmailConsent === true
        : p.identityFields.some((f) => f.key === "email" && f.required)),
    privacyEvidence: {
      noticeVersion: "payment-notice-r4",
      payableVersion: p.version,
      basis: p.privacyBasis ?? "consent",
      ...paymentPrivacyNotice(p, manual),
      noticeUrl: p.privacyNoticeUrl ?? "",
      action: manual
        ? p.privacyBasis === "notice"
          ? "officer_attested_notice"
          : "officer_attested_consent"
        : p.privacyBasis === "notice"
          ? "payer_acknowledgement"
          : "payer_consent",
    },
    createdAt: at,
  };
}

export function assertReservationAvailable(
  p: Payable,
  candidate: Pick<PaymentSubmission, "identity" | "lines" | "quantity">,
  existing: PaymentSubmission[],
) {
  const { identity, lines, quantity } = candidate;
  const active = existing.filter((s) => s.payableId === p.id && reserves(s));
  demand(
    active
      .filter((s) => normalizeStudentId(s.identity.studentId ?? "") === identity.studentId)
      .reduce((n, s) => n + s.quantity, quantity) <= p.perPayerLimit,
    "This student has reached the payable's quantity limit.",
  );
  for (const line of lines) {
    const variant = p.variants.find((x) => x.id === line.variantId);
    demand(
      p.pricing !== "variants" || variant,
      "This variant is no longer available; reconcile with an officer.",
    );
    if (p.pricing === "variants" && variant?.stock !== null && variant?.stock !== undefined) {
      const reserved = active
        .flatMap((s) => s.lines)
        .filter((l) => l.variantId === line.variantId)
        .reduce((n, l) => n + l.quantity, 0);
      demand(
        reserved + line.quantity <= variant.stock,
        "There is not enough stock for your selected option and quantity. If you have already paid, contact the council with your transaction reference and proof before submitting again.",
      );
    }
  }
}

export function transitionSubmission(
  s: PaymentSubmission,
  input: unknown,
  actor: string,
  now = Date.now(),
): PaymentSubmission {
  const v = record(input);
  demand(v.version === s.version, "This submission changed. Refresh before trying again.");
  const action = text(v.action, 30, true);
  const reason = text(v.reason ?? "", 1000);
  let paymentStatus = s.paymentStatus,
    fulfilmentStatus = s.fulfilmentStatus;
  if (["verified", "rejected", "cancelled", "refunded"].includes(action)) {
    const allowed: Record<PaymentStatus, string[]> = {
      pending: ["verified", "rejected", "cancelled"],
      verified: ["cancelled", "refunded"],
      rejected: [],
      cancelled: [],
      refunded: [],
    };
    demand(allowed[s.paymentStatus].includes(action), "This payment transition is not allowed.");
    if (action !== "verified")
      demand(reason.length >= 5, "Give a reason of at least 5 characters.");
    demand(
      s.fulfilmentStatus !== "claimed",
      "Claimed goods need officer reconciliation before cancellation or refund.",
    );
    paymentStatus = action as PaymentStatus;
    if (action !== "verified") fulfilmentStatus = "not_released";
  } else {
    demand(
      s.goods && s.paymentStatus === "verified",
      "Verify this goods payment before fulfilment.",
    );
    demand(
      (s.fulfilmentStatus === "not_released" && action === "ready") ||
        (s.fulfilmentStatus === "ready" && action === "claimed"),
      "Follow the release order: ready to claim, then claimed.",
    );
    fulfilmentStatus = action as FulfilmentStatus;
  }
  return {
    ...s,
    version: s.version + 1,
    paymentStatus,
    fulfilmentStatus,
    audit: [...s.audit, { actor, at: new Date(now).toISOString(), action, reason }],
  };
}

// Leave room for multipart framing and form fields below the platform body cap.
export const MAX_PROOF_BYTES = 4 * 1024 * 1024;
export const DUPLICATE_TRANSACTION_MESSAGE =
  "This transaction reference is already recorded. Do not send another payment. Contact the council with the reference and proof so an officer can check the record.";
export function validateProof(type: string, bytes: Uint8Array): string {
  demand(
    bytes.length > 0 && bytes.length <= MAX_PROOF_BYTES,
    "Proof must be no larger than 4 MiB.",
  );
  const starts = (sig: number[]) => sig.every((n, i) => bytes[i] === n);
  if (type === "image/png" && starts([137, 80, 78, 71, 13, 10, 26, 10])) return "png";
  if (type === "image/jpeg" && starts([255, 216, 255])) return "jpg";
  if (type === "image/webp" && isWebpFile(bytes)) return "webp";
  if (type === "application/pdf" && starts([37, 80, 68, 70, 45])) return "pdf";
  throw new PaymentError("Upload a PNG, JPEG, WebP or PDF proof with a matching file type.");
}
export const PROOF_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
} as const;
export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  pending: "Pending verification",
  verified: "Verified",
  rejected: "Rejected",
  cancelled: "Cancelled",
  refunded: "Refunded",
};
export const PAYABLE_LABELS: Record<Payable["status"], string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed",
  archived: "Archived",
};
export const METHOD_LABELS: Record<PaymentMethod["kind"], string> = {
  cash: "Cash",
  gcash: "GCash",
  maya: "Maya",
  bank: "Bank transfer",
};
export const FULFILMENT_LABELS: Record<FulfilmentStatus, string> = {
  not_released: "Not yet released",
  ready: "Ready to claim",
  claimed: "Claimed",
};
export function paymentPrivacyNotice(p: Payable, cash = false) {
  return {
    paragraphs: [
      "The FTE-SSC council uses the identity details, selections, amount, transaction reference and payment proof collected here to record and manually verify this collection and, where applicable, release goods. Required fields are marked; contact the council for assistance if you cannot provide them.",
      p.privacyBasisNotice ?? "",
      `Authorized collection officers and the recipients / service providers named here process these records: ${p.privacyRecipients ?? "Contact the council for its full privacy notice."}`,
      p.privacyContact,
      `Retention: ${p.retentionNotice}`,
      "Under the Philippine Data Privacy Act (RA 10173), contact the published privacy channel for access, correction, objection, applicable deletion or portability, and withdrawal where consent applies. The full notice explains limits and how to complain to the National Privacy Commission. Keep your reference code private.",
    ],
    statement: cash
      ? p.privacyBasis === "notice"
        ? "The payer has read or received this privacy notice; I attest to its delivery for this cash payment."
        : "The payer has read or received this notice and personally consented; I attest to that consent for this cash payment."
      : p.privacyBasis === "notice"
        ? "I have read or received the privacy notice for this payment."
        : "I have read this notice and consent to processing my data for this payment.",
  };
}
export function publicSubmission(s: PaymentSubmission, p?: Payable | null) {
  const mask = (value: string) => `${Array.from(value)[0] ?? ""}***`;
  return {
    reference: s.reference,
    payableTitle: s.payableTitle,
    name: mask(s.identity.name ?? ""),
    studentId: mask(s.identity.studentId ?? ""),
    paymentStatus: PAYMENT_LABELS[s.paymentStatus],
    fulfilmentStatus: s.goods ? FULFILMENT_LABELS[s.fulfilmentStatus] : null,
    totalCents: s.totalCents,
    paymentPlan: s.paymentPlan ?? ("full" as PaymentPlan),
    fullTotalCents: s.paymentPlan === "half" ? (s.fullTotalCents ?? null) : null,
    createdAt: s.createdAt,
    verifyWithinDays: p?.verifyWithinDays ?? null,
    councilContact:
      p?.privacyContact ||
      s.privacyEvidence?.paragraphs[3] ||
      "Contact the council office for assistance.",
    reason:
      s.paymentStatus === "rejected"
        ? "Please contact the council for correction instructions."
        : null,
  };
}
/** Submit response: the public projection plus the masked receipt delivery address. */
export function submissionConfirmation(s: PaymentSubmission, p?: Payable | null) {
  const [user = "", domain = ""] = (s.identity.email ?? "").split("@");
  return {
    ...publicSubmission(s, p),
    receiptEmail:
      s.receiptEmailConsent && user && domain ? `${Array.from(user)[0]}•••@${domain}` : null,
  };
}
export function halfPaymentCents(fullCents: number): number {
  return Math.ceil(fullCents / 2);
}
export { money };
export function pesosToCents(value: string): number {
  demand(/^\d+(?:\.\d{1,2})?$/.test(value), "Enter pesos with at most two decimal places.");
  const [whole, fraction = ""] = value.split(".");
  return integer(Number(whole) * 100 + Number(fraction.padEnd(2, "0")), 0, 100_000_000);
}
export const paymentCsvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^[\s]*[=+@-]/, "'$&")
    .replaceAll('"', '""')}"`;
export function submissionsCsv(submissions: PaymentSubmission[]): string {
  const rows = [
    [
      "Reference",
      "Student ID",
      "Name",
      "Program",
      "Year",
      "Payable",
      "Items",
      "Order value PHP",
      "Reported / recorded amount PHP",
      "Method label",
      "Method kind",
      "Method ID",
      "Receipt / transaction",
      "Payment status",
      "Fulfilment",
      "Submitted at UTC",
      "Verified at UTC",
      "Verified by",
      "Last action",
      "Last action at UTC",
      "Last action by",
      "Last action reason",
    ],
  ];
  for (const s of submissions) {
    const verified = s.audit.findLast(
      (e) => e.action === "verified" || e.action === "cash_recorded",
    );
    const last = s.audit.at(-1);
    rows.push([
      s.reference,
      s.identity.studentId ?? "",
      s.identity.name ?? "",
      s.identity.program ?? "",
      s.identity.year ?? "",
      s.payableTitle,
      s.lines.map((l) => `${l.label} ×${l.quantity}`).join("; "),
      (s.totalCents / 100).toFixed(2),
      (s.paidCents / 100).toFixed(2),
      s.method.label,
      s.method.kind,
      s.method.id,
      s.transactionReference,
      PAYMENT_LABELS[s.paymentStatus],
      s.goods ? FULFILMENT_LABELS[s.fulfilmentStatus] : "",
      s.createdAt,
      verified?.at ?? "",
      verified?.actor ?? "",
      last?.action ?? "",
      last?.at ?? "",
      last?.actor ?? "",
      last?.reason ?? "",
    ]);
  }
  return "\uFEFF" + rows.map((row) => row.map(paymentCsvCell).join(",")).join("\r\n");
}
