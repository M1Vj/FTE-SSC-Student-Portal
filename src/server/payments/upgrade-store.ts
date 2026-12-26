import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { demand, PaymentError, type Payable } from "@/domain/payments";
import {
  parseRoster,
  parseRemittance,
  parseRemittanceCorrection,
  sectionReport,
  collectionTotals,
  pendingCloseMessage,
  CLOSE_REASON_MAX,
  CLOSE_REASON_MIN,
  type CollectionAuditEvent,
  type RosterStudent,
  type Remittance,
  type RemittanceCorrection,
  type ReportSubmission,
} from "@/domain/payments-up1";
import {
  paymentBackend,
  paymentSandbox,
  paymentRemote,
  getPayable,
  listSubmissions,
  paymentSummaries,
} from "./store";
import { rosterOrThrow } from "@/domain/payments-up1";

export type CollectionRecords = {
  version: number;
  roster: RosterStudent[];
  remittances: Remittance[];
  remittanceCorrections?: RemittanceCorrection[];
  audit: CollectionAuditEvent[];
};
export type EmailDelivery = {
  status: "sending" | "sent" | "failed";
  reason: string;
  at: string;
  attempt: string;
  unconfirmed?: boolean;
};
export type ExpectedDeliverySnapshot =
  | {
      expectedStatus: "none";
      expectedAttempt: null;
      expectedUnconfirmed: false;
    }
  | {
      expectedStatus: "sending" | "sent" | "failed";
      expectedAttempt: string;
      expectedUnconfirmed: boolean;
    };
export type CheckedClaimResult =
  | { claimed: true; reason: null; delivery: EmailDelivery }
  | { claimed: false; reason: "stale" | "cooldown"; delivery: EmailDelivery | null };
export type StoredSmtp = {
  version: number;
  config: {
    host: string;
    port: number;
    security: "tls" | "starttls";
    username: string;
    fromName: string;
    fromAddress: string;
    replyTo: string;
  };
  passwordCiphertext: string;
};
type UpgradeState = {
  collections: Map<string, CollectionRecords>;
  smtp: StoredSmtp | null;
  deliveries: Map<string, EmailDelivery>;
  messages: { to: string; subject: string; text: string }[];
  failMail: boolean;
  lastTestAt: number | null;
};
type UpgradeGlobal = typeof globalThis & { __ftePaymentsUpgrade?: WeakMap<object, UpgradeState> };
export function upgradeSandbox(): UpgradeState {
  // Next can bundle the same module into several route entrypoints. Share the
  // fake transport/settings by the existing global payment-sandbox identity.
  const states = ((globalThis as UpgradeGlobal).__ftePaymentsUpgrade ??= new WeakMap());
  const key = paymentSandbox();
  let state = states.get(key);
  if (!state) {
    state = {
      collections: new Map(),
      smtp: null,
      deliveries: new Map(),
      messages: [],
      failMail: false,
      lastTestAt: null,
    };
    states.set(key, state);
  }
  return state;
}
export async function collectionRecords(id: string): Promise<CollectionRecords> {
  if (paymentBackend().mode === "sandbox")
    return structuredClone(
      upgradeSandbox().collections.get(id) ?? {
        version: 1,
        roster: [],
        remittances: [],
        audit: [],
      },
    );
  const rows = await paymentRemote<{ data: CollectionRecords }[]>(
    `council_payment_collection_records?payable_id=eq.${encodeURIComponent(id)}&select=data`,
  );
  return rows[0]?.data ?? { version: 1, roster: [], remittances: [], audit: [] };
}
export async function collectionReport(id: string) {
  const p = await getPayable(id);
  if (!p) throw new PaymentError("Payable not found.", 404);
  const [records, submissions] = await Promise.all([
    collectionRecords(id),
    paymentBackend().mode === "sandbox"
      ? listSubmissions(id)
      : paymentRemote<ReportSubmission[]>("rpc/council_payment_report_rows", {
          method: "POST",
          body: JSON.stringify({ p_payable_id: id }),
        }),
  ]);
  return {
    payable: p,
    ...records,
    remittanceCorrections: records.remittanceCorrections ?? [],
    ...collectionTotals(submissions, records.remittances, records.remittanceCorrections),
    report: sectionReport(records.roster, submissions),
  };
}
const AFTER_CLOSE_ACTIONS = new Set(["remittance", "correct_remittance"]);
function closeReview(input: Record<string, unknown>) {
  const { expectedPayableVersion, expectedVerifiedCents, expectedRemittedCents } = input;
  demand(
    typeof expectedPayableVersion === "number" &&
      Number.isSafeInteger(expectedPayableVersion) &&
      expectedPayableVersion >= 1 &&
      typeof expectedVerifiedCents === "number" &&
      Number.isSafeInteger(expectedVerifiedCents) &&
      expectedVerifiedCents >= 0 &&
      typeof expectedRemittedCents === "number" &&
      Number.isSafeInteger(expectedRemittedCents) &&
      expectedRemittedCents >= 0,
    "Reload this page to review the current totals before closing out.",
  );
  return { expectedPayableVersion, expectedVerifiedCents, expectedRemittedCents };
}
export function remittanceScope(actor: string, payableId: string) {
  demand(!!actor?.trim(), "Sign in to review this collection.");
  return createHash("sha256")
    .update(JSON.stringify(["fte-remittance-v1", actor, payableId]))
    .digest("hex");
}

export async function changeCollection(
  id: string,
  requestedAction: string,
  input: Record<string, unknown>,
  actor: string,
  settingsRoster?: RosterStudent[],
) {
  const checked = requestedAction === "remittance_checked";
  const action = checked
    ? "remittance"
    : requestedAction === "close_checked"
      ? "close"
      : requestedAction;
  const expectedVersion = input.version;
  demand(
    Number.isSafeInteger(expectedVersion) && (expectedVersion as number) >= 1,
    "Refresh the collection version.",
  );
  let value: unknown;
  if (action === "roster") value = settingsRoster ?? rosterOrThrow(parseRoster(input.roster));
  else if (action === "remittance") {
    const parsed = parseRemittance(input.remittance);
    const key = checked ? input.remittanceKey : randomUUID();
    demand(
      typeof key === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key) &&
        (!checked || input.remittanceScope === remittanceScope(actor, id)),
      "Reload this collection before recording a remittance.",
    );
    if (checked) {
      // Bind the absence check to the same version the RPC compares under lock.
      // Concurrent requests cannot both append, even if both reads saw no key.
      const records = await collectionRecords(id);
      if (records.version !== expectedVersion || records.remittances.some((row) => row.id === key))
        throw new PaymentError("Check the original remittance before recording another.", 409);
    }
    value = { ...parsed, id: key, actor, recordedAt: new Date().toISOString() };
  } else if (action === "correct_remittance") {
    const parsed = parseRemittanceCorrection(input.correction);
    value = {
      ...parsed,
      id: randomUUID(),
      kind: parsed.amountCents === 0 ? "reversal" : "correction",
      actor,
      recordedAt: new Date().toISOString(),
    } satisfies RemittanceCorrection;
  } else if (action === "close") {
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    demand(
      Array.from(reason).length >= CLOSE_REASON_MIN &&
        Array.from(reason).length <= CLOSE_REASON_MAX &&
        !/[\p{Cc}]/u.test(reason),
      `Give a close-out reason of ${CLOSE_REASON_MIN} to ${CLOSE_REASON_MAX} characters.`,
    );
    value = reason;
  } else throw new PaymentError("Choose a collection action.");
  if (paymentBackend().mode !== "sandbox") {
    // Clear copy for the common case; the RPC repeats this gate under the payable lock.
    if (action === "close") {
      const review = closeReview(input);
      const pending = (await paymentSummaries(id))[0]?.pendingCount ?? 0;
      demand(pending === 0, pendingCloseMessage(pending));
      return paymentRemote<{ payable: Payable; records: CollectionRecords }>(
        "rpc/council_payment_close_checked",
        {
          method: "POST",
          body: JSON.stringify({
            p_id: id,
            p_version: expectedVersion,
            p_reason: value,
            p_actor: actor,
            p_expected_payable_version: review.expectedPayableVersion,
            p_expected_verified_cents: review.expectedVerifiedCents,
            p_expected_remitted_cents: review.expectedRemittedCents,
          }),
        },
      );
    }
    return paymentRemote<{ payable: Payable; records: CollectionRecords }>(
      "rpc/council_payment_collection_change",
      {
        method: "POST",
        body: JSON.stringify({
          p_id: id,
          p_version: expectedVersion,
          p_action: action,
          p_value: value,
          p_actor: actor,
        }),
      },
    );
  }
  // Synchronous validation and mutation share the same payable lock boundary as the core sandbox.
  const p = paymentSandbox().payables.find((p) => p.id === id);
  if (!p) throw new PaymentError("Payable not found.", 404);
  demand(
    !p.closedOutAt || AFTER_CLOSE_ACTIONS.has(action),
    "This collection is closed. Use audited corrections.",
  );
  const records = structuredClone(
    upgradeSandbox().collections.get(id) ?? { version: 1, roster: [], remittances: [], audit: [] },
  );
  demand(records.version === expectedVersion, "This collection changed. Refresh.");
  const event: CollectionAuditEvent = { action, actor, at: new Date().toISOString(), reason: "" };
  if (action === "roster") records.roster = value as RosterStudent[];
  if (action === "remittance") records.remittances.push(value as Remittance);
  if (action === "correct_remittance") {
    const correction = value as RemittanceCorrection;
    demand(
      records.remittances.some((r) => r.id === correction.correctsId),
      "That remittance record was not found. Reload and try again.",
    );
    (records.remittanceCorrections ??= []).push(correction);
    Object.assign(event, { reason: correction.reason, correctsId: correction.correctsId });
  }
  if (action === "close") {
    // Only direct sandbox fixture calls retain the legacy signature. HTTP
    // rejects "close" and the remote path above always requires a review.
    const review =
      requestedAction === "close" &&
      !(
        "expectedVerifiedCents" in input ||
        "expectedRemittedCents" in input ||
        "expectedPayableVersion" in input
      )
        ? null
        : closeReview(input);
    const submissions = paymentSandbox().submissions.filter((s) => s.payableId === id);
    const totals = collectionTotals(
      submissions,
      records.remittances,
      records.remittanceCorrections,
    );
    demand(totals.pendingCount === 0, pendingCloseMessage(totals.pendingCount));
    if (
      review &&
      (p.version !== review.expectedPayableVersion ||
        totals.verifiedCents !== review.expectedVerifiedCents ||
        totals.remittedCents !== review.expectedRemittedCents)
    )
      throw new PaymentError("The collection changed. Review the totals before closing out.", 409);
    const at = new Date().toISOString();
    p.closedOutAt = at;
    p.closedOutBy = actor;
    p.status = "closed";
    p.version++;
    Object.assign(event, {
      at,
      reason: String(value),
      verifiedCents: totals.verifiedCents,
      remittedCents: totals.remittedCents,
      varianceCents: totals.varianceCents,
    });
  }
  records.audit.push(event);
  records.version++;
  upgradeSandbox().collections.set(id, records);
  return structuredClone({ payable: p, records });
}
export async function readSmtp(): Promise<StoredSmtp | null> {
  if (paymentBackend().mode === "sandbox") return structuredClone(upgradeSandbox().smtp);
  return (
    (
      await paymentRemote<{ data: StoredSmtp }[]>(
        "council_payment_smtp_settings?select=data&id=eq.true",
      )
    )[0]?.data ?? null
  );
}
export async function claimSmtpTest(): Promise<boolean> {
  if (paymentBackend().mode !== "sandbox")
    return paymentRemote<boolean>("rpc/council_payment_smtp_test_claim", {
      method: "POST",
      body: "{}",
    });
  const state = upgradeSandbox(),
    now = Date.now();
  if (state.lastTestAt != null && state.lastTestAt >= now - 60_000) return false;
  state.lastTestAt = now;
  return true;
}
export async function writeSmtp(settings: StoredSmtp, actor: string) {
  if (paymentBackend().mode !== "sandbox")
    return paymentRemote<StoredSmtp>("rpc/council_payment_smtp_save", {
      method: "POST",
      body: JSON.stringify({ p_data: settings, p_version: settings.version - 1, p_actor: actor }),
    });
  demand(
    (upgradeSandbox().smtp?.version ?? 0) === settings.version - 1,
    "SMTP settings changed. Refresh.",
  );
  upgradeSandbox().smtp = structuredClone(settings);
  return settings;
}
export async function readDelivery(id: string): Promise<EmailDelivery | null> {
  if (paymentBackend().mode === "sandbox")
    return structuredClone(upgradeSandbox().deliveries.get(id) ?? null);
  return (
    (
      await paymentRemote<{ data: EmailDelivery }[]>(
        `council_payment_email_deliveries?select=data&submission_id=eq.${encodeURIComponent(id)}`,
      )
    )[0]?.data ?? null
  );
}
function isEmailDelivery(value: unknown): value is EmailDelivery {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.status === "sending" ||
      candidate.status === "sent" ||
      candidate.status === "failed") &&
    typeof candidate.reason === "string" &&
    typeof candidate.at === "string" &&
    Number.isFinite(Date.parse(candidate.at)) &&
    typeof candidate.attempt === "string" &&
    candidate.attempt.length > 0 &&
    (candidate.unconfirmed === undefined || typeof candidate.unconfirmed === "boolean")
  );
}
function parseCheckedClaimResult(value: unknown): CheckedClaimResult {
  if (typeof value !== "object" || value === null) {
    throw new PaymentError("Receipt delivery status unavailable.", 503);
  }
  const candidate = value as Record<string, unknown>;
  if (
    candidate.claimed === true &&
    candidate.reason === null &&
    isEmailDelivery(candidate.delivery)
  ) {
    return { claimed: true, reason: null, delivery: candidate.delivery };
  }
  if (
    candidate.claimed === false &&
    (candidate.reason === "stale" || candidate.reason === "cooldown") &&
    (candidate.delivery === null || isEmailDelivery(candidate.delivery))
  ) {
    return {
      claimed: false,
      reason: candidate.reason,
      delivery: candidate.delivery,
    };
  }
  throw new PaymentError("Receipt delivery status unavailable.", 503);
}
export async function claimDelivery(id: string, retry: boolean): Promise<EmailDelivery | null>;
export async function claimDelivery(
  id: string,
  retry: boolean,
  expected: ExpectedDeliverySnapshot,
): Promise<CheckedClaimResult>;
export async function claimDelivery(
  id: string,
  retry: boolean,
  expected?: ExpectedDeliverySnapshot,
): Promise<EmailDelivery | null | CheckedClaimResult> {
  const data: EmailDelivery = {
    status: "sending",
    reason:
      "Receipt delivery is in progress or unconfirmed. The previous send may already have been accepted; resending can send another copy.",
    at: new Date().toISOString(),
    attempt: randomUUID(),
  };
  if (paymentBackend().mode !== "sandbox") {
    if (expected === undefined) {
      return paymentRemote<EmailDelivery | null>("rpc/council_payment_email_claim", {
        method: "POST",
        body: JSON.stringify({ p_id: id, p_data: data, p_retry: retry }),
      });
    }
    const raw = await paymentRemote<unknown>("rpc/council_payment_email_claim", {
      method: "POST",
      body: JSON.stringify({
        p_id: id,
        p_data: data,
        p_retry: retry,
        p_expected_attempt: expected.expectedAttempt,
        p_expected_status: expected.expectedStatus,
        p_expected_unconfirmed: expected.expectedUnconfirmed,
        p_require_match: true,
      }),
    });
    return parseCheckedClaimResult(raw);
  }
  const old = upgradeSandbox().deliveries.get(id) ?? null;
  if (expected === undefined) {
    if (old && (!retry || (old.status === "sending" && Date.now() - Date.parse(old.at) < 60000)))
      return null;
    upgradeSandbox().deliveries.set(id, data);
    return structuredClone(data);
  }
  const current = structuredClone(old);
  const rawExpected = expected as unknown as Record<string, unknown>;
  if (
    !rawExpected ||
    typeof rawExpected !== "object" ||
    typeof rawExpected.expectedStatus !== "string"
  ) {
    return { claimed: false, reason: "stale", delivery: current };
  }
  if (rawExpected.expectedStatus === "none") {
    if (
      (rawExpected.expectedAttempt !== null && rawExpected.expectedAttempt !== undefined) ||
      (rawExpected.expectedUnconfirmed !== false &&
        rawExpected.expectedUnconfirmed !== null &&
        rawExpected.expectedUnconfirmed !== undefined) ||
      old !== null
    ) {
      return { claimed: false, reason: "stale", delivery: current };
    }
  } else if (
    rawExpected.expectedStatus === "sending" ||
    rawExpected.expectedStatus === "sent" ||
    rawExpected.expectedStatus === "failed"
  ) {
    if (
      typeof rawExpected.expectedAttempt !== "string" ||
      rawExpected.expectedAttempt.length === 0 ||
      typeof rawExpected.expectedUnconfirmed !== "boolean" ||
      old === null
    ) {
      return { claimed: false, reason: "stale", delivery: current };
    }
    const oldUnconfirmed = typeof old.unconfirmed === "boolean" ? old.unconfirmed : false;
    if (
      old.attempt !== rawExpected.expectedAttempt ||
      old.status !== rawExpected.expectedStatus ||
      oldUnconfirmed !== rawExpected.expectedUnconfirmed
    ) {
      return { claimed: false, reason: "stale", delivery: current };
    }
  } else {
    return { claimed: false, reason: "stale", delivery: current };
  }
  if (old !== null && !retry) {
    return { claimed: false, reason: "stale", delivery: current };
  }
  if (old !== null && old.status === "sending" && Date.now() - Date.parse(old.at) < 60000) {
    return { claimed: false, reason: "cooldown", delivery: current };
  }
  upgradeSandbox().deliveries.set(id, data);
  return { claimed: true, reason: null, delivery: structuredClone(data) };
}
export async function claimDeliveryChecked(
  id: string,
  expected: ExpectedDeliverySnapshot,
): Promise<CheckedClaimResult> {
  return claimDelivery(id, true, expected);
}
export async function finishDelivery(id: string, data: EmailDelivery) {
  if (paymentBackend().mode !== "sandbox")
    return paymentRemote("rpc/council_payment_email_finish", {
      method: "POST",
      body: JSON.stringify({ p_id: id, p_data: data }),
    });
  if (upgradeSandbox().deliveries.get(id)?.attempt === data.attempt)
    upgradeSandbox().deliveries.set(id, structuredClone(data));
}
