import "server-only";
import { randomUUID } from "node:crypto";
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
export async function changeCollection(
  id: string,
  action: string,
  input: Record<string, unknown>,
  actor: string,
  settingsRoster?: RosterStudent[],
) {
  const expectedVersion = input.version;
  demand(
    Number.isSafeInteger(expectedVersion) && (expectedVersion as number) >= 1,
    "Refresh the collection version.",
  );
  let value: unknown;
  if (action === "roster") value = settingsRoster ?? rosterOrThrow(parseRoster(input.roster));
  else if (action === "remittance")
    value = {
      ...parseRemittance(input.remittance),
      id: randomUUID(),
      actor,
      recordedAt: new Date().toISOString(),
    };
  else if (action === "correct_remittance") {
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
      const pending = (await paymentSummaries(id))[0]?.pendingCount ?? 0;
      demand(pending === 0, pendingCloseMessage(pending));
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
    const submissions = paymentSandbox().submissions.filter((s) => s.payableId === id);
    const totals = collectionTotals(
      submissions,
      records.remittances,
      records.remittanceCorrections,
    );
    demand(totals.pendingCount === 0, pendingCloseMessage(totals.pendingCount));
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
export async function claimDelivery(id: string, retry: boolean): Promise<EmailDelivery | null> {
  const data: EmailDelivery = {
    status: "sending",
    reason:
      "Receipt delivery is in progress or unconfirmed. The previous send may already have been accepted; resending can send another copy.",
    at: new Date().toISOString(),
    attempt: randomUUID(),
  };
  if (paymentBackend().mode !== "sandbox")
    return paymentRemote<EmailDelivery | null>("rpc/council_payment_email_claim", {
      method: "POST",
      body: JSON.stringify({ p_id: id, p_data: data, p_retry: retry }),
    });
  const old = upgradeSandbox().deliveries.get(id);
  if (old && (!retry || (old.status === "sending" && Date.now() - Date.parse(old.at) < 60000)))
    return null;
  upgradeSandbox().deliveries.set(id, data);
  return structuredClone(data);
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
