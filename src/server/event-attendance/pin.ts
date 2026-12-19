import { createHmac, timingSafeEqual } from "node:crypto";
export const PIN_INTERVAL = 45_000;
export const PIN_GRACE = 10_000;
export function sessionPin(secret: string, sessionId: string, now = Date.now()): string {
  const hash = createHmac("sha256", secret)
    .update(`${sessionId}:${Math.floor(now / PIN_INTERVAL)}`)
    .digest();
  return String(hash.readUInt32BE(0) % 1_000_000).padStart(6, "0");
}
export function validPin(
  secret: string,
  sessionId: string,
  pin: unknown,
  now = Date.now(),
): boolean {
  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) return false;
  const same = (expected: string) => timingSafeEqual(Buffer.from(pin), Buffer.from(expected));
  return (
    same(sessionPin(secret, sessionId, now)) ||
    (now % PIN_INTERVAL < PIN_GRACE && same(sessionPin(secret, sessionId, now - PIN_INTERVAL)))
  );
}
