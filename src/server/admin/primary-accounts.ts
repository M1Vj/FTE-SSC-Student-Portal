import "server-only";

import { logger } from "@/lib/logger";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import {
  isValidAdminEmail,
  normalizeAdminEmail,
  readAdminAccounts,
  type AdminAccount,
} from "@/lib/auth/local-auth";
import { isExplicitSandbox } from "@/server/admin/data-mode";

export type PrimaryAdminRow = {
  id: string;
  councilId: string;
  username: string;
  email: string | null;
  passwordHash: string;
  active: boolean;
  sessionEpoch: number;
  updatedAt: string;
};

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const HASH_PATTERN = /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/;
const SECRET_PATTERN = /^[a-f0-9]{64}$/;
const PRIMARY_COUNCIL_ID = "fte-ssc";

export function readPrimarySessionSecret(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | null {
  const secret = env.LOCAL_ADMIN_SESSION_SECRET;
  return typeof secret === "string" && SECRET_PATTERN.test(secret) ? secret : null;
}

export function parsePrimaryRow(value: unknown): PrimaryAdminRow | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  // Strict validation: exact council, UUID id, boolean active, positive safe
  // integer epoch and real timestamps. Anything malformed refuses to
  // authorize; callers fail closed.
  if (typeof row.id !== "string" || !UUID_PATTERN.test(row.id)) return null;
  if (row.council_id !== PRIMARY_COUNCIL_ID) return null;
  if (typeof row.username !== "string" || !USERNAME_PATTERN.test(row.username)) return null;
  if (typeof row.password_hash !== "string" || !HASH_PATTERN.test(row.password_hash)) {
    return null;
  }
  if (typeof row.active !== "boolean") return null;
  if (
    typeof row.session_epoch !== "number" ||
    !Number.isSafeInteger(row.session_epoch) ||
    row.session_epoch < 1
  ) {
    return null;
  }
  if (
    typeof row.updated_at !== "string" ||
    row.updated_at.length === 0 ||
    Number.isNaN(Date.parse(row.updated_at))
  ) {
    return null;
  }
  let email: string | null = null;
  if (row.email !== null && row.email !== undefined) {
    if (typeof row.email !== "string") return null;
    const trimmed = row.email.trim();
    if (trimmed.length === 0) return null;
    const normalized = normalizeAdminEmail(trimmed);
    if (!isValidAdminEmail(normalized)) return null;
    email = normalized;
  }
  const epoch: number = row.session_epoch;
  return {
    id: row.id,
    councilId: row.council_id,
    username: row.username,
    email,
    passwordHash: row.password_hash,
    active: row.active,
    sessionEpoch: epoch,
    updatedAt: row.updated_at,
  };
}

function toAccount(row: PrimaryAdminRow, secret: string, origin: string): AdminAccount {
  return {
    primaryId: row.id,
    username: row.username,
    email: row.email,
    sessionEpoch: String(row.sessionEpoch),
    passwordHash: row.passwordHash,
    secret,
    origin,
    secure: origin.toLowerCase().startsWith("https://"),
    universal: false,
  };
}

type PrimaryFetchResult = { ok: boolean; rows: PrimaryAdminRow[]; malformed: boolean };

/**
 * Fetches ALL council rows (active + disabled) for ownership decisions.
 * Login callers filter to active; ownership callers treat disabled as
 * reserved. Any unparseable entry marks malformed=true so ownership
 * resolves to unknown (null) instead of absence (false). Never throws.
 */
async function fetchPrimaryRowsWithStatus(): Promise<PrimaryFetchResult> {
  const supabase = getSupabaseEnv();
  const serviceRoleKey = readServiceRoleKey();
  if (!supabase || !serviceRoleKey) return { ok: false, rows: [], malformed: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `${supabase.url.replace(/\/+$/, "")}/rest/v1/admin_primary_accounts?council_id=eq.fte-ssc&select=*`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      },
    );
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      return { ok: false, rows: [], malformed: false };
    }
    if (!response.ok || !Array.isArray(data)) return { ok: false, rows: [], malformed: false };
    const rows: PrimaryAdminRow[] = [];
    let malformed = false;
    for (const entry of data) {
      const parsed = parsePrimaryRow(entry);
      if (!parsed) {
        malformed = true;
        continue;
      }
      rows.push(parsed);
    }
    const identifiers = new Set<string>();
    for (const row of rows) {
      for (const identifier of new Set([row.username, ...(row.email ? [row.email] : [])])) {
        if (identifiers.has(identifier)) malformed = true;
        identifiers.add(identifier);
      }
    }
    return { ok: true, rows, malformed };
  } catch {
    return { ok: false, rows: [], malformed: false };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchPrimaryRows(): Promise<PrimaryAdminRow[]> {
  const result = await fetchPrimaryRowsWithStatus();
  if (!result.ok || result.malformed) return [];
  return result.rows.filter((row) => row.active);
}

/**
 * Minimal service-role readiness probe for the primary dependency (health).
 * Selects only id with limit 1: no passwords/emails, no origin required.
 * True only when the service-role key authenticates and the table answers
 * with a JSON array. False on missing config, 401/DB error, malformed
 * JSON, network failure, or abort. Explicit sandbox skips the hosted check
 * and returns true without network. Never throws, never logs values.
 */
export async function isPrimaryStoreReady(): Promise<boolean> {
  if (isExplicitSandbox()) return true;
  const supabase = getSupabaseEnv();
  const serviceRoleKey = readServiceRoleKey();
  if (!supabase || !serviceRoleKey) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `${supabase.url.replace(/\/+$/, "")}/rest/v1/admin_primary_accounts?council_id=eq.fte-ssc&select=id&limit=1`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      },
    );
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      return false;
    }
    if (!response.ok || !Array.isArray(data)) return false;
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Request-scoped primary-account resolver (server only).
 *
 * - Explicit sandbox/tests: returns the env accounts (sandbox only).
 * - Ordinary live runtime: loads active council rows from hosted Supabase via
 *   the service-role REST pattern and pins each account to `requestOrigin` so
 *   the existing HMAC origin binding applies per domain. Never accepts
 *   env-only credentials as a DB-outage fallback: a missing secret, a failed
 *   fetch, or zero valid rows resolves to [] and callers fail closed.
 * - No long-lived caches: every call re-reads, so disabling a row, changing
 *   its password, or bumping its epoch invalidates sessions on next use.
 * - Never logs values.
 */
export async function resolvePrimaryAccounts(
  requestOrigin: string | null,
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): Promise<AdminAccount[]> {
  if (!requestOrigin) return [];
  try {
    const url = new URL(requestOrigin);
    if (url.origin !== requestOrigin) return [];
  } catch {
    return [];
  }
  if (isExplicitSandbox(env)) {
    // Sandbox/tests only: the legacy env accounts stay useful here.
    return readAdminAccounts(env);
  }
  const secret = readPrimarySessionSecret(env);
  if (!secret) {
    logger.error("primary_account_unavailable", { reason: "missing_secret" });
    return [];
  }
  const rows = await fetchPrimaryRows();
  if (rows.length === 0) {
    logger.error("primary_account_unavailable", { reason: "no_rows" });
    return [];
  }
  const seen = new Set<string>();
  const accounts: AdminAccount[] = [];
  for (const row of rows) {
    if (seen.has(row.username)) continue;
    seen.add(row.username);
    accounts.push(toAccount(row, secret, requestOrigin));
  }
  return accounts;
}

/**
 * Durable logout/revoke for a primary row: bumps session_epoch through the
 * service-role-only atomic RPC (single UPDATE ... SET session_epoch =
 * session_epoch + 1), so sessions issued before the bump fail verification
 * on every server instance and concurrent revocations cannot overwrite each
 * other. Best effort: returns false when the database cannot be reached;
 * callers still clear cookies. Never overwrites password/active state.
 */
export async function revokePrimaryAccountSessions(
  username: string,
  requestOrigin: string | null,
): Promise<boolean> {
  if (!username || !requestOrigin) return false;
  if (isExplicitSandbox()) return true;
  const supabase = getSupabaseEnv();
  const serviceRoleKey = readServiceRoleKey();
  if (!supabase || !serviceRoleKey) return false;
  const base = supabase.url.replace(/\/+$/, "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${base}/rest/v1/rpc/admin_bump_primary_session_epoch`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({ p_council_id: PRIMARY_COUNCIL_ID, p_username: username }),
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) return false;
    let updated: unknown = null;
    try {
      updated = await response.json();
    } catch {
      return false;
    }
    if (!Array.isArray(updated) || updated.length !== 1) return false;
    const row = updated[0] as Record<string, unknown>;
    return (
      typeof row.session_epoch === "number" &&
      Number.isSafeInteger(row.session_epoch) &&
      row.session_epoch >= 2
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Collision protection: true when a primary super-admin already owns the
 * username or normalized email, false when no valid hosted row matches, and
 * null when ownership is unknown (live lookup failed). Sandbox checks the
 * env accounts; live mode checks the hosted primary rows so an officer
 * invite can never shadow or elevate into primary scope. Callers must treat
 * null as unavailable and refuse writes (upstream_error); only an explicit
 * false may proceed. Never throws.
 */
export async function primaryOwnsIdentifier(identifier: string): Promise<boolean | null> {
  try {
    const normalized = normalizeAdminEmail(identifier);
    const trimmed = identifier.trim();
    if (isExplicitSandbox()) {
      return readAdminAccounts().some(
        (account) =>
          account.username === trimmed ||
          (typeof account.email === "string" && account.email === normalized),
      );
    }
    const result = await fetchPrimaryRowsWithStatus();
    if (!result.ok) return null;
    if (result.malformed) return null;
    return result.rows.some(
      (row) => row.username === trimmed || (row.email !== null && row.email === normalized),
    );
  } catch {
    return null;
  }
}
