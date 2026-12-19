import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_LENGTH = 16;

function scryptKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

/** Password hash in the exact local-auth format: scrypt$<salt hex>$<key hex>. */
export async function hashOfficerPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_LENGTH);
  const key = await scryptKey(password, salt);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

function parsePasswordHash(hash: string): { salt: Buffer; expected: Buffer } | null {
  const parts = hash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return null;
  const [, saltHex, keyHex] = parts as [string, string, string];
  if (!/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{128}$/.test(keyHex)) return null;
  return { salt: Buffer.from(saltHex, "hex"), expected: Buffer.from(keyHex, "hex") };
}

/** Constant-time password check; malformed hashes fail closed after a dummy scrypt. */
export async function verifyOfficerPassword(password: string, hash: string): Promise<boolean> {
  const parsed = parsePasswordHash(hash);
  if (!parsed) {
    await scryptKey("dummy-password-for-timing", randomBytes(SCRYPT_SALT_LENGTH));
    return false;
  }
  const actual = await scryptKey(password, parsed.salt);
  if (actual.length !== parsed.expected.length) return false;
  return timingSafeEqual(actual, parsed.expected);
}

/** 32 random bytes, base64url without padding. Returned to the caller exactly once. */
export function newSetupToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The setup token is stored only as this sha256 hex digest. */
export function hashSetupToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Timing-safe hex comparison for stored digests. */
export function equalHexDigest(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  if (leftBuffer.length !== rightBuffer.length) return false;
  if (leftBuffer.length === 0) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

const EMAIL_KEY_INFO = "fte-admin-email-v1";

export function readEmailKeySecret(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | null {
  const secret = env.LOCAL_ADMIN_SESSION_SECRET;
  return typeof secret === "string" && /^[a-f0-9]{64}$/.test(secret) ? secret : null;
}

/** AES-256-GCM key derived by HKDF-SHA256 from the session secret. */
export function deriveEmailKey(secretHex: string): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(secretHex, "hex"), "", EMAIL_KEY_INFO, 32));
}

export type EncryptedEmailKey = { ciphertext: string; iv: string; tag: string };

export function encryptEmailKey(apiKey: string, derivedKey: Buffer): EncryptedEmailKey {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derivedKey, iv);
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("hex"),
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
  };
}

export function decryptEmailKey(encrypted: EncryptedEmailKey, derivedKey: Buffer): string | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", derivedKey, Buffer.from(encrypted.iv, "hex"));
    decipher.setAuthTag(Buffer.from(encrypted.tag, "hex"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertext, "hex")),
      decipher.final(),
    ]);
    return plaintext.toString("utf8");
  } catch {
    return null;
  }
}

export function timingEqualHex(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "hex");
  const rightBytes = Buffer.from(right, "hex");
  if (leftBytes.length !== rightBytes.length || leftBytes.length === 0) return false;
  return timingSafeEqual(leftBytes, rightBytes);
}

/**
 * Fixed dummy scrypt hash used to equalize timing when the account (or its
 * password) is missing. Any well-formed hash works; it never matches.
 */
export const DUMMY_OFFICER_HASH = `scrypt$${"0".repeat(32)}$${"1".repeat(128)}`;
