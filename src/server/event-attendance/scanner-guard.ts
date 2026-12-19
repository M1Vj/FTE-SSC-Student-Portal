import "server-only";
import { timingSafeEqual } from "node:crypto";
import { requireAdminSection, type AdminAccess } from "@/server/admin/permissions";
import { isValidAdminAdmissionId, readAdminAdmissionId } from "@/server/admin/admission";
import { isAllowedRequestOrigin } from "@/lib/auth/request-origin";
const windows = new Map<string, { time: number; count: number }>();
export const SCANNER_ADMISSION_HEADER = "x-admin-admission";

/**
 * When a client binds a scanner request to a per-authentication admissionId via
 * X-Admin-Admission, require it to match the active verified session admissionId.
 * Callers that omit the header (legacy/admin panels) remain allowed.
 */
export function assertMatchingScannerAdmission(
  request: Request,
  access: Pick<AdminAccess, "admissionId"> | null | undefined,
): void {
  const claimed = request.headers.get(SCANNER_ADMISSION_HEADER);
  if (claimed === null) return;
  const current = readAdminAdmissionId(access);
  if (!current || !isValidAdminAdmissionId(claimed)) {
    throw new Error("Session revoked.");
  }
  if (!timingSafeEqual(Buffer.from(claimed, "utf8"), Buffer.from(current, "utf8"))) {
    throw new Error("Session revoked.");
  }
}

/** Scanner throughput is per authenticated officer, not the shared campus NAT. */
export async function scannerActor(request: Request): Promise<string> {
  const access = await requireAdminSection("event-attendance");
  const origin = request.headers.get("origin");
  if (!isAllowedRequestOrigin(origin, request.headers.get("host")))
    throw new Error("This request origin is not allowed.");
  assertMatchingScannerAdmission(request, access);
  const actor = access.accountId || access.email;
  if (!actor) throw new Error("Administrator access is required.");
  const now = Date.now();
  for (const [key, slot] of windows) if (now - slot.time >= 60_000) windows.delete(key);
  const slot = windows.get(actor) ?? { time: now, count: 0 };
  if (slot.count >= 600 || windows.size > 4096) throw new Error("Too many scans. Wait a moment.");
  slot.count++;
  windows.set(actor, slot);
  return actor;
}
