import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import { PrivacyDisclosure } from "@/components/public/privacy-disclosure";

const ATTENDANCE_SUMMARY =
  "The FTE SSC uses these details only for this event's attendance and clearance.";
const EXCUSE_SUMMARY =
  "The FTE SSC uses your details and any supporting file only to review your excuse.";

function sentence(text: string) {
  const trimmed = text.trim();
  const capitalised = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}

export function AttendancePrivacyNotice({
  event,
  consentId,
  excuseNotice,
  errorId,
}: {
  event: PublicAttendanceEvent;
  consentId?: string;
  excuseNotice?: string;
  errorId?: string;
}) {
  const notice = event.privacyNotice;
  const basis =
    notice?.basis === "approved-authority"
      ? "Approved authority"
      : notice?.basis === "consent"
        ? "Consent"
        : undefined;
  const purpose = sentence(
    notice?.purposes?.trim() || (excuseNotice ? EXCUSE_SUMMARY : ATTENDANCE_SUMMARY),
  );
  const collector = notice?.controller?.trim();
  return (
    <PrivacyDisclosure
      label="Attendance privacy notice"
      summary={collector ? `${purpose} Collected by ${collector}.` : purpose}
      fields={[
        { label: "Who collects", value: notice?.controller },
        { label: "Why", value: notice?.purposes },
        { label: "How long we keep it", value: notice?.retention },
        { label: "Who receives it", value: notice?.recipients },
        { label: "Your rights and contact", value: notice?.contact },
        { label: "Processing basis", value: basis },
        { label: "Authority", value: notice?.authority },
        { label: "Version", value: notice?.version },
        { label: "How we use your excuse", value: excuseNotice },
      ]}
      consentId={notice?.basis === "consent" ? consentId : undefined}
      describedById={consentId ? `${consentId}-notice` : "ea-pass-privacy"}
      errorId={errorId}
      invalid={!!errorId}
    />
  );
}
