import "server-only";
import { createHash } from "node:crypto";
import {
  noticeEvidence,
  parsePrivacyNotice,
  type PrivacyNotice,
} from "@/domain/event-attendance-privacy";

export function attendanceNoticeToken(notice: PrivacyNotice | undefined): string {
  return createHash("sha256")
    .update(JSON.stringify(parsePrivacyNotice(notice ?? undefined)))
    .digest("base64url");
}

export function submittedNoticeEvidence(
  notice: PrivacyNotice | undefined,
  input: Record<string, unknown>,
) {
  const shown = parsePrivacyNotice(notice ?? undefined);
  if (
    (input.noticeToken !== undefined || (!shown.version && Object.keys(shown).length > 0)) &&
    input.noticeToken !== attendanceNoticeToken(shown)
  )
    throw new Error("Privacy notice changed. Reload and read it before submitting.");
  return noticeEvidence(shown, input);
}
