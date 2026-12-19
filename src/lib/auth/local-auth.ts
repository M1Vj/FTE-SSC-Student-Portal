import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { logger } from "@/lib/logger";
import { hasAnySupabaseConfiguration } from "@/lib/supabase/env";
import { isValidAdminEmail, normalizeAdminEmail } from "./admin-email";

export { isValidAdminEmail, normalizeAdminEmail } from "./admin-email";

export const SESSION_COOKIE = "fte-local-admin";
export const SESSION_SECONDS = 3600;
export const IDLE_SECONDS = 1800;
export const SECURE_SESSION_COOKIE = "__Host-fte-local-admin";
const loopbackHosts = new Set(["localhost", "127.0.0.1"]);
// URL parsing normalizes alternate IPv4 and IPv6 spellings before this check.
// Keep this rejection separate from the intentionally narrow development aliases.
function isLocalProductionHost(hostname: string): boolean {
  const host = hostname.replace(/\.$/, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "0.0.0.0" ||
    host.startsWith("127.") ||
    host === "[::]" ||
    host === "[::1]" ||
    /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host) ||
    host === "[::ffff:0:0]"
  );
}
let configWarningEmitted = false;

export function reportUnavailableAdminConfig(): void {
  if (process.env.NODE_ENV !== "production" || configWarningEmitted) return;
  configWarningEmitted = true;
  logger.error("local_admin_configuration_unavailable", { reason: "missing_or_malformed" });
}

export function sessionCookieName(account: Pick<AdminAccount, "secure">): string {
  return account.secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
}

export type AuthConfig = {
  username: string;
  passwordHash: string;
  secret: string;
  origin: string;
  secure: boolean;
  sessionEpoch?: string;
};

/**
 * Deployed site origin allowlist entry. Reads `NEXT_PUBLIC_SITE_URL` (the
 * canonical public URL; same value that feeds `metadataBase`, robots, and
 * the sitemap). Returns null when unset or malformed, in which case auth
 * stays loopback-only. Never throws.
 */
export function readSiteOrigin(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.NEXT_PUBLIC_SITE_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function readAuthConfig(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): AuthConfig | null {
  const username = env.LOCAL_ADMIN_USERNAME;
  const passwordHash = env.LOCAL_ADMIN_PASSWORD_HASH;
  const secret = env.LOCAL_ADMIN_SESSION_SECRET;
  const origin = env.LOCAL_ADMIN_ORIGIN;
  if (env.LOCAL_ADMIN_EMAIL && !isValidAdminEmail(env.LOCAL_ADMIN_EMAIL)) return null;
  if (env.LOCAL_ADMIN_SESSION_EPOCH && !/^[1-9][0-9]{0,9}$/.test(env.LOCAL_ADMIN_SESSION_EPOCH))
    return null;
  if (
    !username ||
    !/^[A-Za-z0-9._-]{1,64}$/.test(username) ||
    !passwordHash ||
    !/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(passwordHash) ||
    !secret ||
    !/^[a-f0-9]{64}$/.test(secret) ||
    !origin
  )
    return null;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) return null;
    if (
      env.NODE_ENV === "production" &&
      (url.protocol !== "https:" || isLocalProductionHost(url.hostname))
    )
      return null;
    // Loopback dev address (port pinned so a stray same-host service on
    // another port is never accepted).
    if (loopbackHosts.has(url.hostname) && url.port === "3002") {
      return {
        username,
        passwordHash,
        secret,
        origin,
        secure: url.protocol === "https:",
        ...(env.LOCAL_ADMIN_SESSION_EPOCH ? { sessionEpoch: env.LOCAL_ADMIN_SESSION_EPOCH } : {}),
      };
    }
    // Deployed address: LOCAL_ADMIN_ORIGIN must exactly equal the canonical
    // site origin so admin sign-in works where the app is actually served.
    const siteOrigin = readSiteOrigin(env);
    if (siteOrigin !== null && origin === siteOrigin) {
      return {
        username,
        passwordHash,
        secret,
        origin,
        secure: url.protocol === "https:",
        ...(env.LOCAL_ADMIN_SESSION_EPOCH ? { sessionEpoch: env.LOCAL_ADMIN_SESSION_EPOCH } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export type AdminAccount = {
  /** Hosted row identity; never part of the cookie payload or HMAC format. */
  primaryId?: string;
  username: string;
  email?: string | null;
  sessionEpoch?: string;
  passwordHash: string;
  secret: string;
  /**
   * Pinned origin for the primary account. Null for the universal account,
   * which accepts localhost or 127.0.0.1 on any port outside production.
   */
  origin: string | null;
  secure: boolean;
  /** True for the any-port loopback account. */
  universal: boolean;
};

/**
 * Reads every configured local-admin account. The primary account mirrors
 * readAuthConfig exactly; the optional universal account
 * (`LOCAL_ADMIN_UNIVERSAL_USERNAME` + `LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH`,
 * same formats, shared `LOCAL_ADMIN_SESSION_SECRET`) works from localhost or
 * 127.0.0.1 on any port outside production. Never throws; returns [] when nothing valid is
 * configured. A universal entry colliding with the primary username is
 * dropped so session subjects stay unambiguous.
 */
export function readAdminAccounts(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): AdminAccount[] {
  const accounts: AdminAccount[] = [];
  const primary = readAuthConfig(env);
  if (primary) {
    accounts.push({
      username: primary.username,
      email: env.LOCAL_ADMIN_EMAIL ? normalizeAdminEmail(env.LOCAL_ADMIN_EMAIL) : null,
      ...(primary.sessionEpoch ? { sessionEpoch: primary.sessionEpoch } : {}),
      passwordHash: primary.passwordHash,
      secret: primary.secret,
      origin: primary.origin,
      secure: primary.secure,
      universal: false,
    });
  }
  if (env.NODE_ENV === "production") return accounts;
  const username = env.LOCAL_ADMIN_UNIVERSAL_USERNAME;
  const passwordHash = env.LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH;
  const secret = env.LOCAL_ADMIN_SESSION_SECRET;
  if (env.LOCAL_ADMIN_UNIVERSAL_EMAIL && !isValidAdminEmail(env.LOCAL_ADMIN_UNIVERSAL_EMAIL))
    return accounts;
  if (env.LOCAL_ADMIN_SESSION_EPOCH && !/^[1-9][0-9]{0,9}$/.test(env.LOCAL_ADMIN_SESSION_EPOCH))
    return [];
  if (
    username &&
    /^[A-Za-z0-9._-]{1,64}$/.test(username) &&
    passwordHash &&
    /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(passwordHash) &&
    secret &&
    /^[a-f0-9]{64}$/.test(secret) &&
    !accounts.some(
      (account) =>
        account.username === username ||
        (env.LOCAL_ADMIN_UNIVERSAL_EMAIL &&
          account.email === normalizeAdminEmail(env.LOCAL_ADMIN_UNIVERSAL_EMAIL)),
    )
  ) {
    accounts.push({
      username,
      email: env.LOCAL_ADMIN_UNIVERSAL_EMAIL
        ? normalizeAdminEmail(env.LOCAL_ADMIN_UNIVERSAL_EMAIL)
        : null,
      ...(env.LOCAL_ADMIN_SESSION_EPOCH ? { sessionEpoch: env.LOCAL_ADMIN_SESSION_EPOCH } : {}),
      passwordHash,
      secret,
      origin: null,
      secure: false,
      universal: true,
    });
  }
  return accounts;
}

export function isLoopbackOriginAllowed(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  if (env.NODE_ENV === "production") return false;
  const configured = env.LOCAL_ADMIN_ORIGIN ?? env.NEXT_PUBLIC_SITE_URL ?? "";
  try {
    const url = new URL(configured);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

// L1: loopback check scoped to one configured origin. The alias is allowed
// only outside production AND only when that configured origin is itself
// loopback. The runtime production flag and configured hostname both apply.
function isLoopbackAliasAllowed(configuredOrigin: string): boolean {
  if (process.env.NODE_ENV === "production") return false;
  try {
    const url = new URL(configuredOrigin);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

export function allowedOrigin(origin: string | null, config: AuthConfig): boolean {
  if (!origin) return false;
  try {
    const candidate = new URL(origin);
    if (candidate.origin !== origin) return false;
    if (
      process.env.NODE_ENV === "production" &&
      (candidate.protocol !== "https:" || isLocalProductionHost(candidate.hostname))
    )
      return false;
    // Exact match on the configured origin covers both the loopback dev
    // address and a deployed site origin.
    if (candidate.origin === config.origin) return true;
    // L1: a loopback alias is accepted only for non-production loopback dev.
    if (!isLoopbackAliasAllowed(config.origin)) return false;
    const configured = new URL(config.origin);
    return (
      loopbackHosts.has(candidate.hostname) &&
      loopbackHosts.has(configured.hostname) &&
      candidate.port === configured.port &&
      candidate.protocol === configured.protocol
    );
  } catch {
    return false;
  }
}

export function allowedRequestOrigin(
  config: AuthConfig,
  origin: string | null,
  host: string | null,
): boolean {
  if (!origin || !host) return false;
  const requestOrigin = `${new URL(config.origin).protocol}//${host}`;
  return (
    allowedOrigin(origin, config) &&
    allowedOrigin(requestOrigin, config) &&
    origin === requestOrigin
  );
}

/**
 * Origin check for one account. The primary account keeps its exact pinned
 * behavior; outside production, the universal account accepts localhost or
 * 127.0.0.1 on any port over http or https.
 */
export function allowedOriginForAccount(origin: string | null, account: AdminAccount): boolean {
  if (!origin) return false;
  if (account.universal && process.env.NODE_ENV === "production") return false;
  if (!account.universal && account.origin !== null) {
    return allowedOrigin(origin, {
      username: account.username,
      passwordHash: account.passwordHash,
      secret: account.secret,
      origin: account.origin,
      secure: account.secure,
    });
  }
  try {
    const candidate = new URL(origin);
    if (candidate.origin !== origin) return false;
    return (
      loopbackHosts.has(candidate.hostname) &&
      (candidate.protocol === "http:" || candidate.protocol === "https:")
    );
  } catch {
    return false;
  }
}

/**
 * Same-origin request check for one account. The primary account keeps its
 * exact pinned behavior; the universal account requires the Origin header to
 * equal `<scheme>://<host>` for a loopback host, so mismatched or
 * non-loopback pairs fail closed.
 */
export function allowedRequestOriginForAccount(
  account: AdminAccount,
  origin: string | null,
  host: string | null,
): boolean {
  if (!origin || !host) return false;
  if (account.universal && process.env.NODE_ENV === "production") return false;
  if (!account.universal && account.origin !== null) {
    return allowedRequestOrigin(
      {
        username: account.username,
        passwordHash: account.passwordHash,
        secret: account.secret,
        origin: account.origin,
        secure: account.secure,
      },
      origin,
      host,
    );
  }
  // L1: the loopback same-origin fallback is dev-only. In production the
  // universal account cannot sign in at all (isLoopbackSameOrigin enforces
  // the production block; localhost/127.0.0.1 aliases stay open in
  // non-production so loopback dev keeps working).
  try {
    const candidate = new URL(origin);
    if (candidate.origin !== origin) return false;
    if (!loopbackHosts.has(candidate.hostname)) return false;
    if (candidate.protocol !== "http:" && candidate.protocol !== "https:") return false;
    return origin === `${candidate.protocol}//${host}`;
  } catch {
    return false;
  }
}

export async function verifyCredentials(username: string, password: string, config: AuthConfig) {
  if (username.length > 64 || password.length < 1 || password.length > 256) return false;
  const [, salt, expected] = config.passwordHash.split("$");
  const actual = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, Buffer.from(salt, "hex"), 64, { N: 16384, r: 8, p: 1 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
  const passwordMatches = timingSafeEqual(actual, Buffer.from(expected, "hex"));
  return passwordMatches && username === config.username;
}

function signature(payload: string, config: AuthConfig) {
  return createHmac("sha256", Buffer.from(config.secret, "hex"))
    .update(
      `${config.username}\n${config.passwordHash}\n${config.origin}\n${config.sessionEpoch ?? "0"}\n${payload}`,
    )
    .digest("hex");
}

function scryptKey(password: string, saltHex: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, Buffer.from(saltHex, "hex"), 64, { N: 16384, r: 8, p: 1 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/**
 * Verifies credentials against the account with a matching username. Unknown
 * usernames still cost one scrypt so failures reveal nothing about which
 * usernames exist. Returns the matched account, or null on any failure.
 */
export async function verifyAccountCredentials(
  identifier: string,
  password: string,
  accounts: AdminAccount[],
): Promise<AdminAccount | null> {
  if (identifier.length > 254 || password.length < 1 || password.length > 256) {
    await scryptKey("invalid", "0".repeat(32));
    return null;
  }
  const normalized = normalizeAdminEmail(identifier);
  const account = accounts.find(
    (candidate) =>
      candidate.username === identifier ||
      (typeof candidate.email === "string" && candidate.email === normalized),
  );
  if (!account) {
    await scryptKey(password, "0".repeat(32));
    return null;
  }
  const [, salt, expected] = account.passwordHash.split("$");
  const actual = await scryptKey(password, salt);
  return timingSafeEqual(actual, Buffer.from(expected, "hex")) ? account : null;
}

export function createSession(config: AuthConfig, now = Math.floor(Date.now() / 1000)) {
  const payload = Buffer.from(
    JSON.stringify({
      version: 1,
      subject: "admin",
      issued: now,
      expires: now + SESSION_SECONDS,
      nonce: randomBytes(16).toString("hex"),
    }),
  ).toString("base64url");
  return `${payload}.${signature(payload, config)}`;
}

export function verifySession(
  token: string | undefined,
  config: AuthConfig,
  now = Math.floor(Date.now() / 1000),
) {
  if (!token || token.length > 1024) return false;
  if (revokedSessions.has(sessionDigest(token))) return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[a-f0-9]{64}$/.test(parts[1]))
    return false;
  if (
    !timingSafeEqual(Buffer.from(parts[1], "hex"), Buffer.from(signature(parts[0], config), "hex"))
  )
    return false;
  try {
    const value = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const validBase =
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      value.subject === "admin" &&
      Number.isSafeInteger(value.issued) &&
      Number.isSafeInteger(value.expires) &&
      value.issued <= now &&
      value.issued >= 0 &&
      value.expires > now &&
      value.expires - value.issued === SESSION_SECONDS &&
      typeof value.nonce === "string" &&
      /^[a-f0-9]{32}$/.test(value.nonce);
    if (!validBase) return false;
    if (value.version === 1)
      return Object.keys(value).sort().join(",") === "expires,issued,nonce,subject,version";
    return (
      value.version === 2 &&
      Object.keys(value).sort().join(",") === "expires,idleExpires,issued,nonce,subject,version" &&
      Number.isSafeInteger(value.idleExpires) &&
      Math.max(value.idleExpires, (sessionActivity.get(sessionDigest(token)) ?? 0) + IDLE_SECONDS) >
        now &&
      value.idleExpires - value.issued === IDLE_SECONDS
    );
  } catch {
    return false;
  }
}

const UNIVERSAL_ORIGIN_BINDING = "universal-loopback";
type LocalAdminSessionState = {
  revokedSessions: Map<string, number>;
  sessionActivity: Map<string, number>;
};
const sessionGlobal = globalThis as typeof globalThis & {
  __fteLocalAdminSessionState?: LocalAdminSessionState;
};
// Route bundles and development reloads must share revocations and idle activity.
const { revokedSessions, sessionActivity } = (sessionGlobal.__fteLocalAdminSessionState ??= {
  revokedSessions: new Map<string, number>(),
  sessionActivity: new Map<string, number>(),
});

function sessionDigest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function revokeAccountSession(
  token: string | undefined,
  accounts: AdminAccount[],
  now = Math.floor(Date.now() / 1000),
): boolean {
  if (!token || !verifyAccountSession(token, accounts, now)) return false;
  for (const [digest, expires] of revokedSessions) {
    if (expires <= now) revokedSessions.delete(digest);
  }
  revokedSessions.set(sessionDigest(token), now + SESSION_SECONDS);
  sessionActivity.delete(sessionDigest(token));
  return true;
}

export function recordAccountSessionActivity(
  token: string,
  now = Math.floor(Date.now() / 1000),
): void {
  for (const [digest, lastSeen] of sessionActivity) {
    if (lastSeen + SESSION_SECONDS <= now) sessionActivity.delete(digest);
  }
  sessionActivity.set(sessionDigest(token), now);
}

function accountSignature(payload: string, account: AdminAccount) {
  return createHmac("sha256", Buffer.from(account.secret, "hex"))
    .update(
      `${account.username}\n${account.passwordHash}\n${account.universal ? UNIVERSAL_ORIGIN_BINDING : account.origin}\n${account.sessionEpoch ?? "0"}\n${payload}`,
    )
    .digest("hex");
}

export function createAccountSession(account: AdminAccount, now = Math.floor(Date.now() / 1000)) {
  const payload = Buffer.from(
    JSON.stringify({
      version: 2,
      subject: account.username,
      issued: now,
      expires: now + SESSION_SECONDS,
      idleExpires: now + IDLE_SECONDS,
      nonce: randomBytes(16).toString("hex"),
    }),
  ).toString("base64url");
  return `${payload}.${accountSignature(payload, account)}`;
}

/**
 * Verifies a session against the account named by the payload subject. The
 * subject is selected before the HMAC check so each account's hash only ever
 * verifies its own sessions; unknown subjects fail closed. Returns the
 * owning account, or null.
 */
export function verifyAccountSession(
  token: string | undefined,
  accounts: AdminAccount[],
  now = Math.floor(Date.now() / 1000),
): AdminAccount | null {
  if (!token || token.length > 1024) return null;
  if (revokedSessions.has(sessionDigest(token))) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[a-f0-9]{64}$/.test(parts[1]))
    return null;
  let subject: unknown;
  try {
    const value: unknown = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== "expires,idleExpires,issued,nonce,subject,version" ||
      (value as { version?: unknown }).version !== 2 ||
      typeof (value as { subject?: unknown }).subject !== "string" ||
      !Number.isSafeInteger((value as { issued?: unknown }).issued) ||
      !Number.isSafeInteger((value as { expires?: unknown }).expires) ||
      (value as { issued: number }).issued > now ||
      (value as { issued: number }).issued < 0 ||
      (value as { expires: number }).expires <= now ||
      (value as { expires: number }).expires - (value as { issued: number }).issued !==
        SESSION_SECONDS ||
      !Number.isSafeInteger((value as { idleExpires?: unknown }).idleExpires) ||
      Math.max(
        (value as { idleExpires: number }).idleExpires,
        (sessionActivity.get(sessionDigest(token)) ?? 0) + IDLE_SECONDS,
      ) <= now ||
      (value as { idleExpires: number }).idleExpires - (value as { issued: number }).issued !==
        IDLE_SECONDS ||
      typeof (value as { nonce?: unknown }).nonce !== "string" ||
      !/^[a-f0-9]{32}$/.test((value as { nonce: string }).nonce)
    )
      return null;
    subject = (value as { subject: string }).subject;
  } catch {
    return null;
  }
  const account = accounts.find((candidate) => candidate.username === subject);
  if (!account) return null;
  if (
    !timingSafeEqual(
      Buffer.from(parts[1], "hex"),
      Buffer.from(accountSignature(parts[0], account), "hex"),
    )
  )
    return null;
  return account;
}

/**
 * Derives a throttle bucket key from request headers. Prefers the leftmost
 * `x-forwarded-for` entry (the client behind a proxy), falls back to
 * `x-real-ip`, then to `"direct"`. Only IPv4/IPv6-shaped tokens are accepted
 * so a spoofed header cannot create unbounded buckets; anything else maps to
 * `"direct"`. Callers pass `headers().get(...)` values, so this never throws.
 */
function isValidThrottleIp(candidate: string): boolean {
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(candidate)) return true;
  return /^[0-9a-fA-F:]{2,45}$/.test(candidate) && candidate.includes(":");
}

function normalizeThrottleIp(candidate: string): string {
  return candidate.includes(":") && !candidate.includes(".")
    ? `ip:${candidate.toLowerCase()}`
    : `ip:${candidate}`;
}

/**
 * Derives a throttle bucket key from request headers.
 * Without a verified proxy contract every caller shares `"direct"` plus a
 * global cap, so the key must never be described as per-address protection.
 * With `LOCAL_ADMIN_TRUST_PROXY=true` the RIGHTMOST untrusted hop is used:
 * the last `LOCAL_ADMIN_TRUSTED_PROXY_HOPS` entries of X-Forwarded-For are
 * the trusted proxies, and the entry before them is the client. Only
 * IPv4/IPv6-shaped tokens are accepted so a spoofed header cannot create
 * unbounded buckets; anything else maps to `"direct"`.
 */
export function clientThrottleKey(
  forwardedFor: string | null,
  realIp: string | null = null,
  trustedHops = Number.parseInt(process.env.LOCAL_ADMIN_TRUSTED_PROXY_HOPS ?? "1", 10),
): string {
  const hops = Number.isFinite(trustedHops) && trustedHops >= 1 ? Math.floor(trustedHops) : 1;
  const chain = (forwardedFor ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  // Rightmost `hops` entries were added by trusted proxies; the entry before
  // them is the client the edge saw. A lone entry is the proxy's client
  // claim (the only signal available).
  const idx = chain.length - hops - 1;
  const candidate = (idx >= 0 ? chain[idx] : chain[0]) ?? "";
  const fallback = candidate || realIp?.trim() || "";
  if (fallback && isValidThrottleIp(fallback)) return normalizeThrottleIp(fallback);
  return "direct";
}

export function trustedClientThrottleKey(
  forwardedFor: string | null,
  realIp: string | null = null,
  trustProxy = process.env.LOCAL_ADMIN_TRUST_PROXY === "true" ||
    (process.env.VERCEL === "1" && process.env.LOCAL_ADMIN_TRUST_PROXY !== "false"),
): string {
  return trustProxy ? clientThrottleKey(forwardedFor, realIp) : "direct";
}

const LOGIN_ATTEMPTS_PER_WINDOW = 5;
export function getLoginAttemptLimit(): number {
  if (process.env.NODE_ENV === "production" || hasAnySupabaseConfiguration()) {
    return LOGIN_ATTEMPTS_PER_WINDOW;
  }
  const configured = Number(process.env.LOCAL_AUTH_E2E_LOGIN_LIMIT);
  return Number.isInteger(configured) && configured >= 6 && configured <= 1000
    ? configured
    : LOGIN_ATTEMPTS_PER_WINDOW;
}

export const WRITE_ATTEMPTS_PER_WINDOW = 30;
const loginWindows = new Map<string, { attempts: number; windowStart: number }>();
function consumeWindow(
  bucket: Map<string, { attempts: number; windowStart: number }>,
  key: string,
  now: number,
  limit = LOGIN_ATTEMPTS_PER_WINDOW,
) {
  if (bucket.size >= 2048) {
    for (const [candidate, entry] of bucket) {
      if (now - entry.windowStart >= 60_000) bucket.delete(candidate);
    }
    if (bucket.size >= 2048 && !bucket.has(key)) return false;
  }
  const slot = bucket.get(key) ?? { attempts: 0, windowStart: now };
  if (now - slot.windowStart >= 60_000 || now < slot.windowStart) {
    slot.windowStart = now;
    slot.attempts = 0;
  }
  if (slot.attempts >= limit) {
    bucket.set(key, slot);
    return false;
  }
  slot.attempts += 1;
  bucket.set(key, slot);
  return true;
}

// Per-address login throttle: 5 attempts per rolling 60s window per client
// address (proxies share `"direct"` only when no IP header is present).
// The trailing `key` defaults to the legacy global bucket, so existing
// callers and tests keep their exact behavior; server actions pass
// `clientThrottleKey(...)` to isolate addresses.
export function consumeLoginAttempt(now = Date.now(), key = "global") {
  return consumeWindow(loginWindows, `login:${key}`, now, getLoginAttemptLimit());
}

type AccountLock = { failures: number; lockedUntil: number };
const accountLocks = new Map<string, AccountLock>();
const MAX_ACCOUNT_LOCKS = 2048;

function pruneAccountLocks(now: number): void {
  if (accountLocks.size < MAX_ACCOUNT_LOCKS) return;
  for (const [key, entry] of accountLocks) {
    if (entry.lockedUntil <= now) accountLocks.delete(key);
    if (accountLocks.size < MAX_ACCOUNT_LOCKS) return;
  }
  // Still full of actively locked entries: evict the oldest inserted key so
  // the map stays bounded and a flood of unknown identifiers cannot grow it.
  const oldest = accountLocks.keys().next();
  if (!oldest.done) accountLocks.delete(oldest.value);
}

function accountLockKey(identifier: string, accounts: AdminAccount[]): string {
  const email = normalizeAdminEmail(identifier);
  return (
    accounts.find(
      (account) =>
        account.username === identifier ||
        (typeof account.email === "string" && account.email === email),
    )?.username ?? "unknown"
  );
}

export function isAccountLoginLocked(
  identifier: string,
  accounts: AdminAccount[],
  now = Date.now(),
): boolean {
  return (accountLocks.get(accountLockKey(identifier, accounts))?.lockedUntil ?? 0) > now;
}

export function recordFailedAccountLogin(
  identifier: string,
  accounts: AdminAccount[],
  now = Date.now(),
): void {
  pruneAccountLocks(now);
  const key = accountLockKey(identifier, accounts);
  const current = accountLocks.get(key) ?? { failures: 0, lockedUntil: 0 };
  if (current.lockedUntil > now) return;
  const failures = current.failures + 1;
  accountLocks.set(key, {
    failures,
    lockedUntil:
      failures < 5 ? 0 : now + Math.min(15 * 60_000, 2 ** Math.min(failures - 5, 9) * 30_000),
  });
}

export function clearAccountLoginFailures(identifier: string, accounts: AdminAccount[]): void {
  accountLocks.delete(accountLockKey(identifier, accounts));
}

// Namespaced write throttle for admin mutations (e.g. PUT site-settings).
// Same rolling 60s window as the login throttle, but with a larger budget
// (WRITE_ATTEMPTS_PER_WINDOW) because signed-in officers routinely make
// several quick saves. Keyed per namespace so write traffic never shares the
// login budget, and per address via the trailing key for the same isolation.
const writeWindows = new Map<string, { attempts: number; windowStart: number }>();
export function consumeWriteAttempt(namespace: string, now = Date.now(), key = "global") {
  return consumeWindow(writeWindows, `write:${namespace}:${key}`, now, WRITE_ATTEMPTS_PER_WINDOW);
}

/**
 * Same-origin check for officer (DB-backed) admin accounts (lane DAL3b).
 * Officers have no pinned origin, so they follow the universal loopback rule:
 * the Origin header must equal `<scheme>://<host>` for a loopback host.
 * Missing or mismatched pairs fail closed.
 */
export function isLoopbackSameOrigin(origin: string | null, host: string | null): boolean {
  // L1: the loopback fallback is a non-production local-development policy
  // only. In production an explicit primary origin is required.
  if (process.env.NODE_ENV === "production") return false;
  if (!origin || !host) return false;
  try {
    const candidate = new URL(origin);
    if (candidate.origin !== origin) return false;
    if (!loopbackHosts.has(candidate.hostname)) return false;
    if (candidate.protocol !== "http:" && candidate.protocol !== "https:") return false;
    return origin === `${candidate.protocol}//${host}`;
  } catch {
    return false;
  }
}
