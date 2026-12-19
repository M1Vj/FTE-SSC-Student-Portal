import "server-only";

import { createHmac } from "node:crypto";
import type { AdminAccess } from "./permissions";

const ADMISSION_DOMAIN = "fte-attendance-admission-v1";
export const ADMISSION_ID_PATTERN = /^[a-f0-9]{64}$/;

/** Returns true only for a 64-char lowercase hex server-derived admissionId. */
export function isValidAdminAdmissionId(value: unknown): value is string {
  return typeof value === "string" && ADMISSION_ID_PATTERN.test(value);
}

/**
 * Derives an opaque, nonsecret, domain-separated per-authentication admissionId
 * from an already-verified primary or officer session. Pure cryptographic
 * derivation only (no DB, cookie, or header lookups); never returns raw
 * credentials, tokens, secrets, or account details.
 */
export function deriveAdminAdmissionId(
  realm: "primary" | "officer",
  subject: string,
  token: string,
  secretHex: string,
): string | null {
  if (
    !ADMISSION_ID_PATTERN.test(secretHex) ||
    subject.length === 0 ||
    token.length === 0 ||
    token.trim() !== token
  ) {
    return null;
  }
  return createHmac("sha256", Buffer.from(secretHex, "hex"))
    .update(`${ADMISSION_DOMAIN}\0${realm}\0${subject}\0${token}`)
    .digest("hex");
}

/**
 * Reads the validated opaque admissionId already attached to AdminAccess at the
 * server-side authentication boundary. Never performs a second DB/auth lookup.
 */
export function readAdminAdmissionId(
  access: Pick<AdminAccess, "admissionId"> | null | undefined,
): string | null {
  return isValidAdminAdmissionId(access?.admissionId) ? access.admissionId : null;
}
