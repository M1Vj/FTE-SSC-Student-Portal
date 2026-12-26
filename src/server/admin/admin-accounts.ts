import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { logger } from "@/lib/logger";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import { normalizeAdminEmail, readAdminAccounts } from "@/lib/auth/local-auth";
import {
  DUMMY_OFFICER_HASH,
  hashSetupToken,
  newSetupToken,
  timingEqualHex,
  verifyOfficerPassword,
  hashOfficerPassword,
} from "./account-crypto";
import {
  officerSessionCookieName,
  officerSessionCookieFlagsForOrigin,
  readOfficerSessionSecret,
  verifyOfficerSession,
} from "@/lib/auth/officer-session";
import { ALL_ADMIN_SECTIONS, type AdminSection } from "@/components/admin/ui/sections";
import { getAdminStore, getWriteCapability } from "./get-store";
import { isAllowedRequestOrigin, resolveRequestOrigin } from "@/lib/auth/request-origin";
import { primaryOwnsIdentifier } from "./primary-accounts";
import { isExplicitSandbox } from "./data-mode";
import { fail, ok, type AdminResult } from "./result";
import type { MutationCtx } from "./store";
import type { UpdateAdminAccessInput } from "./validation";
import {
  parseInviteAdminInput,
  parseSetupPassword,
  parseUpdateAdminAccessInput,
} from "./validation";

const COUNCIL_ID = "fte-ssc";

export const OFFICER_SETUP_TTL_MS = 72 * 60 * 60 * 1000;
// Officer sessions reuse the env-account cookie names (local-auth
// SESSION_COOKIE / SECURE_SESSION_COOKIE, duplicated here so the guard keeps
// working when local-auth is partially mocked in unit tests).
const OFFICER_SESSION_COOKIE = "fte-local-admin";
const OFFICER_SECURE_SESSION_COOKIE = "__Host-fte-local-admin";
export const OFFICER_SETUP_EXPIRED_MESSAGE =
  "This link has expired. Ask a council admin for a new one.";
export const OFFICER_SETUP_UNAVAILABLE_MESSAGE =
  "Setup is unavailable. If you still need to set a password, try again later using the same link.";
const OFFICER_GENERIC_CONFLICT = "An admin account with this email already exists.";

export type OfficerAccountPublic = {
  id: string;
  email: string;
  officerId: string | null;
  sections: AdminSection[];
  active: boolean;
  /** An enabled account without a password or usable invitation still needs setup. */
  state: "invited" | "setup_required" | "active" | "off";
  version: number;
  /** Server-supplied setup-link expiry (DAL3c #16); null once setup completes. */
  inviteExpiresAt: string | null;
  sessionEpoch: number;
  setupPending: boolean;
  lastSignInAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OfficerSessionAccount = {
  id: string;
  email: string;
  sections: AdminSection[];
  active: boolean;
  sessionEpoch: number;
};

type StoredOfficerAccount = {
  id: string;
  email: string;
  officerId: string | null;
  sections: AdminSection[];
  active: boolean;
  sessionEpoch: number;
  passwordHash: string | null;
  setupTokenHash: string | null;
  setupExpiresAt: string | null;
  lastSignInAt: string | null;
  createdAt: string;
  updatedAt: string;
  // H2: monotonic compare-and-swap generation. Every mutation bumps it and
  // every live write predicates on it, so two writers in the same
  // millisecond cannot both win (wall-clock stamps are not unique).
  version: number;
};

type AccountGlobal = typeof globalThis & {
  __fteOfficerAccounts?: Map<string, StoredOfficerAccount>;
};

function sandboxAccounts(): Map<string, StoredOfficerAccount> {
  const scope = globalThis as AccountGlobal;
  if (!scope.__fteOfficerAccounts) scope.__fteOfficerAccounts = new Map();
  return scope.__fteOfficerAccounts;
}

/** Test-only reset for the sandbox officer-account map. */
export function __resetOfficerAccountsForTests(): void {
  (globalThis as AccountGlobal).__fteOfficerAccounts = new Map();
  accountMutationChains.clear();
}

/**
 * ONE per-account mutation queue for the sandbox store (fix round 2).
 * Setup, invite, access, resend and revoke for the same account serialize
 * here so a delayed audit can never interleave with a concurrent mutation
 * and roll it back. Each queued unit builds an unpublished candidate and
 * publishes it only after its audit lands; a failed audit publishes
 * nothing, so rollback under concurrency is a no-op. Live mode never uses
 * this queue: cross-process races are covered by row locks and the version
 * CAS inside the RPC.
 */
const accountMutationChains = new Map<string, Promise<void>>();

/** Test-only count; never exposes account ids or setup credentials. */
export function __pendingSetupClaimsForTests(): number {
  return accountMutationChains.size;
}

// Only revocations retry after contention. Other edits need a fresh review.
const ACCOUNT_WRITE_MAX_ATTEMPTS = 5;

function chainAccountMutation<T>(key: string, work: () => Promise<T>): Promise<T> {
  const prev = accountMutationChains.get(key) ?? Promise.resolve();
  const next = prev.then(work, work);
  const cleanup = () => {
    if (accountMutationChains.get(key) === settled) accountMutationChains.delete(key);
  };
  const settled = next.then(cleanup, cleanup);
  accountMutationChains.set(key, settled);
  return next;
}

function normalizeSections(value: unknown): AdminSection[] {
  const kept = Array.isArray(value)
    ? value.filter(
        (entry): entry is AdminSection =>
          typeof entry === "string" && (ALL_ADMIN_SECTIONS as readonly string[]).includes(entry),
      )
    : [];
  const unique = Array.from(new Set<AdminSection>([...kept, "dashboard"]));
  return ALL_ADMIN_SECTIONS.filter((section) => unique.includes(section));
}

function accountState(
  stored: StoredOfficerAccount,
  now = Date.now(),
): OfficerAccountPublic["state"] {
  if (!stored.active) return "off";
  if (
    stored.setupTokenHash !== null &&
    stored.setupExpiresAt !== null &&
    Date.parse(stored.setupExpiresAt) > now
  ) {
    return "invited";
  }
  return stored.passwordHash ? "active" : "setup_required";
}

function toPublic(stored: StoredOfficerAccount, now = Date.now()): OfficerAccountPublic {
  return {
    id: stored.id,
    email: stored.email,
    officerId: stored.officerId,
    sections: [...stored.sections],
    active: stored.active,
    state: accountState(stored, now),
    version: stored.version,
    inviteExpiresAt:
      stored.setupTokenHash !== null && stored.setupExpiresAt !== null
        ? stored.setupExpiresAt
        : null,
    sessionEpoch: stored.sessionEpoch,
    setupPending:
      stored.setupTokenHash !== null &&
      stored.setupExpiresAt !== null &&
      Date.parse(stored.setupExpiresAt) > now,
    lastSignInAt: stored.lastSignInAt,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

function toSessionAccount(stored: StoredOfficerAccount): OfficerSessionAccount {
  return {
    id: stored.id,
    email: stored.email,
    sections: [...stored.sections],
    active: stored.active,
    sessionEpoch: stored.sessionEpoch,
  };
}

function isLive(): boolean {
  // Missing live configuration must never select the in-memory officer map.
  return !isExplicitSandbox() || getWriteCapability().mode === "live";
}

type LiveClient = { baseUrl: string; serviceRoleKey: string } | null;

function liveClient(): LiveClient {
  const supabase = getSupabaseEnv();
  const serviceRoleKey = readServiceRoleKey();
  if (!supabase || !serviceRoleKey) return null;
  return { baseUrl: supabase.url.replace(/\/+$/, ""), serviceRoleKey };
}

async function liveRequest(
  client: LiveClient,
  path: string,
  method: "GET" | "POST" | "PATCH",
  body?: unknown,
): Promise<{ ok: boolean; data: unknown }> {
  if (!client) return { ok: false, data: null };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${client.baseUrl}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: client.serviceRoleKey,
        Authorization: `Bearer ${client.serviceRoleKey}`,
        ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" ? { Prefer: "return=representation" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { ok: response.ok, data };
  } catch (error) {
    logger.error("officer_account_request_failed", {
      reason: error instanceof Error ? error.message : "unknown",
    });
    return { ok: false, data: null };
  } finally {
    clearTimeout(timeout);
  }
}

function parseStoredRow(value: unknown): StoredOfficerAccount | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (
    row.council_id !== COUNCIL_ID ||
    typeof row.id !== "string" ||
    !row.id.trim() ||
    row.id.length > 128 ||
    typeof row.email !== "string" ||
    !row.email.trim() ||
    typeof row.active !== "boolean" ||
    typeof row.session_epoch !== "number" ||
    !Number.isSafeInteger(row.session_epoch) ||
    row.session_epoch < 1 ||
    typeof row.created_at !== "string" ||
    typeof row.updated_at !== "string"
  ) {
    return null;
  }
  const version = typeof row.version === "number" ? row.version : 0;
  return {
    id: row.id,
    email: row.email,
    officerId: typeof row.officer_id === "string" ? row.officer_id : null,
    sections: normalizeSections(row.sections),
    active: row.active,
    sessionEpoch: row.session_epoch,
    passwordHash: typeof row.password_hash === "string" ? row.password_hash : null,
    setupTokenHash: typeof row.setup_token_hash === "string" ? row.setup_token_hash : null,
    setupExpiresAt: typeof row.setup_expires_at === "string" ? row.setup_expires_at : null,
    lastSignInAt: typeof row.last_sign_in_at === "string" ? row.last_sign_in_at : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    // Missing generations cannot authorize a write, even against a first-generation row.
    version: Number.isSafeInteger(version) && version >= 1 ? version : 0,
  };
}

function toRowPatch(stored: StoredOfficerAccount): Record<string, unknown> {
  return {
    council_id: COUNCIL_ID,
    officer_id: stored.officerId,
    email: stored.email,
    password_hash: stored.passwordHash,
    sections: stored.sections,
    active: stored.active,
    session_epoch: stored.sessionEpoch,
    setup_token_hash: stored.setupTokenHash,
    setup_expires_at: stored.setupExpiresAt,
    last_sign_in_at: stored.lastSignInAt,
    updated_at: stored.updatedAt,
  };
}

function copyStored(stored: StoredOfficerAccount): StoredOfficerAccount {
  return { ...stored, sections: [...stored.sections] };
}

async function findStoredByEmail(email: string): Promise<StoredOfficerAccount | null | undefined> {
  const normalized = normalizeAdminEmail(email);
  if (!isLive()) {
    for (const stored of sandboxAccounts().values()) {
      if (stored.email === normalized) return copyStored(stored);
    }
    return null;
  }
  const client = liveClient();
  const result = await liveRequest(
    client,
    `admin_accounts?email=eq.${encodeURIComponent(normalized)}&council_id=eq.${COUNCIL_ID}&select=*&limit=1`,
    "GET",
  );
  if (!result.ok || !Array.isArray(result.data) || result.data.length > 1) return undefined;
  if (result.data.length === 0) return null;
  const row = result.data[0];
  const stored = parseStoredRow(row);
  if (
    !stored ||
    stored.email !== normalized ||
    (row.password_hash !== null &&
      (!stored.passwordHash || !/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(stored.passwordHash)))
  )
    return undefined;
  return stored;
}

async function findStoredBySetupHash(
  hash: string,
): Promise<StoredOfficerAccount | null | undefined> {
  if (!isLive()) {
    for (const stored of sandboxAccounts().values()) {
      if (
        typeof stored.setupTokenHash === "string" &&
        timingEqualHex(stored.setupTokenHash, hash)
      ) {
        return copyStored(stored);
      }
    }
    return null;
  }
  const client = liveClient();
  const result = await liveRequest(
    client,
    `admin_accounts?setup_token_hash=eq.${hash}&council_id=eq.${COUNCIL_ID}&select=*&limit=1`,
    "GET",
  );
  if (!result.ok || !Array.isArray(result.data) || result.data.length > 1) return undefined;
  if (result.data.length === 0) return null;
  const stored = parseStoredRow(result.data[0]);
  if (
    !stored ||
    stored.setupTokenHash !== hash ||
    !stored.setupExpiresAt ||
    !Number.isFinite(Date.parse(stored.setupExpiresAt))
  )
    return undefined;
  return stored;
}

async function readStoredById(id: string): Promise<StoredOfficerAccount | null | undefined> {
  if (!isLive()) {
    const stored = sandboxAccounts().get(id) ?? null;
    return stored ? copyStored(stored) : null;
  }
  const client = liveClient();
  const result = await liveRequest(
    client,
    `admin_accounts?id=eq.${encodeURIComponent(id)}&council_id=eq.${COUNCIL_ID}&select=*&limit=1`,
    "GET",
  );
  if (!result.ok || !Array.isArray(result.data) || result.data.length > 1) return undefined;
  if (result.data.length === 0) return null;
  const stored = parseStoredRow(result.data[0]);
  return stored?.id === id && stored.version > 0 && stored.updatedAt.trim() ? stored : undefined;
}

type AccountAuditPayload = {
  action: "account.invite" | "account.access" | "account.resend" | "account.revoke";
  before: StoredOfficerAccount | null;
  ctx: MutationCtx;
};

function accountAuditJson(
  audit: AccountAuditPayload,
  after: StoredOfficerAccount,
): Record<string, unknown> {
  return {
    actor: audit.ctx.actor,
    action: audit.action,
    entity_type: "account",
    entity_id: after.id,
    before: audit.before ? toPublic(audit.before) : null,
    after: toPublic(after),
    request_id: audit.ctx.requestId,
    ...(typeof audit.ctx.reason === "string" && audit.ctx.reason.trim()
      ? { reason: audit.ctx.reason.trim() }
      : {}),
  };
}

/**
 * M6: the live account write and its audit commit in ONE database
 * transaction (rpc/admin_save_officer_account, migration 20260929000010).
 * The audit can no longer fail after the change is already durable.
 */
async function rpcSaveAccount(
  stored: StoredOfficerAccount,
  expectedVersion: number | null,
  audit: AccountAuditPayload,
): Promise<
  { status: "ok"; stored: StoredOfficerAccount } | { status: "conflict" } | { status: "error" }
> {
  const client = liveClient();
  const payload = accountAuditJson(audit, stored);
  const result = await liveRequest(client, "rpc/admin_save_officer_account", "POST", {
    // M5: the app-generated id rides inside the payload and the returned row
    // is the invite identity; the caller never adopts an id from the row.
    p_account: { ...toRowPatch(stored), id: stored.id },
    p_expected_version: expectedVersion,
    p_actor: payload.actor,
    p_action: payload.action,
    p_request_id: payload.request_id,
    p_reason: "reason" in payload ? payload.reason : null,
    p_before: payload.before,
    p_after: payload.after,
  });
  if (!result.ok) {
    if (
      expectedVersion === null &&
      result.data &&
      typeof result.data === "object" &&
      "code" in result.data &&
      result.data.code === "23505"
    )
      return { status: "conflict" };
    return { status: "error" };
  }
  if (!Array.isArray(result.data) || result.data.length > 1) return { status: "error" };
  if (result.data.length === 0) {
    // The function returns an empty set when the version moved (update) or
    // the row failed validation (insert). Updates report a conflict so a
    // stale writer retries or refuses instead of overwriting.
    return expectedVersion === null ? { status: "error" } : { status: "conflict" };
  }
  const saved = parseStoredRow(result.data[0]);
  if (
    !saved ||
    saved.id !== stored.id ||
    saved.email !== stored.email ||
    saved.officerId !== stored.officerId ||
    saved.active !== stored.active ||
    saved.sessionEpoch !== stored.sessionEpoch ||
    !saved.updatedAt.trim() ||
    saved.version !== (expectedVersion ?? 0) + 1
  )
    return { status: "error" };
  return { status: "ok", stored: saved };
}

// Keep sandbox audit timestamps ordered even for simultaneous writes or clock rollback.
function nextSandboxStamp(previous: string): string {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

async function persistStored(
  stored: StoredOfficerAccount,
  audit: AccountAuditPayload,
): Promise<"ok" | "conflict" | "error"> {
  if (!stored.version) return "error";
  if (!isLive()) {
    // Sandbox candidate/publish (fix round 2): the caller passes an
    // unpublished candidate built from a fresh re-read. The audit runs
    // first; the map is only updated after the audit lands. A failed audit
    // publishes nothing, so a concurrent winner can never be rolled back.
    // The single mutation queue serializes same-process writers.
    stored.version += 1;
    stored.updatedAt = nextSandboxStamp(stored.updatedAt);
    if (!(await recordAccountAudit(audit.action, stored, audit.before, audit.ctx))) {
      return "error";
    }
    sandboxAccounts().set(stored.id, copyStored(stored));
    return "ok";
  }
  const saved = await rpcSaveAccount(stored, stored.version, audit);
  if (saved.status !== "ok") return saved.status;
  // Adopt the database-assigned generation and stamp so the caller's public
  // view (and any retry) builds on what is actually durable. The id is the
  // one we sent (M5): the RPC returns the inserted row, never a substitute.
  stored.version = saved.stored.version;
  stored.updatedAt = saved.stored.updatedAt;
  return "ok";
}

async function insertStored(
  stored: StoredOfficerAccount,
  audit: AccountAuditPayload,
): Promise<"ok" | "conflict" | "error"> {
  if (!isLive()) {
    // Candidate/publish: audit first, publish only after it lands.
    stored.version = 1;
    stored.updatedAt = new Date().toISOString();
    if (!(await recordAccountAudit(audit.action, stored, audit.before, audit.ctx))) {
      return "error";
    }
    sandboxAccounts().set(stored.id, copyStored(stored));
    return "ok";
  }
  // M5: the app-generated id rides inside the RPC and the returned row is
  // the invite identity, so the result never refers to an id that was never
  // inserted. Change and audit commit together (M6).
  const saved = await rpcSaveAccount(stored, null, audit);
  if (saved.status !== "ok") return saved.status;
  stored.version = saved.stored.version;
  stored.updatedAt = saved.stored.updatedAt;
  return "ok";
}

function envOwnsEmail(email: string): boolean {
  const normalized = normalizeAdminEmail(email);
  return readAdminAccounts().some(
    (account) =>
      account.username === email.trim() ||
      (typeof account.email === "string" && account.email === normalized),
  );
}

function setupExpired(stored: StoredOfficerAccount, now: number): boolean {
  return (
    stored.setupTokenHash === null ||
    stored.setupExpiresAt === null ||
    Date.parse(stored.setupExpiresAt) <= now
  );
}

/**
 * M6: reports whether the audit landed. Callers treat a false return as a
 * failed commit and roll back, so a change is never durable without its
 * audit record.
 */
async function recordAccountAudit(
  action: string,
  stored: StoredOfficerAccount,
  before: StoredOfficerAccount | null,
  ctx: MutationCtx,
): Promise<boolean> {
  try {
    await getAdminStore().appendAudit(
      action,
      "account",
      stored.id,
      before ? toPublic(before) : null,
      toPublic(stored),
      ctx,
    );
    return true;
  } catch (error) {
    logger.error("officer_account_audit_failed", {
      reason: error instanceof Error ? error.message : "unknown",
    });
    return false;
  }
}

export async function listAdminAccounts(): Promise<readonly OfficerAccountPublic[]> {
  if (!isLive()) {
    return Array.from(sandboxAccounts().values())
      .sort((left, right) => (left.createdAt < right.createdAt ? -1 : 1))
      .map((stored) => toPublic(stored));
  }
  const client = liveClient();
  const result = await liveRequest(
    client,
    `admin_accounts?council_id=eq.${COUNCIL_ID}&select=*&order=created_at.asc`,
    "GET",
  );
  if (!result.ok || !Array.isArray(result.data)) {
    throw new Error("Officer accounts are unavailable. Contact the administrator.");
  }
  const accounts: OfficerAccountPublic[] = [];
  for (const row of result.data) {
    const stored = parseStoredRow(row);
    if (!stored || !stored.version) {
      throw new Error("Officer accounts are unavailable. Contact the administrator.");
    }
    accounts.push(toPublic(stored));
  }
  return accounts;
}

export function unlinkSandboxOfficerAccounts(
  officerIds: ReadonlySet<string>,
  capture?: import("./sandbox-trash").SandboxTrashCapture,
): void {
  const accounts = sandboxAccounts();
  for (const [id, account] of accounts) {
    if (!account.officerId || !officerIds.has(account.officerId)) continue;
    capture?.link(
      "admin_accounts",
      id,
      () => accounts.get(id)?.officerId,
      (officerId) => {
        const current = accounts.get(id);
        if (!current) return;
        accounts.set(id, {
          ...current,
          officerId: officerId ?? null,
          version: current.version + 1,
          updatedAt: nextSandboxStamp(current.updatedAt),
        });
      },
    );
    accounts.set(id, {
      ...account,
      officerId: null,
      updatedAt: nextSandboxStamp(account.updatedAt),
      version: account.version + 1,
    });
  }
}

/** Finds the login account linked to an officer profile, if any (DAL3c #16). */
export async function findAccountByOfficerId(
  officerId: string,
): Promise<OfficerAccountPublic | null> {
  if (typeof officerId !== "string" || !officerId) return null;
  if (!isLive()) {
    for (const stored of sandboxAccounts().values()) {
      if (stored.officerId === officerId) return toPublic(stored);
    }
    return null;
  }
  const client = liveClient();
  const result = await liveRequest(
    client,
    `admin_accounts?officer_id=eq.${encodeURIComponent(officerId)}&council_id=eq.${COUNCIL_ID}&select=*&limit=1`,
    "GET",
  );
  if (result.ok && Array.isArray(result.data)) {
    if (result.data.length === 0) return null;
    const stored = result.data.length === 1 ? parseStoredRow(result.data[0]) : null;
    if (stored?.officerId === officerId) return toPublic(stored);
  }
  throw new Error("Officer account lookup is unavailable.");
}

export async function loadOfficerAccount(id: string): Promise<OfficerSessionAccount | null> {
  const result = await readOfficerAccountState(id);
  return result.ok ? result.account : null;
}

async function readOfficerAccountState(
  id: string,
): Promise<{ ok: true; account: OfficerSessionAccount | null } | { ok: false }> {
  if (typeof id !== "string" || id.length === 0 || id.length > 128)
    return { ok: true, account: null };
  if (!isLive()) {
    const stored = sandboxAccounts().get(id);
    return { ok: true, account: stored ? toSessionAccount(stored) : null };
  }
  const client = liveClient();
  const result = await liveRequest(
    client,
    `admin_accounts?id=eq.${encodeURIComponent(id)}&council_id=eq.${COUNCIL_ID}&select=*&limit=1`,
    "GET",
  );
  if (!result.ok || !Array.isArray(result.data) || result.data.length > 1) return { ok: false };
  if (result.data.length === 0) return { ok: true, account: null };
  const stored = parseStoredRow(result.data[0]);
  return stored?.id === id ? { ok: true, account: toSessionAccount(stored) } : { ok: false };
}

export async function inviteAdmin(
  input: unknown,
  ctx: MutationCtx,
): Promise<
  AdminResult<{
    account: OfficerAccountPublic;
    setupUrl: string;
    emailStatus: EmailStatus;
  }>
> {
  const checked = parseInviteAdminInput(input);
  if (!checked.ok) {
    return fail("invalid_input", "Invite input is invalid.", checked.fieldErrors);
  }
  const email = normalizeAdminEmail(checked.value.email);
  const officerId = checked.value.officerId;
  const sections = checked.value.sections;
  if (typeof officerId === "string") {
    const officers = await getAdminStore().listOfficers();
    if (!officers.some((officer) => officer.id === officerId)) {
      return fail("invalid_input", "Officer was not found.", {
        officerId: "Officer was not found.",
      });
    }
  }
  if (isExplicitSandbox() && envOwnsEmail(email)) {
    return fail("conflict", OFFICER_GENERIC_CONFLICT);
  }
  const primaryOwned = await primaryOwnsIdentifier(email);
  if (primaryOwned === null) {
    return fail("upstream_error", "Primary account lookup is unavailable. No changes were saved.");
  }
  if (primaryOwned) return fail("conflict", OFFICER_GENERIC_CONFLICT);
  const create = async () => {
    // Creation never edits access or rotates an existing setup link. Only a
    // reviewed, version-bound resend may invalidate the previous link.
    const existing = await findStoredByEmail(email);
    if (existing === undefined) {
      return fail("upstream_error", "Account lookup is unavailable. No changes were saved.");
    }
    if (existing) return fail("conflict", OFFICER_GENERIC_CONFLICT);
    const newToken = newSetupToken();
    const setupUrl = `/access/setup?token=${newToken}`;
    const now = new Date().toISOString();
    const stored: StoredOfficerAccount = {
      id: randomUUID(),
      email,
      officerId: officerId ?? null,
      sections,
      active: true,
      sessionEpoch: 1,
      passwordHash: null,
      setupTokenHash: hashSetupToken(newToken),
      setupExpiresAt: new Date(Date.now() + OFFICER_SETUP_TTL_MS).toISOString(),
      lastSignInAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    const inserted = await insertStored(stored, { action: "account.invite", before: null, ctx });
    if (inserted === "conflict") return fail("conflict", OFFICER_GENERIC_CONFLICT);
    if (inserted !== "ok") {
      return fail("upstream_error", "The invite could not be saved. Contact the administrator.");
    }
    return ok(getWriteCapability().mode, {
      account: toPublic(stored),
      setupUrl,
      emailStatus: await inviteEmailStatus(email, setupUrl),
    });
  };
  // Sandbox lookup and publication must share the normalized-email queue.
  // The live database enforces uniqueness across processes.
  return isLive() ? create() : chainAccountMutation(`invite:${email}`, create);
}

export type { UpdateAdminAccessInput } from "./validation";

/** Honest invite-delivery outcome (DAL3c #16). Sandbox never sends. */
export type EmailStatus = "sent" | "failed" | "not_configured" | "test_mode";

async function inviteEmailStatus(email: string, setupUrl: string): Promise<EmailStatus> {
  if (!isLive()) return "test_mode";
  try {
    const { getEmailSettings, sendEmail } = await import("./email");
    const settings = await getEmailSettings();
    if (!settings.keyConfigured) return "not_configured";
    const request = await headers();
    const origin = request.get("origin");
    if (!origin || !isAllowedRequestOrigin(origin, request.get("host"))) return "failed";
    const link = new URL(setupUrl, origin).href;
    const sent = await sendEmail({
      to: email,
      subject: "Your council admin access",
      text: `You were invited as a council admin. Set your password here: ${link}`,
    });
    return sent.ok ? "sent" : "failed";
  } catch {
    // The account is already committed. Keep its link available for manual delivery.
    return "failed";
  }
}

type AccountMutationCtx = MutationCtx & { expectedVersion?: number };

export async function updateAdminAccess(
  id: string,
  input: UpdateAdminAccessInput,
  ctx: AccountMutationCtx,
): Promise<AdminResult<OfficerAccountPublic>> {
  const checked = parseUpdateAdminAccessInput(input);
  if (!checked.ok) return fail("invalid_input", "Access input is invalid.", checked.fieldErrors);
  const expected = ctx.expectedVersion;
  if (!expected || !Number.isSafeInteger(expected) || expected < 1)
    return fail("conflict", "Reload and review this account before saving.");
  // A submitted stale form must never overwrite a newer row. Only an
  // already-reviewed revocation can follow a concurrent writer. In the
  // sandbox the contention window starts when we enter the account queue.
  const live = isLive();
  const queued = live ? undefined : sandboxAccounts().get(id);
  const queuedRevocation =
    checked.value.active === false && queued?.active && queued.version === expected;
  const attemptAccess = async (
    retry: boolean,
  ): Promise<AdminResult<OfficerAccountPublic> | "retry"> => {
    const fresh = await readStoredById(id);
    if (fresh === undefined)
      return fail("upstream_error", "Account lookup is unavailable. Reload and review.");
    if (!fresh) return fail("not_found", "Admin account was not found.");
    const changed = fresh.version !== expected;
    if (changed && !retry && !queuedRevocation)
      return fail("conflict", "Someone changed this account. Reload and review.");
    const turningOff = checked.value.active === false && fresh.active;
    if (turningOff) {
      if (normalizeAdminEmail(ctx.actor) === fresh.email) {
        return fail("forbidden", "You cannot turn off your own access.");
      }
      const reason = typeof ctx.reason === "string" ? ctx.reason.trim() : "";
      if (reason.length < 10) {
        return fail("invalid_input", "A reason is required to turn off access.", {
          reason: "Write at least 10 characters.",
        });
      }
    }
    const before = { ...fresh, sections: [...fresh.sections] };
    const candidate: StoredOfficerAccount = {
      ...fresh,
      sections: [...fresh.sections],
    };
    // Retry only the revocation. Never replay stale section grants.
    if (!changed && !retry && checked.value.sections !== undefined)
      candidate.sections = checked.value.sections;
    if (checked.value.active !== undefined) candidate.active = checked.value.active;
    const sectionsChanged =
      candidate.sections.length !== before.sections.length ||
      candidate.sections.some((section) => !before.sections.includes(section));
    const activeChanged = candidate.active !== before.active;
    if (!sectionsChanged && !activeChanged)
      return ok(getWriteCapability().mode, toPublic(candidate));
    candidate.sessionEpoch += 1;
    // H1: deactivation atomically clears the setup link so an outstanding
    // invite can never reactivate the account.
    if (turningOff) {
      candidate.setupTokenHash = null;
      candidate.setupExpiresAt = null;
    }
    const accessSaved = await persistStored(candidate, {
      action: "account.access",
      before,
      ctx,
    });
    if (accessSaved === "ok") return ok(getWriteCapability().mode, toPublic(candidate));
    if (accessSaved === "error") {
      return fail("upstream_error", "The account could not be saved. Contact the administrator.");
    }
    return turningOff
      ? "retry"
      : fail("conflict", "Someone changed this account. Reload and review.");
  };
  const save = async () => {
    for (let attempt = 0; attempt < ACCOUNT_WRITE_MAX_ATTEMPTS; attempt += 1) {
      const result = await attemptAccess(attempt > 0);
      if (result !== "retry") return result;
    }
    return fail("conflict", "Someone changed this account. Reload and review.");
  };
  return live ? save() : chainAccountMutation(id, save);
}

export async function resendInvite(
  id: string,
  ctx: AccountMutationCtx,
): Promise<
  AdminResult<{ account: OfficerAccountPublic; setupUrl: string; emailStatus: EmailStatus }>
> {
  if (!ctx.expectedVersion || !Number.isSafeInteger(ctx.expectedVersion) || ctx.expectedVersion < 1)
    return fail("conflict", "Reload and review this account before resending.");
  // A resend requires enabled access and never retries past a version conflict, so a concurrent
  // access-off always wins. Sandbox serializes on the mutation queue; live
  // relies on the RPC version CAS. Notification delivery happens after the
  // queue is released so a stalled mailer never blocks access-off/logout.
  const rotate = async (): Promise<
    AdminResult<{ candidate: StoredOfficerAccount; setupUrl: string }>
  > => {
    const stored = await readStoredById(id);
    if (stored === undefined)
      return fail("upstream_error", "Account lookup is unavailable. Reload and review.");
    if (!stored) return fail("not_found", "Admin account was not found.");
    if (ctx.expectedVersion !== stored.version)
      return fail("conflict", "Someone changed this account. Reload and review.");
    if (!stored.active) {
      return fail(
        "conflict",
        "Access for this account is turned off. Turn it back on before sending a new invite.",
      );
    }
    const before = { ...stored, sections: [...stored.sections] };
    const candidate: StoredOfficerAccount = { ...stored, sections: [...stored.sections] };
    const token = newSetupToken();
    candidate.setupTokenHash = hashSetupToken(token);
    candidate.setupExpiresAt = new Date(Date.now() + OFFICER_SETUP_TTL_MS).toISOString();
    candidate.sessionEpoch += 1;
    const resendSaved = await persistStored(candidate, {
      action: "account.resend",
      before,
      ctx,
    });
    if (resendSaved === "conflict") {
      return fail("conflict", "Someone changed this account. Reload and review.");
    }
    if (resendSaved !== "ok") {
      return fail("upstream_error", "The invite could not be saved. Contact the administrator.");
    }
    return ok(getWriteCapability().mode, {
      candidate,
      setupUrl: `/access/setup?token=${token}`,
    });
  };
  const rotated = isLive() ? await rotate() : await chainAccountMutation(id, rotate);
  if (!rotated.ok) return rotated;
  const { candidate, setupUrl } = rotated.data;
  return ok(getWriteCapability().mode, {
    account: toPublic(candidate),
    setupUrl,
    emailStatus: await inviteEmailStatus(candidate.email, setupUrl),
  });
}

export async function completeSetup(
  token: string,
  password: string,
): Promise<AdminResult<{ email: string; sessionToken: string }>> {
  if (typeof token !== "string" || token.length === 0 || token.length > 512) {
    return fail("invalid_input", OFFICER_SETUP_EXPIRED_MESSAGE, {
      token: OFFICER_SETUP_EXPIRED_MESSAGE,
    });
  }
  const tokenHash = hashSetupToken(token);
  const stored = await findStoredBySetupHash(tokenHash);
  if (stored === undefined) return fail("upstream_error", OFFICER_SETUP_UNAVAILABLE_MESSAGE);
  // H1: setup never reactivates. A revoked (inactive) account stays off even
  // with a still-valid link; reactivation is a separate super-admin action.
  if (!stored || !stored.active || setupExpired(stored, Date.now())) {
    return fail("invalid_input", OFFICER_SETUP_EXPIRED_MESSAGE, {
      token: OFFICER_SETUP_EXPIRED_MESSAGE,
    });
  }
  const checked = parseSetupPassword(password, stored.email);
  if (!checked.ok) {
    return fail(
      "invalid_input",
      checked.fieldErrors.password ?? "Use at least 12 characters.",
      checked.fieldErrors,
    );
  }
  const secret = readOfficerSessionSecret();
  if (!secret) {
    return fail("upstream_error", "Sign-in is unavailable. Try again later.");
  }
  // H2 live: single conditional claim via RPC. The function consumes the
  // token, replaces the password and bumps session_epoch only when the
  // account is active with a matching unexpired token; it returns exactly
  // one row on success.
  if (isLive()) {
    const passwordHash = await hashOfficerPassword(checked.value);
    const client = liveClient();
    const rpc = await liveRequest(client, "rpc/admin_complete_setup", "POST", {
      p_account: stored.id,
      p_token_hash: tokenHash,
      p_password_hash: passwordHash,
    });
    if (!rpc.ok || !Array.isArray(rpc.data) || rpc.data.length > 1) {
      return fail("upstream_error", OFFICER_SETUP_UNAVAILABLE_MESSAGE);
    }
    if (rpc.data.length === 0) {
      return fail("invalid_input", OFFICER_SETUP_EXPIRED_MESSAGE, {
        token: OFFICER_SETUP_EXPIRED_MESSAGE,
      });
    }
    const row = rpc.data[0];
    const claimed = parseStoredRow(row);
    // Only explicit nulls confirm consumption. The general row parser also
    // normalizes missing or malformed optional fields to null.
    if (
      !claimed ||
      claimed.id !== stored.id ||
      claimed.email !== stored.email ||
      claimed.officerId !== stored.officerId ||
      !claimed.active ||
      claimed.sessionEpoch !== stored.sessionEpoch + 1 ||
      claimed.passwordHash !== passwordHash ||
      row.setup_token_hash !== null ||
      row.setup_expires_at !== null
    ) {
      return fail("upstream_error", OFFICER_SETUP_UNAVAILABLE_MESSAGE);
    }
    // The RPC commits the sanitized audit together with the credential change.
    const { issueOfficerSession } = await import("@/lib/auth/officer-session");
    const sessionToken = issueOfficerSession(claimed.id, claimed.sessionEpoch);
    if (!sessionToken) {
      return fail("upstream_error", OFFICER_SETUP_UNAVAILABLE_MESSAGE);
    }
    return ok(getWriteCapability().mode, {
      email: claimed.email,
      sessionToken,
    });
  }
  // H2 sandbox fix round 2: hash BEFORE claiming, then recheck the token
  // inside the single mutation queue and publish the candidate only after
  // the audit lands. Only one concurrent winner; a failed audit publishes
  // nothing so it can never restore a concurrent access-off.
  const passwordHash = await hashOfficerPassword(checked.value);
  let outcome: AdminResult<{ email: string; sessionToken: string }> | null = null;
  await chainAccountMutation(stored.id, async () => {
    const current = sandboxAccounts().get(stored.id) ?? null;
    if (
      !current ||
      !current.active ||
      current.setupTokenHash !== tokenHash ||
      setupExpired(current, Date.now())
    ) {
      outcome = fail("invalid_input", OFFICER_SETUP_EXPIRED_MESSAGE, {
        token: OFFICER_SETUP_EXPIRED_MESSAGE,
      });
      return;
    }
    const before = { ...current, sections: [...current.sections] };
    const candidate: StoredOfficerAccount = { ...current, sections: [...current.sections] };
    candidate.passwordHash = passwordHash;
    candidate.setupTokenHash = null;
    candidate.setupExpiresAt = null;
    candidate.sessionEpoch += 1;
    candidate.lastSignInAt = new Date().toISOString();
    // M6: publish only after the audit lands; a failed audit publishes
    // nothing, so no credential change ever lands without its record.
    const audited = await recordAccountAudit("account.setup", candidate, before, {
      actor: candidate.email,
      requestId: randomUUID(),
    });
    if (!audited) {
      outcome = fail("upstream_error", "Sign-in is unavailable. Try again later.");
      return;
    }
    candidate.version = before.version + 1;
    candidate.updatedAt = nextSandboxStamp(before.updatedAt);
    sandboxAccounts().set(candidate.id, candidate);
    const { issueOfficerSession } = await import("@/lib/auth/officer-session");
    const sessionToken = issueOfficerSession(candidate.id, candidate.sessionEpoch);
    if (!sessionToken) {
      outcome = fail("upstream_error", "Sign-in is unavailable. Try again later.");
      return;
    }
    outcome = ok(getWriteCapability().mode, {
      email: candidate.email,
      sessionToken,
    });
  });
  return (
    outcome ??
    fail("invalid_input", OFFICER_SETUP_EXPIRED_MESSAGE, {
      token: OFFICER_SETUP_EXPIRED_MESSAGE,
    })
  );
}

export async function peekSetupToken(
  token: string,
): Promise<{ valid: true } | { valid: false; unavailable?: true }> {
  if (typeof token !== "string" || token.length === 0 || token.length > 512)
    return { valid: false };
  const stored = await findStoredBySetupHash(hashSetupToken(token));
  if (stored === undefined) return { valid: false, unavailable: true };
  if (!stored?.active || setupExpired(stored, Date.now())) return { valid: false };
  return { valid: true };
}

const officerLocks = new Map<string, { failures: number; lockedUntil: number }>();
const OFFICER_LOCK_MAX_ENTRIES = 2048;

function officerLockKey(email: string): string {
  // M2: the officer lockout realm is a normalized email hash, distinct from
  // the env username lockout realm.
  return createHash("sha256").update(normalizeAdminEmail(email)).digest("hex");
}

function pruneOfficerLocks(now: number): void {
  if (officerLocks.size < OFFICER_LOCK_MAX_ENTRIES) return;
  for (const [candidate, entry] of officerLocks) {
    if (entry.lockedUntil <= now) officerLocks.delete(candidate);
    if (officerLocks.size < OFFICER_LOCK_MAX_ENTRIES) return;
  }
  // Still full of locked entries: evict the oldest insertion.
  const first = officerLocks.keys().next();
  if (!first.done) officerLocks.delete(first.value);
}

export function isOfficerLoginLocked(email: string, now = Date.now()): boolean {
  return (officerLocks.get(officerLockKey(email))?.lockedUntil ?? 0) > now;
}

export function recordOfficerFailedLogin(email: string, now = Date.now()): void {
  pruneOfficerLocks(now);
  const key = officerLockKey(email);
  const current = officerLocks.get(key) ?? { failures: 0, lockedUntil: 0 };
  if (current.lockedUntil > now) return;
  const failures = current.failures + 1;
  officerLocks.set(key, {
    failures,
    lockedUntil:
      failures < 5 ? 0 : now + Math.min(15 * 60_000, 2 ** Math.min(failures - 5, 9) * 30_000),
  });
}

export function clearOfficerLoginFailures(email: string): void {
  officerLocks.delete(officerLockKey(email));
}

/** Test-only reset for the officer login lockout map. */
export function __resetOfficerLocksForTests(): void {
  officerLocks.clear();
}

export async function verifyOfficerCredentials(
  email: string,
  password: string,
): Promise<OfficerSessionAccount | null | undefined> {
  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    email.length > 254 ||
    password.length < 1 ||
    password.length > 256
  ) {
    await verifyOfficerPassword("invalid", DUMMY_OFFICER_HASH);
    return null;
  }
  const stored = await findStoredByEmail(email);
  if (!stored || !stored.active || !stored.passwordHash) {
    await verifyOfficerPassword(password, DUMMY_OFFICER_HASH);
    // Only a definitive rejection may advance the account's lockout counter.
    return stored === undefined ? undefined : null;
  }
  const matches = await verifyOfficerPassword(password, stored.passwordHash);
  if (!matches) return null;
  return toSessionAccount(stored);
}

export async function recordOfficerSignIn(id: string): Promise<void> {
  // Sign-in telemetry is deliberately a light, audit-free touch: it carries
  // no security state, so it skips the versioned audit RPC. A lost race here
  // only drops a timestamp, never access state. The version column is left
  // untouched on purpose; only security-state mutations bump it.
  if (!isLive()) {
    const stored = sandboxAccounts().get(id) ?? null;
    if (!stored) return;
    const next = { ...stored };
    next.lastSignInAt = new Date().toISOString();
    next.updatedAt = nextSandboxStamp(stored.updatedAt);
    sandboxAccounts().set(id, next);
    return;
  }
  const client = liveClient();
  await liveRequest(
    client,
    `admin_accounts?id=eq.${encodeURIComponent(id)}&council_id=eq.${COUNCIL_ID}`,
    "PATCH",
    {
      last_sign_in_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  );
}

/**
 * M1 fix round 2: officer logout revokes ALL sessions for that officer by
 * incrementing the durable epoch. Single-session logout is not possible with
 * the current stateless token shape; v2 accepts global revocation.
 *
 * The epoch bump is retried past version conflicts and the success is
 * reported only after the durable write (and its audit) is confirmed. A
 * failed revocation returns an error so callers never treat an unknown
 * state as revoked. Session validation has no process-local markers: it
 * rejects purely on the durable epoch/active state.
 */
export async function revokeOfficerSessions(
  id: string,
): Promise<AdminResult<{ id: string; sessionEpoch: number }>> {
  const auditCtx: MutationCtx = { actor: "officer-session", requestId: `revoke-${id}` };
  const attemptOnce = async (): Promise<AdminResult<{ id: string; sessionEpoch: number }>> => {
    const stored = await readStoredById(id);
    if (!stored) {
      return fail("upstream_error", "The sign-out could not be confirmed. Try again.");
    }
    const before = { ...stored, sections: [...stored.sections] };
    const candidate: StoredOfficerAccount = { ...stored, sections: [...stored.sections] };
    candidate.sessionEpoch += 1;
    const saved = await persistStored(candidate, {
      action: "account.revoke",
      before,
      ctx: auditCtx,
    });
    if (saved === "conflict") {
      return fail("conflict", "The account changed during sign-out. Retrying.");
    }
    if (saved !== "ok") {
      return fail("upstream_error", "The sign-out could not be confirmed. Try again.");
    }
    return ok(getWriteCapability().mode, { id, sessionEpoch: candidate.sessionEpoch });
  };
  if (!isLive()) {
    return chainAccountMutation(id, async () => {
      for (let attempt = 0; attempt < ACCOUNT_WRITE_MAX_ATTEMPTS; attempt += 1) {
        const result = await attemptOnce();
        if (result.ok) return result;
        if (!result.ok && result.error.code !== "conflict") return result;
      }
      return fail("upstream_error", "The sign-out could not be confirmed. Try again.");
    });
  }
  for (let attempt = 0; attempt < ACCOUNT_WRITE_MAX_ATTEMPTS; attempt += 1) {
    const result = await attemptOnce();
    if (result.ok) return result;
    if (!result.ok && result.error.code !== "conflict") return result;
  }
  return fail("upstream_error", "The sign-out could not be confirmed. Try again.");
}

/** Reads only the cookie selected by the same policy used when issuing it. */
export async function readOfficerSessionCookie(): Promise<string | undefined> {
  let cookieStore: Awaited<ReturnType<typeof cookies>>;
  try {
    cookieStore = await cookies();
  } catch {
    return undefined;
  }
  // Ambiguous identities (both present) are rejected in every mode.
  const plain = cookieStore.get(OFFICER_SESSION_COOKIE)?.value;
  const secure = cookieStore.get(OFFICER_SECURE_SESSION_COOKIE)?.value;
  if (plain && secure) return undefined;
  let name: string;
  try {
    const origin = resolveRequestOrigin((await headers()).get("host"));
    if (!origin) return undefined;
    name = officerSessionCookieFlagsForOrigin(origin).name;
  } catch {
    // Requestless unit callers retain the legacy policy only in isolation.
    if (!isExplicitSandbox()) return undefined;
    name = officerSessionCookieName();
  }
  return cookieStore.get(name)?.value || undefined;
}

/** Verifies a raw officer session token and loads its account (fail closed). */
export async function resolveOfficerLogoutSession(
  token: string | undefined,
): Promise<
  | { status: "invalid" }
  | { status: "unavailable"; accountId: string }
  | { status: "valid"; account: OfficerSessionAccount }
> {
  const secret = readOfficerSessionSecret();
  const session = secret ? verifyOfficerSession(token, secret) : null;
  if (!session) return { status: "invalid" };
  const result = await readOfficerAccountState(session.accountId);
  if (!result.ok) return { status: "unavailable", accountId: session.accountId };
  const account = result.account;
  if (!account || !account.active || account.sessionEpoch !== session.epoch)
    return { status: "invalid" };
  return { status: "valid", account };
}

/** Protected requests continue to reject invalid or unavailable durable state. */
export async function resolveOfficerSession(
  token: string | undefined,
): Promise<OfficerSessionAccount | null> {
  const result = await resolveOfficerLogoutSession(token);
  return result.status === "valid" ? result.account : null;
}
