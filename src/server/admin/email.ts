import "server-only";

import { logger } from "@/lib/logger";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import { deriveEmailKey, decryptEmailKey, encryptEmailKey } from "./account-crypto";
import { isValidAdminEmail } from "@/lib/auth/local-auth";
import { getWriteCapability } from "./get-store";
import { fail, ok, type AdminResult } from "./result";
import type {
  EmailKeyStatus,
  EmailSettingsPatch,
  EmailSettingsValue,
  EmailTestStatus,
  MutationCtx,
} from "./store";
import { parseEmailProviderKey, parseEmailSettingsPatch } from "./validation";

export const EMAIL_SEND_TIMEOUT_MS = 8000;
export const EMAIL_FROM_FALLBACK = "FTE SSC Student Portal";

type StoredSecret = { ciphertext: string; iv: string; tag: string };

type SandboxEmailState = {
  settings: EmailSettingsValue;
  secret: StoredSecret | null;
  testStatus: EmailTestStatus | null;
};

export type OutboxMessage = {
  replyKey?: string;
  to: string;
  subject: string;
  text: string;
  html: string | null;
  from: string;
  at: string;
};

const outbox: OutboxMessage[] = [];

type EmailGlobal = typeof globalThis & { __fteAdminEmail?: SandboxEmailState };

export const DEFAULT_EMAIL_SETTINGS: EmailSettingsValue = {
  emailFrom: "",
  emailNotifyTo: [],
  notifyOnFeedback: false,
  allowEmailReplies: false,
  askEmailOnFeedback: true,
};

function sandboxState(): SandboxEmailState {
  const emailGlobal = globalThis as EmailGlobal;
  if (!emailGlobal.__fteAdminEmail) {
    emailGlobal.__fteAdminEmail = {
      settings: { ...DEFAULT_EMAIL_SETTINGS, emailNotifyTo: [] },
      secret: null,
      testStatus: null,
    };
  }
  return emailGlobal.__fteAdminEmail;
}

/** Clears sandbox email settings, secrets and the outbox. Tests only. */
export function __resetEmailForTests(): void {
  (globalThis as EmailGlobal).__fteAdminEmail = undefined;
  outbox.length = 0;
  emailMutationChain = Promise.resolve();
}

let emailMutationChain: Promise<void> = Promise.resolve();

function chainEmailMutation<T>(work: () => Promise<T>): Promise<T> {
  const prev = emailMutationChain;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  emailMutationChain = prev.then(() => gate);
  return prev.then(work).finally(release);
}

/** Sandbox outbox. Tests only; the sandbox never sends. */
export function listOutbox(): readonly OutboxMessage[] {
  return [...outbox];
}

function restBase(): { url: string; key: string } | null {
  const supabase = getSupabaseEnv();
  const key = readServiceRoleKey();
  if (!supabase || !key) return null;
  return { url: supabase.url.replace(/\/+$/, ""), key };
}

async function restGet(path: string): Promise<unknown> {
  const base = restBase();
  if (!base) return null;
  try {
    const response = await fetch(`${base.url}/rest/v1/${path}`, {
      method: "GET",
      headers: { apikey: base.key, Authorization: `Bearer ${base.key}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

async function restUpsert(path: string, body: unknown): Promise<boolean> {
  const base = restBase();
  if (!base) return false;
  try {
    const response = await fetch(`${base.url}/rest/v1/${path}`, {
      method: "POST",
      headers: {
        apikey: base.key,
        Authorization: `Bearer ${base.key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * M6: settings, provider secret and audit commit in ONE database
 * transaction (rpc/admin_save_email_settings, migration 20260929000010).
 * Returns false when the transaction fails, so the caller reports an error
 * instead of a half-committed change.
 */
async function rpcSaveEmailSettings(
  settings: Record<string, unknown>,
  secret: { ciphertext: string; iv: string; tag: string } | null,
  removeSecret: boolean,
  auditAction: "email.save" | "email.key_remove",
  ctx: MutationCtx,
): Promise<EmailSettingsValue | null> {
  const base = restBase();
  if (!base) return null;
  try {
    const response = await fetch(`${base.url}/rest/v1/rpc/admin_patch_email_settings_v2`, {
      method: "POST",
      headers: {
        apikey: base.key,
        Authorization: `Bearer ${base.key}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        p_patch: settings,
        p_secret: secret,
        p_remove_secret: removeSecret,
        p_action: auditAction,
        p_actor: ctx.actor,
        p_request_id: ctx.requestId,
        p_reason: typeof ctx.reason === "string" && ctx.reason.trim() ? ctx.reason.trim() : null,
      }),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) return null;
    const rows: unknown = await response.json();
    if (!Array.isArray(rows) || rows.length !== 1) return null;
    return parseMutationSettingsRow(rows[0]);
  } catch {
    return null;
  }
}

function parseSettingsRow(row: unknown): EmailSettingsValue {
  if (typeof row !== "object" || row === null || Array.isArray(row)) {
    return { ...DEFAULT_EMAIL_SETTINGS, emailNotifyTo: [] };
  }
  const record = row as Record<string, unknown>;
  return {
    emailFrom: typeof record.email_from === "string" ? record.email_from : "",
    emailNotifyTo: Array.isArray(record.email_notify_to)
      ? (record.email_notify_to as unknown[]).filter(
          (entry): entry is string => typeof entry === "string",
        )
      : [],
    notifyOnFeedback: record.notify_on_feedback === true,
    allowEmailReplies: record.allow_email_replies === true,
    askEmailOnFeedback:
      record.ask_email_on_feedback === false ? false : DEFAULT_EMAIL_SETTINGS.askEmailOnFeedback,
  };
}

/** A failed live read is not an empty configuration: mutations must fail closed. */
async function readEmailSettingsForMutation(): Promise<EmailSettingsValue | null> {
  const rows = await restGet("admin_settings?council_id=eq.fte-ssc&select=*&limit=1");
  if (!Array.isArray(rows) || rows.length > 1) return null;
  if (rows.length === 0) return { ...DEFAULT_EMAIL_SETTINGS, emailNotifyTo: [] };
  return parseMutationSettingsRow(rows[0]);
}

function parseMutationSettingsRow(row: unknown): EmailSettingsValue | null {
  if (typeof row !== "object" || row === null || Array.isArray(row)) return null;
  const record = row as Record<string, unknown>;
  if (
    typeof record.email_from !== "string" ||
    !Array.isArray(record.email_notify_to) ||
    !record.email_notify_to.every((entry: unknown) => typeof entry === "string") ||
    typeof record.notify_on_feedback !== "boolean" ||
    typeof record.allow_email_replies !== "boolean" ||
    typeof record.ask_email_on_feedback !== "boolean"
  )
    return null;
  return parseSettingsRow(record);
}

export async function getEmailSettings(options?: {
  requireReplyFlag?: boolean;
}): Promise<EmailSettingsValue & EmailKeyStatus & { keyConfigured: boolean; keyLast4: string }> {
  const sandbox = getWriteCapability().mode === "sandbox";
  let settings: EmailSettingsValue;
  if (sandbox) {
    settings = { ...sandboxState().settings };
  } else {
    const rows = await restGet("admin_settings?council_id=eq.fte-ssc&select=*&limit=1");
    if (
      options?.requireReplyFlag &&
      (!Array.isArray(rows) ||
        rows.length !== 1 ||
        typeof rows[0]?.allow_email_replies !== "boolean")
    ) {
      throw new Error("Reply settings are unavailable.");
    }
    settings = parseSettingsRow(Array.isArray(rows) ? rows[0] : null);
  }
  const status = await getEmailKeyStatus();
  return {
    ...settings,
    emailNotifyTo: [...settings.emailNotifyTo],
    configured: status.configured,
    last4: status.last4,
    keyConfigured: status.configured,
    keyLast4: status.last4,
  };
}

export async function getEmailKeyStatus(): Promise<EmailKeyStatus> {
  const derived = derivedKey();
  if (!derived) return { configured: false, last4: "" };
  if (getWriteCapability().mode === "sandbox") {
    const secret = sandboxState().secret;
    if (!secret) return { configured: false, last4: "" };
    const key = decryptEmailKey(
      { ciphertext: secret.ciphertext, iv: secret.iv, tag: secret.tag },
      derived,
    );
    return key ? { configured: true, last4: key.slice(-4) } : { configured: false, last4: "" };
  }
  const last4 = await storedKeyLast4();
  return last4 ? { configured: true, last4 } : { configured: false, last4: "" };
}

function derivedKey(): Buffer | null {
  const raw = process.env.LOCAL_ADMIN_SESSION_SECRET;
  if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return null;
  try {
    return deriveEmailKey(raw);
  } catch {
    return null;
  }
}

async function storedKeyLast4(): Promise<string> {
  const base = restBase();
  const derived = derivedKey();
  if (!base || !derived) return "";
  try {
    const response = await fetch(
      `${base.url}/rest/v1/admin_secrets?select=ciphertext,iv,tag&name=eq.resend&limit=1`,
      {
        method: "GET",
        headers: { apikey: base.key, Authorization: `Bearer ${base.key}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) return "";
    const rows = (await response.json()) as unknown;
    if (!Array.isArray(rows) || rows.length === 0) return "";
    const row = rows[0] as Record<string, unknown>;
    if (
      typeof row.ciphertext !== "string" ||
      typeof row.iv !== "string" ||
      typeof row.tag !== "string"
    )
      return "";
    const key = decryptEmailKey({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag }, derived);
    return key ? key.slice(-4) : "";
  } catch {
    return "";
  }
}

async function readEmailKey(): Promise<string | null> {
  const derived = derivedKey();
  if (!derived) return null;
  if (getWriteCapability().mode === "sandbox") {
    const secret = sandboxState().secret;
    if (!secret) return null;
    return decryptEmailKey(
      { ciphertext: secret.ciphertext, iv: secret.iv, tag: secret.tag },
      derived,
    );
  }
  const key = await readStoredEmailKey(derived);
  return key;
}

async function readStoredEmailKey(derived: Buffer): Promise<string | null> {
  const base = restBase();
  if (!base) return null;
  try {
    const response = await fetch(
      `${base.url}/rest/v1/admin_secrets?select=ciphertext,iv,tag&name=eq.resend&limit=1`,
      {
        method: "GET",
        headers: { apikey: base.key, Authorization: `Bearer ${base.key}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) return null;
    const rows = (await response.json()) as unknown;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const row = rows[0] as Record<string, unknown>;
    if (
      typeof row.ciphertext !== "string" ||
      typeof row.iv !== "string" ||
      typeof row.tag !== "string"
    )
      return null;
    return decryptEmailKey({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag }, derived);
  } catch {
    return null;
  }
}

export async function saveEmailSettings(
  patch: EmailSettingsPatch,
  key: string | undefined,
  ctx: MutationCtx,
): Promise<AdminResult<EmailSettingsValue & EmailKeyStatus>> {
  const checked = parseEmailSettingsPatch(patch);
  if (!checked.ok) return fail("invalid_input", "Email settings are invalid.", checked.fieldErrors);
  const rawKey = typeof key === "string" ? key : "";
  let encrypted: { ciphertext: string; iv: string; tag: string } | null = null;
  if (rawKey) {
    const checkedKey = parseEmailProviderKey(rawKey);
    if (!checkedKey.ok)
      return fail("invalid_input", "Email key is invalid.", checkedKey.fieldErrors);
    const derived = derivedKey();
    if (!derived)
      return fail("upstream_error", "Email settings are unavailable. Contact the administrator.");
    encrypted = encryptEmailKey(checkedKey.value, derived);
  }
  if (getWriteCapability().mode === "sandbox") {
    // Fix round 2: one email mutation queue; build the candidate first and
    // publish only after the audit lands, so a failed audit publishes
    // nothing and concurrent writers serialize instead of rolling back.
    return chainEmailMutation(async () => {
      const state = sandboxState();
      const candidateSettings = { ...state.settings, ...checked.value };
      const candidateSecret = encrypted ? { ...encrypted } : state.secret;
      const audited = await getAdminStoreAudit(
        ctx,
        "email.save",
        "email_settings",
        "fte-ssc",
        null,
        candidateSettings,
      );
      if (!audited) {
        return fail(
          "upstream_error",
          "Email settings could not be saved. Contact the administrator.",
        );
      }
      state.settings = candidateSettings;
      state.secret = candidateSecret;
      const status = await getEmailKeyStatus();
      return ok("sandbox", {
        ...state.settings,
        ...status,
        keyConfigured: status.configured,
        keyLast4: status.last4,
      });
    });
  }
  const current = await readEmailSettingsForMutation();
  if (!current)
    return fail("upstream_error", "Email settings could not be read. No changes were saved.");
  // Send only explicitly changed fields. The database merges under its row lock;
  // a preflight snapshot must never overwrite another administrator's changes.
  const partial: Record<string, unknown> = {};
  const fields = {
    emailFrom: "email_from",
    emailNotifyTo: "email_notify_to",
    notifyOnFeedback: "notify_on_feedback",
    allowEmailReplies: "allow_email_replies",
    askEmailOnFeedback: "ask_email_on_feedback",
  } as const;
  for (const field of Object.keys(fields) as (keyof typeof fields)[]) {
    if (checked.value[field] !== undefined) partial[fields[field]] = checked.value[field];
  }
  // M6: settings, provider secret and audit commit in ONE database
  // transaction through the versioned partial-patch RPC.
  const committed = await rpcSaveEmailSettings(partial, encrypted, false, "email.save", ctx);
  if (!committed)
    return fail("upstream_error", "Email settings could not be saved. Contact the administrator.");
  const status = await getEmailKeyStatus();
  return ok("live", {
    ...committed,
    ...status,
    keyConfigured: status.configured,
    keyLast4: status.last4,
  });
}

async function getAdminStoreAudit(
  ctx: MutationCtx,
  action: string,
  entityType: string,
  entityId: string | null,
  before: unknown,
  after: unknown,
): Promise<boolean> {
  try {
    const { getAdminStore } = await import("./get-store");
    await getAdminStore().appendAudit(action, entityType, entityId, before, after, ctx);
    return true;
  } catch {
    logger.warn("email_audit_failed", { action });
    return false;
  }
}

export type SendEmailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyKey?: string;
};

// Only positive evidence confirms an attempt. No History row may mean that
// the provider accepted the email but the subsequent audit insert failed.
export async function readReplyAttempt(id: string, attempt: string) {
  if (getWriteCapability().mode === "sandbox") {
    return {
      confirmed: outbox.some((item) => item.replyKey === `reply/${id}/${attempt}`),
      testMode: true,
    };
  }
  const rows = await restGet(
    `admin_audit_log?entity_type=eq.message&entity_id=eq.${encodeURIComponent(id)}` +
      `&action=eq.message.reply&after->>replyAttempt=eq.${encodeURIComponent(attempt)}` +
      "&select=entity_id,attempt:after->>replyAttempt&limit=1",
  );
  if (!Array.isArray(rows) || rows.length > 1) return null;
  if (rows.length === 0) return { confirmed: false, testMode: false };
  if (rows[0]?.entity_id !== id || rows[0]?.attempt !== attempt) return null;
  return { confirmed: true, testMode: false };
}

/**
 * Sends one email through Resend, or records it in the sandbox outbox.
 * Never throws and never returns the provider key. Sandbox never sends.
 */
export async function sendEmail(
  input: SendEmailInput,
): Promise<AdminResult<{ testMode: boolean }>> {
  if (
    !input ||
    typeof input !== "object" ||
    typeof input.to !== "string" ||
    typeof input.subject !== "string" ||
    typeof input.text !== "string" ||
    (input.html !== undefined && typeof input.html !== "string")
  ) {
    return fail("invalid_input", "Email needs a recipient, a subject and a message.");
  }
  const to = input.to.trim();
  const subject = input.subject.trim();
  const text = input.text;
  if (!to || !subject || !text.trim()) {
    return fail("invalid_input", "Email needs a recipient, a subject and a message.");
  }
  // L2: header safety at the shared sending boundary.
  if (/[\r\n]/.test(input.subject)) {
    return fail("invalid_input", "Email subject must not contain line breaks.");
  }
  for (const character of input.subject) {
    const code = character.charCodeAt(0);
    if ((code < 32 && character !== "\t") || (code >= 127 && code <= 159)) {
      return fail("invalid_input", "Email subject must not contain control characters.");
    }
  }
  if (/\p{Cc}/u.test(input.to) || !isValidAdminEmail(to)) {
    return fail("invalid_input", "Email recipient is invalid.");
  }
  const settings = await getEmailSettings({ requireReplyFlag: Boolean(input.replyKey) }).catch(
    () => null,
  );
  if (!settings) return fail("invalid_input", "Email settings are unavailable. Try again later.");
  if (input.replyKey && !settings.allowEmailReplies) {
    return fail("forbidden", "Email replies are turned off in Settings.");
  }
  const sandbox = getWriteCapability().mode === "sandbox";
  const configuredFrom = settings.emailFrom.trim();
  if (
    /\p{Cc}/u.test(settings.emailFrom) ||
    (configuredFrom ? !isValidAdminEmail(configuredFrom) : !sandbox)
  ) {
    return fail("invalid_input", "Email sender is invalid.");
  }
  const from = configuredFrom || EMAIL_FROM_FALLBACK;
  if (sandbox) {
    if (input.replyKey && outbox.some((item) => item.replyKey === input.replyKey)) {
      return ok("sandbox", { testMode: true });
    }
    outbox.push({
      ...(input.replyKey ? { replyKey: input.replyKey } : {}),
      to,
      subject,
      text,
      html: input.html ?? null,
      from,
      at: new Date().toISOString(),
    });
    return ok("sandbox", { testMode: true });
  }
  const key = await readEmailKey();
  if (!key)
    return fail("invalid_input", "Email is not set up yet. Add a provider key in Settings.");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EMAIL_SEND_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          ...(input.replyKey ? { "Idempotency-Key": input.replyKey } : {}),
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text,
          ...(input.html ? { html: input.html } : {}),
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      logger.warn("email_send_failed", { status: response.status });
      return fail("upstream_error", "Email could not be sent. Try again later.");
    }
    return ok("live", { testMode: false });
  } catch {
    logger.warn("email_send_failed", { status: 0 });
    return fail("upstream_error", "Email could not be sent. Try again later.");
  }
}

/** Reads the persisted email test status (DAL3c #17). */
export async function getEmailTestStatus(): Promise<EmailTestStatus> {
  if (getWriteCapability().mode === "sandbox") {
    const stored = sandboxState().testStatus;
    if (stored) return { ...stored };
    const key = sandboxState().secret;
    return key
      ? { state: "configured_untested", at: null, detail: null }
      : { state: "not_configured", at: null, detail: null };
  }
  const rows = await restGet("admin_settings?council_id=eq.fte-ssc&select=*&limit=1");
  const row = (Array.isArray(rows) ? rows[0] : null) as Record<string, unknown> | null;
  const state =
    row?.email_test_state === "configured_untested" ||
    row?.email_test_state === "test_succeeded" ||
    row?.email_test_state === "test_failed"
      ? row.email_test_state
      : "not_configured";
  return {
    state,
    at: typeof row?.email_test_at === "string" ? (row.email_test_at as string) : null,
    detail: typeof row?.email_test_detail === "string" ? (row.email_test_detail as string) : null,
  };
}

async function persistTestStatus(status: EmailTestStatus, ctx: MutationCtx): Promise<void> {
  if (getWriteCapability().mode === "sandbox") {
    sandboxState().testStatus = { ...status };
    return;
  }
  await restUpsert("admin_settings?on_conflict=council_id", {
    council_id: "fte-ssc",
    email_test_state: status.state,
    email_test_at: status.at,
    email_test_detail: status.detail,
    updated_at: new Date().toISOString(),
  });
  await getAdminStoreAudit(ctx, "email.test", "email_settings", "fte-ssc", null, status);
}

/** Recipient check for explicit test recipients (DAL3c #17). */
function isValidEmail(value: string): boolean {
  return isValidAdminEmail(value);
}

/**
 * Sends a test email using SAVED settings only (DAL3c #17). The recipient is
 * explicit (the UI defaults it to the super admin's own email). Sandbox never
 * calls the provider: the message lands in the preview outbox instead.
 */
export async function sendTestEmail(
  recipient: string,
  ctx: MutationCtx,
): Promise<AdminResult<EmailTestStatus>> {
  const to = typeof recipient === "string" ? recipient.trim() : "";
  if (!to || !isValidEmail(to)) {
    return fail("invalid_input", "A recipient email is required.", {
      recipient: "Enter a valid email address.",
    });
  }
  const settings = await getEmailSettings();
  if (!settings.keyConfigured) {
    const status: EmailTestStatus = {
      state: "not_configured",
      at: new Date().toISOString(),
      detail: "No provider key is saved.",
    };
    await persistTestStatus(status, ctx);
    return fail("invalid_input", "Email is not set up yet. Add a provider key first.", {
      recipient: "Add a provider key first.",
    });
  }
  const sandbox = getWriteCapability().mode === "sandbox";
  const sent = await sendEmail({
    to,
    subject: "Test email from the Student Portal",
    text: `This is a test from the FTE SSC Student Portal admin. From: ${settings.emailFrom.trim() || EMAIL_FROM_FALLBACK}`,
  });
  const status: EmailTestStatus = sent.ok
    ? {
        state: "test_succeeded",
        at: new Date().toISOString(),
        detail: sandbox
          ? "Preview only — recorded in the sandbox outbox, nothing was sent."
          : "Last test succeeded.",
      }
    : {
        state: "test_failed",
        at: new Date().toISOString(),
        detail: sent.error.message,
      };
  await persistTestStatus(status, ctx);
  if (!sent.ok) return sent as AdminResult<EmailTestStatus>;
  return ok(getWriteCapability().mode, status);
}

/**
 * Removes the saved provider key (DAL3c #17). Requires an explicit
 * confirmation flag so a stray submit can never wipe it.
 */
export async function removeEmailKey(
  ctx: MutationCtx,
  confirm: boolean,
): Promise<AdminResult<EmailKeyStatus>> {
  if (confirm !== true) {
    return fail("invalid_input", "Removing the saved key needs confirmation.", {
      confirm: "Confirm that you want to remove the saved key.",
    });
  }
  if (getWriteCapability().mode === "sandbox") {
    return chainEmailMutation(async () => {
      const state = sandboxState();
      const candidateSecret = null;
      const candidateStatus = {
        state: "not_configured" as const,
        at: new Date().toISOString(),
        detail: "Saved key removed.",
      };
      // M6 fix round 2: audit first, publish only after it lands, so a
      // failed audit preserves the saved key (key-removal preservation).
      const audited = await getAdminStoreAudit(
        ctx,
        "email.key_remove",
        "email_settings",
        "fte-ssc",
        null,
        null,
      );
      if (!audited) {
        return fail(
          "upstream_error",
          "The saved key could not be removed. Contact the administrator.",
        );
      }
      state.secret = candidateSecret;
      state.testStatus = candidateStatus;
      return ok(getWriteCapability().mode, { configured: false, last4: "" });
    });
  } else {
    // M6: the secret delete and its audit commit in one transaction, so a
    // failed audit cannot leave the key removed without a record.
    const current = await readEmailSettingsForMutation();
    if (!current)
      return fail(
        "upstream_error",
        "Email settings could not be read. The saved key was not removed.",
      );
    const removed = await rpcSaveEmailSettings({}, null, true, "email.key_remove", ctx);
    if (!removed)
      return fail(
        "upstream_error",
        "The saved key could not be removed. Contact the administrator.",
      );
    // The RPC records removal test status in the same transaction.
  }
  return ok(getWriteCapability().mode, { configured: false, last4: "" });
}
