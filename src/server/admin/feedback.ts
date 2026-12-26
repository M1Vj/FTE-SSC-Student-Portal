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

type Limit = [Map<string, RateWindow>, string, number, number];

/**
 * Reserve one attempt or return the seconds until all blocking windows reset.
 * Check every window before charging any of them. A rejected client never
 * consumes shared capacity, and the untrusted direct bucket is global only.
 * As before, these limits apply independently on each server instance.
 */
export function reserveFeedbackAttempt(key: string, now = Date.now()): number {
  const limits: Limit[] = [
    [globalMinuteWindows, GLOBAL_FEEDBACK_KEY, FEEDBACK_GLOBAL_PER_MINUTE, 60_000],
    [globalHourWindows, GLOBAL_FEEDBACK_KEY, FEEDBACK_GLOBAL_PER_HOUR, 3_600_000],
  ];
  if (key !== SHARED_FEEDBACK_BUCKET) {
    limits.push([minuteWindows, key, 5, 60_000], [hourWindows, key, 30, 3_600_000]);
  }

  let waitMs = 0;
  for (const [bucket, id, limit, duration] of limits) {
    const slot = bucket.get(id);
    if (slot && (now < slot.windowStart || now - slot.windowStart >= duration)) {
      bucket.delete(id);
    } else if (slot && slot.attempts >= limit) {
      waitMs = Math.max(waitMs, slot.windowStart + duration - now);
    }
    if (!slot && bucket.size >= 2048) {
      let earliest = Infinity;
      for (const [candidate, entry] of bucket) {
        const remaining = entry.windowStart + duration - now;
        if (remaining <= 0 || now < entry.windowStart) bucket.delete(candidate);
        else earliest = Math.min(earliest, remaining);
      }
      if (bucket.size >= 2048) waitMs = Math.max(waitMs, earliest);
    }
  }
  if (waitMs > 0) return Math.ceil(waitMs / 1000);

  for (const [bucket, id] of limits) {
    const slot = bucket.get(id) ?? { attempts: 0, windowStart: now };
    slot.attempts += 1;
    bucket.set(id, slot);
  }
  return 0;
}

export function checkFeedbackRate(key: string, now = Date.now()): boolean {
  return reserveFeedbackAttempt(key, now) === 0;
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
