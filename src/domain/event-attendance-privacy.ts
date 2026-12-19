const TEXT_FIELDS = [
  "version",
  "controller",
  "contact",
  "purposes",
  "retention",
  "authority",
  "recipients",
] as const;

export type PrivacyNotice = Partial<Record<(typeof TEXT_FIELDS)[number], string>> & {
  basis?: "consent" | "approved-authority";
};

export const DEFAULT_ATTENDANCE_PRIVACY_NOTICE = {
  version: "2026.1",
  controller: "FTE Supreme Student Council, Visayas State University",
  contact: "Contact the FTE SSC office or its official email listed on this portal.",
  purposes:
    "We use student and roster details to record event attendance, verify eligibility, and calculate fines and clearance status.",
  retention:
    "We keep the records through the end of the academic year plus one year, then delete them.",
  basis: "consent",
  authority:
    "We ask for your consent under the Data Privacy Act of 2012 (RA 10173). The council constitution governs attendance. Contact the FTE SSC office to ask about your rights or withdraw consent.",
  recipients: "Authorized FTE SSC officers and the college office for clearance only.",
} satisfies Required<PrivacyNotice>;

export class PrivacyNoticeValidationError extends Error {
  constructor(
    message: string,
    readonly field?: keyof PrivacyNotice,
  ) {
    super(message);
  }
}
export type NoticeEvidence = {
  notice: PrivacyNotice;
  noticeVersion?: string;
  action: "consent" | "notice-delivered";
  recordedAt: string;
};
export function parsePrivacyNotice(value?: unknown): PrivacyNotice {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new PrivacyNoticeValidationError("Invalid privacy notice.");
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => key !== "basis" && !TEXT_FIELDS.some((field) => field === key))
  )
    throw new PrivacyNoticeValidationError("Remove unrecognized privacy notice fields.");
  const result: PrivacyNotice = {};
  for (const field of TEXT_FIELDS) {
    if (!Object.hasOwn(input, field)) continue;
    const v = input[field];
    if (typeof v !== "string" || v.length > 2000 || /\p{Cc}/u.test(v))
      throw new PrivacyNoticeValidationError(
        `Privacy notice ${field} must be text, up to 2,000 characters without control characters.`,
        field,
      );
    const trimmed = v.trim();
    if (trimmed) result[field] = trimmed;
  }
  if (Object.hasOwn(input, "basis")) {
    if (input.basis !== "consent" && input.basis !== "approved-authority")
      throw new PrivacyNoticeValidationError("Choose a valid privacy basis.", "basis");
    result.basis = input.basis;
  }
  return result;
}
export function noticeEvidence(
  notice: PrivacyNotice | undefined,
  input: Record<string, unknown>,
  recordedAt = new Date().toISOString(),
): NoticeEvidence {
  const approved = parsePrivacyNotice(notice);
  if (input.noticeVersion !== approved.version)
    throw new Error("Privacy notice changed. Reload and read it before submitting.");
  if (approved.basis === "consent" && input.consent !== true)
    throw new Error(
      "To register using consent, select the consent checkbox or contact the attendance desk for help.",
    );
  return {
    notice: approved,
    ...(approved.version ? { noticeVersion: approved.version } : {}),
    action: approved.basis === "consent" ? "consent" : "notice-delivered",
    recordedAt,
  };
}
