import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SESSION_COOKIE, SECURE_SESSION_COOKIE } from "./local-auth";

export const OFFICER_SESSION_SECONDS = 3600;
const OFFICER_SESSION_SUBJECT = "officer";

/**
 * Officer session tokens (lane DAL3b). The cookie carries the account id and
 * session_epoch, signed with the same LOCAL_ADMIN_SESSION_SECRET as the
 * env-account sessions. Payload shape mirrors the env sessions so expiry and
 * nonce rules stay familiar; subject "officer" keeps the two kinds apart.
 */
export function readOfficerSessionSecret(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | null {
  const secret = env.LOCAL_ADMIN_SESSION_SECRET;
  return typeof secret === "string" && /^[a-f0-9]{64}$/.test(secret) ? secret : null;
}

/** Officers follow the primary env account's cookie policy: Secure + __Host- on HTTPS, plain only for loopback dev. */
export function officerSessionCookieName(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string {
  if (env.NODE_ENV === "production") return SECURE_SESSION_COOKIE;
  // A configured admin origin takes precedence over the public URL.
  for (const origin of [env.LOCAL_ADMIN_ORIGIN, env.NEXT_PUBLIC_SITE_URL]) {
    try {
      const url = new URL(origin?.trim() ?? "");
      if (url.protocol === "https:") return SECURE_SESSION_COOKIE;
      if (url.protocol === "http:") return SESSION_COOKIE;
    } catch {
      // An absent or malformed origin falls through to the canonical URL.
    }
  }
  return SESSION_COOKIE;
}

/** Cookie name plus Secure flag, mirroring sessionCookieName({ secure }). */
export function officerSessionCookieFlags(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): { name: string; secure: boolean } {
  const name = officerSessionCookieName(env);
  return { name, secure: name === SECURE_SESSION_COOKIE };
}

export function officerSessionCookieNames(): readonly string[] {
  return [SESSION_COOKIE, SECURE_SESSION_COOKIE];
}

/** Issuance and readback use the same validated serving-origin policy. */
export function officerSessionCookieFlagsForOrigin(origin: string | null): {
  name: string;
  secure: boolean;
} {
  const secure = origin?.startsWith("https://") === true;
  return { name: secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE, secure };
}

function signature(payload: string, secret: string): string {
  return createHmac("sha256", Buffer.from(secret, "hex"))
    .update(`officer-session\n${payload}`)
    .digest("hex");
}

export function signOfficerSession(
  accountId: string,
  epoch: number,
  secret: string,
  now = Math.floor(Date.now() / 1000),
): string {
  const payload = Buffer.from(
    JSON.stringify({
      subject: OFFICER_SESSION_SUBJECT,
      id: accountId,
      epoch,
      issued: now,
      expires: now + OFFICER_SESSION_SECONDS,
      nonce: randomBytes(16).toString("hex"),
    }),
  ).toString("base64url");
  return `${payload}.${signature(payload, secret)}`;
}

export function verifyOfficerSession(
  token: string | undefined,
  secret: string,
  now = Math.floor(Date.now() / 1000),
): { accountId: string; epoch: number } | null {
  if (!token || token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, provided] = parts as [string, string];
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[a-f0-9]{64}$/.test(provided)) return null;
  const expected = signature(payload, secret);
  if (!timingSafeEqual(Buffer.from(provided, "hex"), Buffer.from(expected, "hex"))) {
    return null;
  }
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
    if (
      value.subject !== OFFICER_SESSION_SUBJECT ||
      typeof value.id !== "string" ||
      value.id.length === 0 ||
      value.id.length > 128 ||
      !Number.isSafeInteger(value.epoch) ||
      !Number.isSafeInteger(value.issued) ||
      !Number.isSafeInteger(value.expires) ||
      (value.issued as number) > now ||
      (value.expires as number) <= now ||
      (value.expires as number) - (value.issued as number) !== OFFICER_SESSION_SECONDS ||
      typeof value.nonce !== "string" ||
      !/^[a-f0-9]{32}$/.test(value.nonce as string)
    ) {
      return null;
    }
    return { accountId: value.id, epoch: value.epoch as number };
  } catch {
    return null;
  }
}

export function officerSessionDigest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Signs a session when the secret is configured, else null (fail closed). */
export function issueOfficerSession(accountId: string, epoch: number): string | null {
  const secret = readOfficerSessionSecret();
  if (!secret) return null;
  return signOfficerSession(accountId, epoch, secret);
}
