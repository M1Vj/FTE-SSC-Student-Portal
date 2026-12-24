import type { AttendanceEventInput, AttendanceRecord, StudentIdentity } from "./event-attendance";
import type { NoticeEvidence } from "./event-attendance-privacy";

/** Base64 JSON of a 3 MiB file stays under the 4.5 MB deployment request body limit. */
export const MAX_EXCUSE_FILE_BYTES = 3 * 1024 * 1024;
export const EXCUSE_STATUSES = [
  "Submitted",
  "Approved",
  "Rejected",
  "Appealed",
  "Appeal approved",
  "Appeal rejected",
] as const;
export type ExcuseStatus = (typeof EXCUSE_STATUSES)[number];
/** Values within a group are OR; filled groups are AND. An empty group means any. */
export type RequiredAttendees = { mode: "all" | "filter" } & Partial<
  Record<(typeof filterFields)[number], string[]>
>;
const MAX_GROUP_VALUES = 200;
export type AttendancePolicy = {
  requiredAttendees?: RequiredAttendees;
  authorityReference?: string;
  excuseDeadline?: string;
  attachmentRetentionDays?: number;
  finePerAbsenceCentavos?: number;
  fineCapCentavos?: number | null;
};
export type ExcuseAttachment = {
  key: string;
  contentType: "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
  size: number;
};
export type ExcuseDecision = { actor: string; reason: string; at: string; approved: boolean };
/** Public decision projection: no officer identity, evidence or approval internals. */
export type PublicExcuseDecision = { reason: string; at: string; final: boolean };
export function publicExcuseDecisions(excuse: EventExcuse): PublicExcuseDecision[] {
  return [
    ...(excuse.decision
      ? [
          {
            reason: excuse.decision.reason,
            at: excuse.decision.at,
            final: excuse.decision.approved,
          },
        ]
      : []),
    ...(excuse.appealDecision
      ? [{ reason: excuse.appealDecision.reason, at: excuse.appealDecision.at, final: true }]
      : []),
  ];
}
export type EventExcuse = {
  noticeEvidence?: NoticeEvidence & { excuseNotice: string; attachmentRetentionDays: number };
  id: string;
  eventId: string;
  reference: string;
  student: StudentIdentity;
  sessionIds: string[];
  reason: string;
  status: ExcuseStatus;
  createdAt: string;
  revision: number;
  attachment?: ExcuseAttachment;
  decision?: ExcuseDecision;
  appeal?: { statement: string; at: string };
  appealDecision?: ExcuseDecision;
};
const filterFields = ["program", "year"] as const;
const normalize = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export function excuseDeadline(event: AttendanceEventInput) {
  return (
    event.excuseDeadline ??
    new Date(
      Math.max(...event.sessions.map((s) => Date.parse(s.closesAt))) + 7 * 86400_000,
    ).toISOString()
  );
}
// The submission deadline does not limit the one appeal of an initial rejection.
export function canAppealExcuse(excuse: EventExcuse) {
  return excuse.status === "Rejected" && !excuse.appeal;
}
export function parseAttendancePolicy(input: Record<string, unknown>): AttendancePolicy {
  const policy: AttendancePolicy = {};
  if (input.requiredAttendees !== undefined) {
    const filter = input.requiredAttendees;
    if (!filter || typeof filter !== "object" || Array.isArray(filter))
      throw new Error("Choose required attendees.");
    const f = filter as Record<string, unknown>;
    if (f.mode !== "all" && f.mode !== "filter") throw new Error("Choose required attendees.");
    const required: RequiredAttendees = { mode: f.mode };
    for (const field of filterFields) {
      const raw = f[field];
      if (raw === undefined || raw === null || raw === "") continue;
      // A single string is the earlier one-value shape; keep accepting it.
      const list: unknown[] = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [raw];
      if (list.length > MAX_GROUP_VALUES) throw new Error("Invalid attendee filter.");
      const values: string[] = [];
      const seen = new Set<string>();
      for (const value of list) {
        if (
          typeof value !== "string" ||
          value.length > 120 ||
          Array.from(value).some((c) => c.charCodeAt(0) < 32)
        )
          throw new Error("Invalid attendee filter.");
        const trimmed = value.trim();
        if (!trimmed || seen.has(normalize(trimmed))) continue;
        seen.add(normalize(trimmed));
        values.push(trimmed);
      }
      if (values.length) required[field] = values;
    }
    if (required.mode === "filter" && !filterFields.some((f) => required[f]?.length))
      throw new Error("Select at least one required-attendee filter.");
    policy.requiredAttendees = required;
  }
  if (input.authorityReference !== undefined) {
    if (
      typeof input.authorityReference !== "string" ||
      input.authorityReference.length > 2000 ||
      Array.from(input.authorityReference).some((c) => c.charCodeAt(0) < 32)
    )
      throw new Error("Invalid authority / policy reference.");
    policy.authorityReference = input.authorityReference.trim();
  }
  if (input.excuseDeadline !== undefined) {
    if (
      typeof input.excuseDeadline !== "string" ||
      !/(?:Z|[+-]\d{2}:\d{2})$/.test(input.excuseDeadline) ||
      !Number.isFinite(Date.parse(input.excuseDeadline))
    )
      throw new Error("Choose a valid excuse deadline with timezone.");
    policy.excuseDeadline = new Date(input.excuseDeadline).toISOString();
  }
  for (const field of [
    "attachmentRetentionDays",
    "finePerAbsenceCentavos",
    "fineCapCentavos",
  ] as const) {
    const value = input[field];
    if (value === undefined) continue;
    if (field === "fineCapCentavos" && value === null) {
      policy[field] = null;
      continue;
    }
    const min = field === "attachmentRetentionDays" ? 1 : 0;
    const max = field === "attachmentRetentionDays" ? 3650 : 100_000_000;
    if (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max)
      throw new Error(`Invalid ${field}.`);
    policy[field] = Number(value);
  }
  return policy;
}
export const POLICY_AUTHORITY_REQUIRED = "Add who approved these fines and the policy they follow.";
export const POLICY_ZERO_REQUIRED =
  "No roster students match these choices. Change them so at least one student must attend.";
/** Cross-field rules: positive fines need an authority; a filter must match a roster student. */
export function assertPolicyConsistent(event: AttendanceEventInput) {
  if ((event.finePerAbsenceCentavos ?? 0) > 0 && !event.authorityReference?.trim())
    throw new Error(POLICY_AUTHORITY_REQUIRED);
  if (event.requiredAttendees?.mode === "filter" && !requiredRoster(event).length)
    throw new Error(POLICY_ZERO_REQUIRED);
}
export function isRequiredStudent(event: AttendanceEventInput, student: StudentIdentity) {
  const roster = event.roster.find((s) => s.studentId === student.studentId);
  if (!roster) return false;
  return matchesRequiredFilter(event, roster);
}
function matchesRequiredFilter(event: AttendanceEventInput, roster: StudentIdentity) {
  const rule = event.requiredAttendees;
  return (
    !rule ||
    rule.mode === "all" ||
    filterFields.every((field) => {
      const raw: unknown = rule[field];
      const allowed = typeof raw === "string" ? [raw] : Array.isArray(raw) ? (raw as string[]) : [];
      const value = normalize(roster[field] ?? "");
      return !allowed.length || allowed.some((a) => normalize(a) === value);
    })
  );
}
export function requiredRoster(event: AttendanceEventInput) {
  return event.roster.filter((s) => matchesRequiredFilter(event, s));
}
/** Officer-facing short form; the full reference is a student bearer token. */
export function shortExcuseRef(reference: string) {
  return `…${reference.slice(-6)}`;
}
export type ExcuseAuditEntry = {
  actor: string;
  action: string;
  reason?: string | null;
  at: string;
  status?: string | null;
};
const HISTORY_LABELS: Record<string, string> = {
  "excuse-appeal": "Appeal sent",
  "excuse-attachment-purge": "File removed after retention",
};
/** Newest-first history for the officer dialog: decisions and file removal, plus submission. */
export function excuseHistory(excuse: EventExcuse, audit: readonly ExcuseAuditEntry[]) {
  const decisions = [excuse.decision, excuse.appealDecision];
  const events = audit.map((entry, index) => {
    const decision =
      entry.action === "excuse-decision"
        ? decisions[0]
        : entry.action === "excuse-appeal-decision"
          ? decisions[1]
          : undefined;
    const label =
      entry.action === "excuse-correction"
        ? `Corrected: ${entry.status ?? "decision"}`
        : (HISTORY_LABELS[entry.action] ??
          entry.status ??
          (entry.action === "excuse-appeal-decision"
            ? decision?.approved
              ? "Appeal approved"
              : "Appeal rejected"
            : decision?.approved
              ? "Approved"
              : "Rejected"));
    return {
      id: `${entry.action}:${index}:${entry.at}`,
      label,
      actor: entry.actor,
      ...(entry.actor === "student-reference" ? { actorDisplayName: "the student" } : {}),
      at: entry.at,
      reason: entry.action === "excuse-appeal" ? null : (entry.reason ?? null),
    };
  });
  events.push({
    id: `submitted:${excuse.id}`,
    label: "Submitted",
    actor: "student-reference",
    actorDisplayName: "the student",
    at: excuse.createdAt,
    reason: null,
  });
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
export function indexApprovedExcuses(
  excuses: readonly EventExcuse[],
): ReadonlyMap<string, ReadonlyMap<string, EventExcuse>> {
  const byStudent = new Map<string, Map<string, EventExcuse>>();
  for (const excuse of excuses) {
    if (excuse.status !== "Approved" && excuse.status !== "Appeal approved") continue;
    const id = excuse.student.studentId;
    let bySession = byStudent.get(id);
    if (!bySession) {
      bySession = new Map();
      byStudent.set(id, bySession);
    }
    for (const sessionId of excuse.sessionIds) {
      // Keep the first approved reference, as the previous summary lookup did.
      if (!bySession.has(sessionId)) bySession.set(sessionId, excuse);
    }
  }
  return byStudent;
}
export function sessionAbsentees(
  event: AttendanceEventInput,
  records: AttendanceRecord[],
  excuses: EventExcuse[],
  sessionId: string,
  approved = indexApprovedExcuses(excuses),
) {
  const present = new Set(
    records.filter((r) => r.sessionId === sessionId).map((r) => r.student.studentId),
  );
  return requiredRoster(event).filter(
    (student) =>
      !present.has(student.studentId) && !approved.get(student.studentId)?.has(sessionId),
  );
}
export function finesReport(
  event: AttendanceEventInput,
  records: AttendanceRecord[],
  excuses: EventExcuse[],
  preparedDevices = 0,
  now = Date.now(),
) {
  const reasons: string[] = [];
  // Future sessions are unfinished; event status alone cannot finalise their fines.
  if (event.sessions.some((s) => now < Date.parse(s.closesAt)))
    reasons.push("Sessions are still open or have not finished.");
  if (preparedDevices > 0)
    reasons.push("Prepared devices may have unsynced or needs-review attempts.");
  if (now <= Date.parse(excuseDeadline(event))) reasons.push("Students can still submit excuses.");
  if (excuses.some((e) => e.status === "Submitted" || e.status === "Appealed"))
    reasons.push("Excuses or appeals await a decision.");
  const present = new Set(records.map((r) => `${r.sessionId}:${r.student.studentId}`));
  const excused = new Set(
    excuses
      .filter((e) => e.status === "Approved" || e.status === "Appeal approved")
      .flatMap((e) => e.sessionIds.map((s) => `${s}:${e.student.studentId}`)),
  );
  const rows = requiredRoster(event).flatMap((student) => {
    const missed = event.sessions.filter(
      (s) =>
        !present.has(`${s.id}:${student.studentId}`) &&
        !excused.has(`${s.id}:${student.studentId}`),
    );
    if (!missed.length) return [];
    const uncapped = missed.length * (event.finePerAbsenceCentavos ?? 0);
    return [
      {
        student,
        sessionIds: missed.map((s) => s.id),
        sessionsMissed: missed.map((s) => s.title),
        amountCentavos:
          event.fineCapCentavos == null ? uncapped : Math.min(uncapped, event.fineCapCentavos),
      },
    ];
  });
  return {
    status: reasons.length ? ("PROVISIONAL" as const) : ("FINAL" as const),
    generatedAt: new Date(now).toISOString(),
    reasons,
    // Appeals have no deadline. An unfiled appeal cannot freeze a report forever.
    advisory: excuses.some(canAppealExcuse)
      ? "A rejected excuse can still be appealed. Refresh before collecting fines."
      : "",
    authorityReference: event.authorityReference ?? "",
    rows,
    paymentsNote: "This report does not create charges in Payments.",
  };
}
export function safeCsvCell(value: string) {
  const safe = /^[\s]*[=+@\-\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function finesCsv(report: ReturnType<typeof finesReport>) {
  const rows = [
    [
      "Report status",
      "Generated at",
      "Student ID",
      "Full name",
      "Sessions missed",
      "Amount (PHP)",
      "Authority / policy reference",
      "Warnings",
      "Payments note",
    ],
  ];
  // Preserve metadata even if every absence was excused.
  const data = report.rows.length ? report.rows : [null];
  for (const r of data)
    rows.push([
      report.status,
      report.generatedAt,
      r?.student.studentId ?? "",
      r?.student.name ?? "",
      r?.sessionsMissed.join("; ") ?? "",
      r ? (r.amountCentavos / 100).toFixed(2) : "",
      report.authorityReference,
      [...report.reasons, report.advisory].filter(Boolean).join(" "),
      report.paymentsNote,
    ]);
  return "\uFEFF" + rows.map((r) => r.map(safeCsvCell).join(",")).join("\r\n");
}
/** Time of the decision that currently stands; undecided excuses have none. */
export function excuseFinalDecisionAt(excuse: EventExcuse) {
  if (excuse.status === "Submitted" || excuse.status === "Appealed") return undefined;
  return excuse.appealDecision?.at ?? excuse.decision?.at;
}
export function excuseRetentionDays(event: AttendanceEventInput, excuse: EventExcuse) {
  return excuse.noticeEvidence?.attachmentRetentionDays ?? event.attachmentRetentionDays ?? 30;
}
export function attachmentExpired(
  event: AttendanceEventInput,
  excuse: EventExcuse,
  now = Date.now(),
) {
  const decidedAt = excuseFinalDecisionAt(excuse);
  if (!decidedAt) return false;
  return now >= Date.parse(decidedAt) + excuseRetentionDays(event, excuse) * 86400_000;
}
export function excusePrivacyNotice(retentionDays = 30) {
  return `Under RA 10173, the council uses your student details, reason and optional evidence to decide event absence excuses and appeals. Only authorized attendance officers can view submissions and private attachments. Attachments are deleted ${retentionDays} days after the final decision, during officer retention cleanup. Undecided excuses keep their attachments. Ask the council about access, correction and retention. Do not include unrelated personal or medical details.`;
}
