import "server-only";

import type { Message } from "@/domain/fixture";
import { logger } from "@/lib/logger";
import { getAdminStore } from "./get-store";
import { getDataMode } from "./data-mode";
import { sendEmail, getEmailSettings } from "./email";
import { fail, type AdminResult } from "./result";
import { parseFeedbackInput } from "./validation";

export {
  recordFeedbackContact,
  readFeedbackContact,
  __resetFeedbackContactsForTests,
} from "./feedback-contacts";

type RateWindow = { attempts: number; windowStart: number };

const minuteWindows = new Map<string, RateWindow>();
const hourWindows = new Map<string, RateWindow>();
const globalMinuteWindows = new Map<string, RateWindow>();
const globalHourWindows = new Map<string, RateWindow>();

/**
 * Shared fallback bucket (M7). `trustedClientThrottleKey` returns this when
 * the proxy contract is untrusted, so it identifies no single client and
 * must never carry the per-client 5/minute limit.
 */
export const SHARED_FEEDBACK_BUCKET = "direct";
const GLOBAL_FEEDBACK_KEY = "global";
/**
 * Site-wide abuse ceiling (M7). High enough that ordinary users never hit
 * it: sustained floods are capped while normal traffic always passes.
 */
export const FEEDBACK_GLOBAL_PER_MINUTE = 300;
export const FEEDBACK_GLOBAL_PER_HOUR = 2000;

function consumeWindow(
  bucket: Map<string, RateWindow>,
  key: string,
  now: number,
  limit: number,
  windowMs: number,
): boolean {
  if (bucket.size >= 2048) {
    for (const [candidate, entry] of bucket) {
      if (now - entry.windowStart >= windowMs) bucket.delete(candidate);
    }
    if (bucket.size >= 2048 && !bucket.has(key)) return false;
  }
  const slot = bucket.get(key) ?? { attempts: 0, windowStart: now };
  if (now - slot.windowStart >= windowMs || now < slot.windowStart) {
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

/**
 * Public feedback throttle (M7 fix round 2). The per-client limit is checked
 * FIRST: a rejected client consumes nothing from the site-wide ceiling, so
 * one client's flood can never deny unrelated users. Accepted submissions
 * then reserve global capacity; a global breach refunds the per-client
 * reservation. The shared `direct` fallback (untrusted proxy contract)
 * carries no per-client limit and is governed only by the ceiling.
 *
 * Limiter state is per server instance (in-process maps). That is acceptable
 * for this deployment: each instance enforces the same ceiling
 * independently, so abuse is still capped while ordinary users never hit it.
 * Documented in docs/SECURITY.md.
 */
export function checkFeedbackRate(key: string, now = Date.now()): boolean {
  if (key !== SHARED_FEEDBACK_BUCKET) {
    const minute = consumeWindow(minuteWindows, key, now, 5, 60_000);
    if (!minute) return false;
    const hour = consumeWindow(hourWindows, key, now, 30, 3_600_000);
    if (!hour) {
      const slot = minuteWindows.get(key);
      if (slot) slot.attempts = Math.max(0, slot.attempts - 1);
      return false;
    }
  }
  const globalMinute = consumeWindow(
    globalMinuteWindows,
    GLOBAL_FEEDBACK_KEY,
    now,
    FEEDBACK_GLOBAL_PER_MINUTE,
    60_000,
  );
  if (!globalMinute) {
    if (key !== SHARED_FEEDBACK_BUCKET) {
      const minuteSlot = minuteWindows.get(key);
      if (minuteSlot) minuteSlot.attempts = Math.max(0, minuteSlot.attempts - 1);
      const hourSlot = hourWindows.get(key);
      if (hourSlot) hourSlot.attempts = Math.max(0, hourSlot.attempts - 1);
    }
    return false;
  }
  const globalHour = consumeWindow(
    globalHourWindows,
    GLOBAL_FEEDBACK_KEY,
    now,
    FEEDBACK_GLOBAL_PER_HOUR,
    3_600_000,
  );
  if (!globalHour) {
    const slot = globalMinuteWindows.get(GLOBAL_FEEDBACK_KEY);
    if (slot) slot.attempts = Math.max(0, slot.attempts - 1);
    if (key !== SHARED_FEEDBACK_BUCKET) {
      const minuteSlot = minuteWindows.get(key);
      if (minuteSlot) minuteSlot.attempts = Math.max(0, minuteSlot.attempts - 1);
      const hourSlot = hourWindows.get(key);
      if (hourSlot) hourSlot.attempts = Math.max(0, hourSlot.attempts - 1);
    }
    return false;
  }
  return true;
}

/** Clears feedback throttle windows. Tests only. */
export function __resetFeedbackThrottleForTests(): void {
  minuteWindows.clear();
  hourWindows.clear();
  globalMinuteWindows.clear();
  globalHourWindows.clear();
}

export async function submitPublicFeedback(input: unknown): Promise<AdminResult<Message>> {
  const checked = parseFeedbackInput(input);
  if (!checked.ok) {
    return {
      ok: false,
      error: {
        code: "invalid_input",
        message: "Feedback is invalid.",
        fieldErrors: checked.fieldErrors,
      },
    };
  }
  if (getDataMode() === "unavailable") {
    logger.error("feedback_write_unavailable", { mode: "unavailable" });
    return fail("upstream_error", "Feedback could not be saved. Please try again.");
  }
  const store = getAdminStore();
  return store.submitFeedback(checked.value);
}

/**
 * Sends the new-feedback notification without blocking the response.
 * Failures are logged, never thrown, so the 201 stands either way.
 */
export async function notifyFeedbackReceived(message: Message): Promise<void> {
  try {
    const settings = await getEmailSettings();
    if (!settings.notifyOnFeedback || settings.emailNotifyTo.length === 0) return;
    for (const to of settings.emailNotifyTo) {
      const result = await sendEmail({
        to,
        subject: `New feedback: ${message.topic}`,
        text: `A new message arrived on the Student Portal.\n\nFrom: ${message.sender}\nTopic: ${message.topic}\n\n${message.message}`,
      });
      if (!result.ok) logger.warn("feedback_notify_failed", {});
      else break;
    }
  } catch {
    logger.warn("feedback_notify_failed", {});
  }
}
