import { trustedClientThrottleKey } from "@/lib/auth/local-auth";
type Slot = { start: number; count: number };
const windows = new Map<string, Slot>();
export function attendanceRate(
  headers: Headers,
  now = Date.now(),
  event = "legacy",
  student = "unknown",
): boolean {
  const client = trustedClientThrottleKey(headers.get("x-forwarded-for"), headers.get("x-real-ip"));
  for (const [key, slot] of windows)
    if (now - slot.start >= 60_000 || now < slot.start) windows.delete(key);
  // The untrusted shared fallback represents a campus crowd, not one student.
  const keys: [string, number][] =
    client === "direct"
      ? [
          [`student:${event}:${student}`, 12],
          ["global", 12000],
        ]
      : [
          [`client:${client}:${event}:${student}`, 12],
          [`ip:${client}`, 12000],
          ["global", 24000],
        ];
  if (windows.size > 30000 || keys.some(([key, limit]) => (windows.get(key)?.count ?? 0) >= limit))
    return false;
  for (const [key] of keys) {
    const slot = windows.get(key) ?? { start: now, count: 0 };
    slot.count++;
    windows.set(key, slot);
  }
  return true;
}
