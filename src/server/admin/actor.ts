import "server-only";

import { cookies, headers } from "next/headers";
import { hasAdminSession } from "@/lib/auth/require-admin";
import { readAdminAccounts, sessionCookieName, verifyAccountSession } from "@/lib/auth/local-auth";
import { resolveRequestOrigin } from "@/lib/auth/request-origin";
import { isExplicitSandbox } from "./data-mode";
import { resolvePrimaryAccounts } from "./primary-accounts";
import type { MutationCtx } from "./store";

// Idempotency/concurrency groundwork (lane B, 2026-09-28): callers may pass a
// client-supplied request id (e.g. echoed from an Idempotency-Key header).
// Untrusted input is normalized, never trusted blindly; absent/invalid values
// fall back to a fresh UUID so every mutation still carries a request id.
export type AdminActorInit = {
  requestId?: string | null;
  idempotencyKey?: string | null;
};

export type AdminActor = {
  actor: string;
  requestId: string;
  idempotencyKey?: string;
};

// MutationCtx plus an optional idempotency key. Assignable to MutationCtx, so
// existing store signatures accept it unchanged while the future mutation
// ledger (see supabase-store TODOs) can key replays off idempotencyKey.
export type IdempotentMutationCtx = MutationCtx & { idempotencyKey?: string };

const MAX_KEY_LENGTH = 128;

function cleanKeyInput(provided?: string | null): string {
  if (typeof provided !== "string") return "";
  return provided.replace(/\p{Cc}/gu, "").trim();
}

export function resolveRequestId(provided?: string | null): string {
  const candidate = cleanKeyInput(provided);
  if (candidate && candidate.length <= MAX_KEY_LENGTH) return candidate;
  return crypto.randomUUID();
}

export function normalizeIdempotencyKey(provided?: string | null): string | undefined {
  const candidate = cleanKeyInput(provided);
  if (!candidate || candidate.length > MAX_KEY_LENGTH) return undefined;
  return candidate;
}

export function withIdempotencyKey(
  ctx: MutationCtx,
  provided?: string | null,
): IdempotentMutationCtx {
  const idempotencyKey = normalizeIdempotencyKey(provided);
  return idempotencyKey ? { ...ctx, idempotencyKey } : { ...ctx };
}

export async function getAdminActor(init?: AdminActorInit): Promise<AdminActor | null> {
  if (!(await hasAdminSession())) return null;

  let accounts;
  try {
    const host = (await headers()).get("host");
    const requestOrigin = resolveRequestOrigin(host);
    if (!requestOrigin) return null;
    accounts = await resolvePrimaryAccounts(requestOrigin);
  } catch {
    // Live runtime never accepts env-only credentials as a DB-outage
    // fallback: only the explicit isolated sandbox may use the env reader.
    // Any other resolver failure resolves to no accounts (fail closed).
    if (!isExplicitSandbox()) return null;
    accounts = readAdminAccounts();
  }
  if (accounts.length === 0) return null;

  let account = accounts.length === 1 ? (accounts[0] ?? null) : null;
  if (accounts.length > 1) {
    const cookieStore = await cookies();
    account =
      accounts.find((candidate) => {
        const token = cookieStore.get(sessionCookieName(candidate))?.value;
        return verifyAccountSession(token, [candidate]) === candidate;
      }) ?? null;
  }
  if (!account) return null;

  const idempotencyKey = normalizeIdempotencyKey(init?.idempotencyKey);
  return {
    actor: account.email || account.username,
    requestId: resolveRequestId(init?.requestId ?? idempotencyKey),
    ...(idempotencyKey ? { idempotencyKey } : {}),
  };
}
