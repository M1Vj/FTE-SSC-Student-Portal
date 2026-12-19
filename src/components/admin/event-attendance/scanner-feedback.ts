"use client";

import type { SyncAck } from "@/domain/event-pass";

export type FeedbackKind = "recorded" | "duplicate" | "pending" | "error";

export function scannerSyncStatus(acks: readonly Pick<SyncAck, "status">[]) {
  const accepted = acks.filter(({ status }) => status === "accepted").length;
  const recorded = acks.filter(({ status }) => status === "already recorded").length;
  const review = acks.length - accepted - recorded;
  const synced =
    accepted + recorded > 0 ? `Synced: ${accepted} accepted · ${recorded} already recorded.` : "";
  const reviewNote = review > 0 ? `Needs review: ${review}.` : "";
  return [synced, reviewNote].filter(Boolean).join(" ") || "Waiting to sync saved scans.";
}

export const VIBRATION: Record<FeedbackKind, number | number[]> = {
  recorded: 60,
  pending: 60,
  duplicate: [60, 80, 60],
  error: [250, 100, 250],
};

const TONES: Record<FeedbackKind, { hz: number; ms: number }[]> = {
  recorded: [{ hz: 880, ms: 80 }],
  pending: [{ hz: 880, ms: 80 }],
  duplicate: [
    { hz: 660, ms: 70 },
    { hz: 660, ms: 70 },
  ],
  error: [{ hz: 220, ms: 300 }],
};

let audio: AudioContext | null = null;

/** Must run inside a user gesture (Start camera) so browsers allow sound later. */
export function unlockAudio() {
  try {
    const Context =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    audio ??= new Context();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    audio = null;
  }
}

export function giveFeedback(kind: FeedbackKind, enabled: boolean) {
  if (!enabled) return;
  try {
    navigator.vibrate?.(VIBRATION[kind]);
  } catch {
    /* vibration unsupported */
  }
  if (!audio) return;
  let at = audio.currentTime;
  for (const tone of TONES[kind]) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = tone.hz;
    gain.gain.value = 0.15;
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + tone.ms / 1000);
    at += (tone.ms + 60) / 1000;
  }
}

/** Plain-language scanner messages with the next step for the officer. */
export function plainResult(
  message: string,
  sessionTitle: string,
): { message: string; hint?: string } {
  if (/Not registered|revoked|wrong event/i.test(message))
    return {
      message: "This pass doesn't work for this event.",
      hint: "Send the student to the help desk with their school ID.",
    };
  if (/outside the session window|Session is closed|session is now closed/i.test(message))
    return {
      message: `${sessionTitle} is closed. Scans aren't counted.`,
      hint: "Switch session, or record it later as a correction.",
    };
  if (/Too many scans/i.test(message))
    return { message: "Too many scans at once.", hint: "Wait a moment, then scan again." };
  if (/Prepare offline first/i.test(message))
    return {
      message: "This phone isn't ready for offline scanning.",
      hint: "Reconnect, then use More → Prepare offline.",
    };
  return { message: message };
}

export const FEEDBACK_KEY = "fte-scanner-feedback";
export function readFeedbackPreference(): boolean {
  try {
    return localStorage.getItem(FEEDBACK_KEY) !== "off";
  } catch {
    return true;
  }
}
export function saveFeedbackPreference(on: boolean) {
  try {
    localStorage.setItem(FEEDBACK_KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
}

export const SCAN_ACK_MS = 4000;
/** Camera frames repeat a held pass; a just-failed pass waits this long before a new request. */
export const SCAN_RETRY_HOLD_MS = 1000;
export type ScanAck<S = { studentId: string; name?: string }> = {
  token: string;
  sessionId: string;
  at: number;
  student?: S;
};
/** An acknowledgement exists only after a scan was recorded or stored on this phone. */
export function recentScanAck<T extends ScanAck<unknown>>(
  ack: T | undefined,
  token: string,
  sessionId: string,
  now: number,
  windowMs = SCAN_ACK_MS,
): T | undefined {
  return ack && ack.token === token && ack.sessionId === sessionId && now - ack.at < windowMs
    ? ack
    : undefined;
}
