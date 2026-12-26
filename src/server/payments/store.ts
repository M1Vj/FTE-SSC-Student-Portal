import "server-only";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { hasAnySupabaseConfiguration, getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import type { AdminTerm } from "@/domain/terms";
import { paymentFixtures } from "@/domain/payments-fixture";
import { markPayablesReadFailure, upstreamPayablesFailure } from "./read-diagnostics";
import {
  IDENTITY_FIELDS,
  PaymentError,
  PROOF_TYPES,
  DUPLICATE_TRANSACTION_MESSAGE,
  demand,
  parsePayable,
  prepareSubmission,
  transitionSubmission,
  normalizeStudentId,
  parsePaymentReference,
  canonicalTransactionReference,
  receiptEmailState,
  CLIENT_KEY,
  filterSubmissions,
  summarizePayments,
  assertReservationAvailable,
  reserves,
  type SubmissionFilters,
  type PaymentSummary,
  type Payable,
  type PaymentSubmission,
} from "@/domain/payments";

type Sandbox = {
  payables: Payable[];
  submissions: PaymentSubmission[];
  proofs: Map<string, { type: string; bytes: Uint8Array }>;
  payableMediaHistory?: Map<string, Set<string>>;
};
type PaymentGlobal = typeof globalThis & { __ftePaymentsSandbox?: Sandbox };
function sandbox(): Sandbox {
  const g = globalThis as PaymentGlobal;
  return (g.__ftePaymentsSandbox ??= {
    payables: paymentFixtures(),
    submissions: [],
    proofs: new Map(),
  });
}
const copy = <T>(value: T): T => structuredClone(value);

export function payableMediaPaths(payable: Payable): string[] {
  return [payable.coverUrl, ...payable.methods.map((method) => method.qrUrl)].filter(Boolean);
}

export function sandboxPayableCategories(): string[] {
  return sandbox().payables.map(({ category }) => category);
}
export function paymentReference(): string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  // Five random bytes encode exactly 40 bits in eight Crockford base32 digits.
  let bits = BigInt(`0x${randomBytes(5).toString("hex")}`),
    code = "";
  for (let i = 0; i < 8; i++) {
    code = alphabet[Number(bits & 31n)] + code;
    bits >>= 5n;
  }
  return `PAY-${code.slice(0, 4)}-${code.slice(4)}`;
}
class ReferenceCollision extends Error {}
export function paymentBackend(): { mode: "sandbox" } | { mode: "live"; url: string; key: string } {
  const env = getSupabaseEnv(),
    key = readServiceRoleKey();
  if (env && key) return { mode: "live", url: env.url.replace(/\/+$/, ""), key };
  if (process.env.NODE_ENV === "development" && !hasAnySupabaseConfiguration())
    return { mode: "sandbox" };
  throw markPayablesReadFailure(
    new PaymentError("Payments are unavailable. Please contact the council.", 503),
    { reason: "config_missing" },
  );
}

async function remote<T>(path: string, init: RequestInit = {}, diagnoseRead = false): Promise<T> {
  const backend = paymentBackend();
  if (backend.mode !== "live") throw new PaymentError("Payments are unavailable.", 503);
  const response = await fetch(`${backend.url}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: backend.key,
      Authorization: `Bearer ${backend.key}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  }).catch((error: unknown) => {
    if (diagnoseRead) markPayablesReadFailure(error, { reason: "transport" });
    throw error;
  });
  if (!response.ok) {
    const failure = diagnoseRead ? await upstreamPayablesFailure(response.clone()) : undefined;
    const failed = (error: PaymentError) =>
      failure ? markPayablesReadFailure(error, failure) : error;
    if (response.status === 409 && path === "rpc/council_payment_submit") {
      const error = await response
        .clone()
        .json()
        .catch(() => null);
      if (
        error?.code === "23505" &&
        String(error.message).includes('"council_payment_transaction_in_use"')
      )
        throw new PaymentError(DUPLICATE_TRANSACTION_MESSAGE, 409);
      if (
        error?.code === "23505" &&
        String(error.message).includes('"council_payment_one_pending"')
      )
        throw new PaymentError(
          "This student already has a pending submission for this payable. Check /pay/status with your council PAY code, or contact the council before submitting again.",
          409,
        );
    }
    if (response.status === 409 && path === "rpc/council_payment_submit") {
      const error = await response.json().catch(() => null);
      if (
        error?.code === "23505" &&
        typeof error.message === "string" &&
        error.message.includes('"council_payment_submissions_reference_key"')
      )
        throw new ReferenceCollision();
    }
    // Never expose PostgREST errors: they may contain personal values or SQL details.
    if (
      [400, 409].includes(response.status) &&
      path.startsWith("rpc/") &&
      path !== "rpc/council_payment_submit"
    )
      throw new PaymentError(
        "This record changed or the collection is closed. Reload the page before trying again.",
        409,
      );
    if (response.status === 409)
      throw failed(
        new PaymentError(
          "We could not accept this submission because a record or reference conflicts. Check payment status if you have a council PAY code. Otherwise, contact the council with your transaction reference and proof before trying again.",
          409,
        ),
      );
    if (response.status === 400)
      throw failed(
        new PaymentError(
          "We could not accept this submission. The collection details, available stock or student limit may have changed. Reload to check the details. If you already paid, contact the council with your transaction reference and proof before submitting again.",
          409,
        ),
      );
    throw failed(new PaymentError("Payments could not be saved. Please try again later.", 503));
  }
  return response.status === 204
    ? (undefined as T)
    : ((await response.json().catch((error: unknown) => {
        if (diagnoseRead) markPayablesReadFailure(error, { reason: "malformed" });
        throw error;
      })) as T);
}
function stripRemovedIdentityFields(payable: Payable): Payable {
  if (
    !Array.isArray(payable.identityFields) ||
    payable.identityFields.every((f) => Object.hasOwn(IDENTITY_FIELDS, f.key))
  )
    return payable;
  return {
    ...payable,
    identityFields: payable.identityFields.filter((f) => Object.hasOwn(IDENTITY_FIELDS, f.key)),
  };
}
export async function listPayables(): Promise<Payable[]> {
  if (paymentBackend().mode === "sandbox")
    return copy(sandbox().payables).map(stripRemovedIdentityFields);
  const result: Payable[] = [];
  for (let offset = 0; ; offset += 500) {
    const rows = await remote<{ config: Payable }[]>(
      `council_payables?select=config&order=created_at.desc,id.desc&limit=500&offset=${offset}`,
      {},
      true,
    );
    result.push(...rows.map((r) => stripRemovedIdentityFields(r.config)));
    if (rows.length < 500) return result;
  }
}
export async function getPayable(idOrSlug: string, bySlug = false): Promise<Payable | null> {
  if (paymentBackend().mode === "sandbox") {
    const found = sandbox().payables.find((p) => (bySlug ? p.slug : p.id) === idOrSlug);
    return found ? stripRemovedIdentityFields(copy(found)) : null;
  }
  const field = bySlug ? "slug" : "id";
  const rows = await remote<{ config: Payable }[]>(
    `council_payables?select=config&${field}=eq.${encodeURIComponent(idOrSlug)}&limit=1`,
  );
  return rows[0]?.config ? stripRemovedIdentityFields(rows[0].config) : null;
}

export async function remainingVariantStock(payable: Payable): Promise<Record<string, number>> {
  const stock: Record<string, number> = Object.fromEntries(
    payable.variants
      .filter((variant) => variant.stock !== null)
      .map(({ id, stock }) => [id, stock!]),
  );
  if (payable.pricing !== "variants" || !Object.keys(stock).length) return stock;
  const debit = (lines: PaymentSubmission["lines"]) => {
    for (const { variantId, quantity } of lines) {
      if (Object.hasOwn(stock, variantId))
        stock[variantId] = Math.max(0, stock[variantId] - quantity);
    }
  };
  if (paymentBackend().mode === "sandbox") {
    for (const submission of sandbox().submissions) {
      if (submission.payableId === payable.id && reserves(submission)) debit(submission.lines);
    }
    return stock;
  }
  for (let offset = 0; ; offset += 500) {
    const rows = await remote<{ lines: PaymentSubmission["lines"] }[]>(
      `council_payment_submissions?select=lines:data->lines&payable_id=eq.${encodeURIComponent(payable.id)}&payment_status=in.(pending,verified)&order=created_at.asc,id.asc&limit=500&offset=${offset}`,
    );
    for (const { lines } of rows) debit(lines);
    if (rows.length < 500) return stock;
  }
}
export async function listSubmissions(
  payableId?: string,
  filters?: SubmissionFilters,
): Promise<PaymentSubmission[]> {
  if (filters) {
    demand(payableId, "Choose a payable to export filtered submissions.");
    const rows: PaymentSubmission[] = [];
    for (let page = 1; ; page++) {
      const result = await submissionPage(payableId, { ...filters, page });
      rows.push(...result.submissions);
      if (result.submissions.length < 50 || rows.length >= result.total) return rows;
    }
  }
  if (paymentBackend().mode === "sandbox")
    return copy(sandbox().submissions.filter((s) => !payableId || s.payableId === payableId));
  // Explicit pagination avoids Supabase's default 1000-row truncation in exports and totals.
  const rows: PaymentSubmission[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await remote<{ data: PaymentSubmission }[]>(
      `council_payment_submissions?select=data&order=created_at.asc,id.asc&limit=500&offset=${offset}${payableId ? `&payable_id=eq.${encodeURIComponent(payableId)}` : ""}`,
    );
    rows.push(...page.map((r) => r.data));
    if (page.length < 500) return rows;
  }
}
export async function submissionPage(
  payableId: string,
  filters: SubmissionFilters,
): Promise<{ submissions: PaymentSubmission[]; total: number }> {
  if (paymentBackend().mode === "sandbox") {
    // Lazy: the upgrade adapter imports this module.
    const { upgradeSandbox } = await import("./upgrade-store");
    const deliveries = upgradeSandbox().deliveries;
    const rows = filterSubmissions(
      sandbox().submissions.filter((s) => s.payableId === payableId),
      filters,
    )
      .map((s) => ({ ...s, receiptDelivery: receiptEmailState(s, deliveries.get(s.id)?.status) }))
      .filter((s) => !filters.email || s.receiptDelivery === filters.email)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    return copy({
      submissions: rows.slice((filters.page - 1) * 50, filters.page * 50),
      total: rows.length,
    });
  }
  return remote("rpc/council_payment_submission_page", {
    method: "POST",
    body: JSON.stringify({
      p_payable_id: payableId,
      p_query: filters.query,
      p_status: filters.status,
      p_fulfilment: filters.fulfilment,
      p_email: filters.email ?? "",
      p_offset: (filters.page - 1) * 50,
      p_limit: 50,
    }),
  });
}
/** Behind the Payments grant. Return just one review destination, never a submission. */
export async function pendingPaymentForTerm(term: Pick<AdminTerm, "id" | "startsOn" | "endsOn">) {
  const start = Date.parse(`${term.startsOn}T00:00:00+08:00`);
  const end = Date.parse(`${term.endsOn}T00:00:00+08:00`) + 86_400_000;
  const local = paymentBackend().mode === "sandbox";

  // An explicit association covers the whole payable. Only unassigned payables
  // use the submission window, and the dashboard labels that distinction.
  for (const unassigned of [false, true]) {
    let payableId: string;
    if (local) {
      const { payables, submissions } = sandbox();
      const pending = new Set<string>();
      for (const submission of submissions) {
        if (submission.paymentStatus !== "pending") continue;
        if (unassigned) {
          const at = Date.parse(submission.createdAt);
          if (!(start <= at && at < end)) continue;
        }
        pending.add(submission.payableId);
      }
      const payable = payables
        .filter(
          (p) =>
            pending.has(p.id) &&
            (unassigned
              ? p.termId == null && p.councilId == null
              : p.termId === term.id && p.councilId === "fte-ssc"),
        )
        .sort((a, b) => a.id.localeCompare(b.id))[0];
      if (!payable) continue;
      payableId = payable.id;
    } else {
      const scope = unassigned
        ? "config->>termId=is.null&config->>councilId=is.null" +
          `&council_payment_submissions.created_at=gte.${new Date(start).toISOString()}` +
          `&council_payment_submissions.created_at=lt.${new Date(end).toISOString()}`
        : `config->>termId=eq.${encodeURIComponent(term.id)}&config->>councilId=eq.fte-ssc`;
      const rows = await remote<{ id: string }[]>(
        "council_payables?select=id,council_payment_submissions!inner()" +
          `&council_payment_submissions.payment_status=eq.pending&${scope}&order=id.asc&limit=1`,
      );
      if (!Array.isArray(rows)) throw new Error("Payments unavailable.");
      if (!rows.length) continue;
      payableId = rows[0].id;
    }
    if (
      typeof payableId !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(payableId)
    )
      throw new Error("Invalid payable ID.");
    return { payableId, unassigned };
  }
  return null;
}

export async function paymentSummaries(payableId?: string): Promise<PaymentSummary[]> {
  if (paymentBackend().mode === "sandbox")
    return summarizePayments(
      sandbox().submissions.filter((s) => !payableId || s.payableId === payableId),
    );
  return remote("rpc/council_payment_summaries", {
    method: "POST",
    body: JSON.stringify({ p_payable_id: payableId ?? null }),
  });
}
export async function consumePublicPaymentRate(namespace: string, key: string): Promise<boolean> {
  const backend = paymentBackend();
  if (backend.mode !== "live")
    throw new PaymentError("Shared payment limits are unavailable.", 503);
  // No raw IP address is stored. A per-minute HMAC also prevents cross-window linkage.
  const window = Math.floor(Date.now() / 60000);
  const client = createHmac("sha256", backend.key).update(`${window}:${key}`).digest("hex");
  return remote("rpc/council_payment_rate", {
    method: "POST",
    body: JSON.stringify({ p_namespace: namespace, p_client: client }),
  });
}
export async function getSubmission(id: string): Promise<PaymentSubmission | null> {
  if (paymentBackend().mode === "sandbox")
    return copy(sandbox().submissions.find((s) => s.id === id) ?? null);
  const rows = await remote<{ data: PaymentSubmission }[]>(
    `council_payment_submissions?select=data&id=eq.${encodeURIComponent(id)}&limit=1`,
  );
  return rows[0]?.data ?? null;
}
/**
 * Recovers a submission whose response was lost. All three proofs must match:
 * the browser-only client key, the student ID and the provider reference.
 */
export async function findRecoverableSubmission(
  payableId: string,
  clientKey: string,
  studentId: string,
  transactionReference: string,
): Promise<PaymentSubmission | null> {
  if (!CLIENT_KEY.test(clientKey)) return null;
  studentId = normalizeStudentId(studentId);
  transactionReference = canonicalTransactionReference(transactionReference);
  if (!studentId || !transactionReference) return null;
  if (paymentBackend().mode === "sandbox")
    return copy(
      sandbox().submissions.find(
        (s) =>
          s.payableId === payableId &&
          s.clientKey === clientKey &&
          s.identity.studentId === studentId &&
          s.transactionReference === transactionReference,
      ) ?? null,
    );
  const rows = await remote<{ data: PaymentSubmission }[]>(
    `council_payment_submissions?select=data&payable_id=eq.${encodeURIComponent(payableId)}&student_id=eq.${encodeURIComponent(studentId)}&transaction_reference=eq.${encodeURIComponent(transactionReference)}&data->>clientKey=eq.${clientKey}&limit=1`,
  );
  return rows[0]?.data ?? null;
}
export async function lookupSubmission(
  reference: string,
  studentId: string,
): Promise<PaymentSubmission | null> {
  const code = parsePaymentReference(reference);
  studentId = normalizeStudentId(studentId);
  if (!code || !/^[A-Z0-9-]{1,40}$/.test(studentId)) return null;
  if (paymentBackend().mode === "sandbox")
    return copy(
      sandbox().submissions.find(
        (s) => s.reference === code && s.identity.studentId === studentId,
      ) ?? null,
    );
  const rows = await remote<{ data: PaymentSubmission }[]>(
    `council_payment_submissions?select=data&reference=eq.${code}&student_id=eq.${encodeURIComponent(studentId)}&limit=1`,
  );
  return rows[0]?.data ?? null;
}
export async function savePayable(value: unknown, actor: string): Promise<Payable> {
  const parsed = parsePayable(value);
  demand(!parsed.id || /^[0-9a-f-]{36}$/.test(parsed.id), "Invalid payable ID.");
  const p = { ...parsed, id: parsed.id || randomUUID(), version: parsed.version + 1 };
  const mappingConfirmed =
    !!value &&
    typeof value === "object" &&
    (value as Record<string, unknown>).clearanceTermMappingConfirmed === true;
  if (paymentBackend().mode === "sandbox") {
    const state = sandbox(),
      old = state.payables.find((x) => x.id === p.id);
    demand(!old?.closedOutAt, "This collection is closed. Use an audited submission correction.");
    demand(
      parsed.id ? old?.version === parsed.version : parsed.version === 0,
      "This payable changed. Refresh before editing.",
    );
    demand(
      !state.payables.some((x) => x.slug === p.slug && x.id !== p.id),
      "That slug is already in use.",
    );
    if (parsed.termId === undefined && old) {
      if (Object.hasOwn(old, "termId")) p.termId = old.termId;
      if (Object.hasOwn(old, "councilId")) p.councilId = old.councilId;
    }
    const mappingChanged =
      (p.termId ?? null) !== (old?.termId ?? null) ||
      (p.councilId ?? null) !== (old?.councilId ?? null);
    if (mappingChanged) {
      demand(mappingConfirmed, "Explicitly confirm this payable's clearance term association.");
      if (p.termId) {
        const { listPayableClearanceTerms } = await import("./clearance-terms");
        const terms = await listPayableClearanceTerms();
        demand(
          terms.some((term) => term.id === p.termId),
          "Choose an existing FTE-SSC term.",
        );
        // Term lookup may yield. Recheck the original version before replacing state.
        demand(
          parsed.id
            ? state.payables.find((item) => item.id === p.id)?.version === parsed.version
            : !state.payables.some((item) => item.id === p.id),
          "This payable changed. Refresh before editing.",
        );
        demand(
          !state.payables.find((item) => item.id === p.id)?.closedOutAt,
          "This collection is closed. Use an audited submission correction.",
        );
        demand(
          !state.payables.some((item) => item.slug === p.slug && item.id !== p.id),
          "That slug is already in use.",
        );
      }
    }
    if (old) {
      const paths = payableMediaPaths(old);
      if (paths.length) {
        const history = (state.payableMediaHistory ??= new Map());
        history.set(p.id, new Set([...(history.get(p.id) ?? []), ...paths]));
      }
      state.payables[state.payables.indexOf(old)] = copy(p);
    } else state.payables.push(copy(p));
    return copy(p);
  }
  return remote<Payable>("rpc/council_payment_save_payable", {
    method: "POST",
    body: JSON.stringify({
      p_config: {
        ...p,
        ...(parsed.termId !== undefined ? { clearanceTermMappingConfirmed: mappingConfirmed } : {}),
      },
      p_expected_version: parsed.version,
      p_actor: actor,
    }),
  });
}
export async function submitPayment(
  payableId: string,
  input: unknown,
  proofPath: string,
  actor?: string,
): Promise<PaymentSubmission> {
  const p = await getPayable(payableId);
  if (!p) throw new PaymentError("Payable not found.", 404);
  const local = paymentBackend().mode === "sandbox";
  // The live RPC enforces concurrent limits under a payable row lock. The local
  // branch performs validation and mutation synchronously after the final await.
  const current = local ? sandbox().payables.find((payable) => payable.id === payableId) : p;
  if (!current || current.version !== p.version)
    throw new PaymentError(
      "This payable changed. Refresh before paying.",
      409,
      "payment_details_unavailable",
    );
  const data = prepareSubmission(current, input, local ? sandbox().submissions : [], !!actor);
  demand(actor || proofPath, "Upload your payment proof.");
  const s: PaymentSubmission = {
    ...data,
    id: randomUUID(),
    reference: paymentReference(),
    proofPath,
    audit: [
      {
        actor: actor ?? "payer",
        at: data.createdAt,
        action: actor ? "cash_recorded" : "submitted",
        reason: "",
      },
    ],
  };
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) s.reference = paymentReference();
    if (local) {
      if (sandbox().submissions.some((old) => old.reference === s.reference)) continue;
      sandbox().submissions.push(copy(s));
      return copy(s);
    }
    try {
      return await remote<PaymentSubmission>("rpc/council_payment_submit", {
        method: "POST",
        body: JSON.stringify({ p_data: s, p_actor: actor ?? "payer" }),
      });
    } catch (error) {
      if (!(error instanceof ReferenceCollision)) throw error;
    }
  }
  throw new PaymentError("Could not allocate a payment reference. Please try again.", 409);
}
export class PaymentHistoryRequiredError extends PaymentError {
  constructor() {
    super("Confirm the payment in the account history before verifying.");
  }
}

export async function updateSubmission(
  id: string,
  value: unknown,
  actor: string,
): Promise<PaymentSubmission> {
  const current = await getSubmission(id);
  if (!current) throw new PaymentError("Submission not found.", 404);
  const next = transitionSubmission(current, value, actor);
  const change =
    value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
  const verifying = current.paymentStatus === "pending" && next.paymentStatus === "verified";
  if (verifying) {
    if (change?.historyChecked !== true) throw new PaymentHistoryRequiredError();
    const verification = next.audit.at(-1)!;
    const confirmation = "Officer confirmed the payment in the GCash / bank history.";
    verification.reason = verification.reason
      ? `${verification.reason} ${confirmation}`
      : confirmation;
  }
  const correction = change?.correctionReason;
  const local = paymentBackend().mode === "sandbox";
  if (local && sandbox().payables.find((p) => p.id === current.payableId)?.closedOutAt) {
    demand(
      Array.isArray(current.audit) &&
        Array.isArray(next.audit) &&
        next.audit.length > current.audit.length &&
        current.audit.every((event, index) => isDeepStrictEqual(event, next.audit[index])),
      "An audited correction must preserve the historical audit prefix.",
    );
  }
  if (correction !== undefined) {
    demand(
      typeof correction === "string" &&
        Array.from(correction.trim()).length >= 10 &&
        Array.from(correction.trim()).length <= 1000 &&
        !/[\p{Cc}]/u.test(correction),
      "Enter a correction reason of 10 to 1000 characters.",
    );
    next.audit.push({
      actor,
      at: new Date().toISOString(),
      action: "correction",
      reason: correction.trim(),
    });
  }
  if (local) {
    const state = sandbox(),
      index = state.submissions.findIndex((s) => s.id === id);
    demand(
      !state.payables.find((p) => p.id === current.payableId)?.closedOutAt ||
        correction !== undefined,
      "This collection is closed. Supply an audited correction reason.",
    );
    demand(
      state.submissions[index]?.version === current.version,
      "This submission changed. Refresh.",
    );
    if (verifying) {
      const p = state.payables.find((p) => p.id === current.payableId);
      demand(p, "Payable not found.");
      assertReservationAvailable(
        p,
        current,
        state.submissions.filter((s) => s.id !== id),
      );
    }
    state.submissions[index] = copy(next);
    return next;
  }
  return remote<PaymentSubmission>("rpc/council_payment_update", {
    method: "POST",
    body: JSON.stringify({ p_data: next, p_expected_version: current.version, p_actor: actor }),
  });
}
export function staleHoldDays(value: unknown): number {
  demand(
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 3650,
    "Choose a whole number of days from 1 to 3650.",
  );
  return value;
}
export async function staleHolds(payableId: string, days: number): Promise<PaymentSubmission[]> {
  staleHoldDays(days);
  if (paymentBackend().mode === "sandbox")
    return copy(
      sandbox()
        .submissions.filter(
          (s) =>
            s.payableId === payableId &&
            s.paymentStatus === "pending" &&
            Date.parse(s.createdAt) < Date.now() - days * 86400000,
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .slice(0, 100),
    );
  return remote<PaymentSubmission[]>("rpc/council_payment_stale_holds", {
    method: "POST",
    body: JSON.stringify({ p_payable: payableId, p_days: days }),
  });
}
export async function releaseStaleHolds(
  payableId: string,
  days: number,
  selected: unknown,
  reason: unknown,
  actor: string,
) {
  staleHoldDays(days);
  demand(
    Array.isArray(selected) && selected.length > 0 && selected.length <= 100,
    "Select 1 to 100 stale pending submissions.",
  );
  const picks = selected as { id: string; version: number }[];
  demand(
    picks.every(
      (s) => s && /^[0-9a-f-]{36}$/.test(s.id) && Number.isInteger(s.version) && s.version >= 1,
    ) && new Set(picks.map((s) => s.id)).size === picks.length,
    "Select valid, distinct submissions.",
  );
  demand(
    typeof reason === "string" && reason.trim().length >= 5 && reason.length <= 900,
    "Enter a reason of 5 to 900 characters.",
  );
  const note = `Stale hold released by officer: ${reason.trim()}`;
  if (paymentBackend().mode !== "sandbox")
    return remote<{ released: number }>("rpc/council_payment_release_stale", {
      method: "POST",
      body: JSON.stringify({
        p_payable: payableId,
        p_days: days,
        p_selected: picks,
        p_reason: note,
        p_actor: actor,
      }),
    });
  // Validate the entire selection first; no await separates validation and commit.
  const state = sandbox();
  demand(
    !state.payables.find((p) => p.id === payableId)?.closedOutAt,
    "This collection is closed. Use audited corrections.",
  );
  const changes = picks.map((pick) => {
    const s = state.submissions.find((s) => s.id === pick.id);
    demand(
      s &&
        s.payableId === payableId &&
        s.paymentStatus === "pending" &&
        s.version === pick.version &&
        Date.parse(s.createdAt) < Date.now() - days * 86400000,
      "A selected hold changed or is too recent. Reload the stale holds.",
    );
    return transitionSubmission(
      s,
      { version: pick.version, action: "rejected", reason: note },
      actor,
    );
  });
  for (const next of changes)
    state.submissions[state.submissions.findIndex((s) => s.id === next.id)] = copy(next);
  return { released: changes.length };
}
const BUCKET = "council-payment-proofs";
// Shared only with this module's additive upgrade adapter; never exported to clients.
export { sandbox as paymentSandbox, remote as paymentRemote };
export async function proofInventory() {
  if (paymentBackend().mode === "sandbox") {
    const state = sandbox();
    const rows = [...state.proofs.keys()].filter(
      (path) => !state.submissions.some((s) => s.proofPath === path),
    );
    return {
      complete: state.proofs.size <= 10000,
      scanned: Math.min(state.proofs.size, 10000),
      unreferencedCount: rows.length,
      unreferenced:
        state.proofs.size > 10000
          ? []
          : rows.slice(0, 100).map((path) => ({ path, review_eligible: false })),
    };
  }
  return remote("rpc/council_payment_proof_inventory", { method: "POST", body: "{}" });
}
async function storage(path: string, init: RequestInit): Promise<Response> {
  const backend = paymentBackend();
  if (backend.mode !== "live") throw new PaymentError("Proof storage is unavailable.", 503);
  return fetch(`${backend.url}/storage/v1/object/${BUCKET}/${path}`, {
    ...init,
    cache: "no-store",
    headers: { apikey: backend.key, Authorization: `Bearer ${backend.key}`, ...init.headers },
  });
}
export async function saveProof(
  bytes: Uint8Array,
  type: string,
  extension: string,
): Promise<string> {
  const path = `${randomUUID()}/${randomUUID()}.${extension}`;
  if (paymentBackend().mode === "sandbox")
    sandbox().proofs.set(path, { type, bytes: bytes.slice() });
  else {
    const response = await storage(path, {
      method: "POST",
      headers: { "Content-Type": type, "x-upsert": "false" },
      body: bytes as BodyInit,
    });
    if (!response.ok)
      throw new PaymentError("Proof could not be stored. Please try again later.", 503);
  }
  return path;
}
export async function removeProof(path: string): Promise<void> {
  if (paymentBackend().mode === "sandbox") sandbox().proofs.delete(path);
  else {
    const backend = paymentBackend();
    if (backend.mode !== "live") return;
    const response = await fetch(`${backend.url}/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      headers: {
        apikey: backend.key,
        Authorization: `Bearer ${backend.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefixes: [path] }),
    });
    if (!response.ok) throw new PaymentError("Proof cleanup needs council attention.", 503);
  }
}
export async function readProof(path: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  const suffix = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp|pdf)$/.exec(path)?.[1];
  if (!suffix) return null;
  if (paymentBackend().mode === "sandbox") return sandbox().proofs.get(path) ?? null;
  const response = await storage(path, { method: "GET" });
  if (!response.ok) throw new PaymentError("Proof could not be loaded.", 503);
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    type: PROOF_TYPES[suffix as keyof typeof PROOF_TYPES],
  };
}
