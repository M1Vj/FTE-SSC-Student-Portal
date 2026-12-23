import {
  indexApprovedExcuses,
  assertPolicyConsistent,
  shortExcuseRef,
  requiredRoster,
  parseAttendancePolicy,
  type AttendancePolicy,
  type EventExcuse,
} from "./event-excuses";
import {
  parsePrivacyNotice,
  type PrivacyNotice,
  type NoticeEvidence,
} from "./event-attendance-privacy";
import { readStudentId } from "./student-id";
import { STUDENT_CSV_HEADER, studentCsvColumn } from "./student-roster-csv";
export const IDENTITY_FIELDS = ["name", "program", "year"] as const;
export const MAX_ATTENDANCE_ROSTER_ROWS = 3000;
export const MAX_ATTENDANCE_IDENTITY_FIELD_LENGTH = 120;
export type IdentityField = (typeof IDENTITY_FIELDS)[number];
export const FIELD_LABELS: Record<IdentityField | "studentId", string> = {
  studentId: "Student ID",
  name: "Full name",
  program: "Program",
  year: "Year level",
};
export type StudentIdentity = { studentId: string } & Partial<Record<IdentityField, string>>;
export type AttendanceSession = { id: string; title: string; opensAt: string; closesAt: string };
export type AttendanceEventInput = AttendancePolicy & {
  title: string;
  date: string;
  venue: string;
  description: string;
  status: "draft" | "open" | "closed";
  fields: IdentityField[];
  sessions: AttendanceSession[];
  roster: StudentIdentity[];
  registrationOpensAt?: string;
  registrationClosesAt?: string;
  selfCheckIn?: boolean;
  privacyNotice?: PrivacyNotice;
  publicEventId?: string | null;
};
export type AttendanceEvent = AttendanceEventInput & { id: string; code: string; revision: number };
export type AttendanceRecord = {
  id: string;
  eventId: string;
  sessionId: string;
  student: StudentIdentity;
  checkedAt: string;
  source: "self" | "kiosk" | "manual" | "scan" | "typed" | "offline" | "walkin";
  registrationId?: string;
  actor?: string;
  noticeEvidence?: NoticeEvidence;
};
export type PublicAttendanceEvent = Omit<
  AttendanceEvent,
  "roster" | "revision" | "id" | "publicEventId"
> & { noticeToken?: string };

export function text(value: unknown, label: string, max = 120, required = true): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    Array.from(value).some((c) => c.charCodeAt(0) < 32)
  )
    throw new Error(`${label} is invalid.`);
  const result = value.trim();
  if (required && !result) throw new Error(`${label} is required.`);
  return result;
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid input.");
  return value as Record<string, unknown>;
}
export function studentId(value: unknown): string {
  const typed = text(value, "Student ID", 64).toUpperCase();
  const id = readStudentId(typed) ?? typed;
  if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(id)) throw new Error("Student ID is invalid.");
  return id;
}
export function normalizedStudentName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}
export function maskedSubmittedStudent(student: StudentIdentity): StudentIdentity {
  return Object.fromEntries(
    Object.entries(student).map(([field, value]) => [
      field,
      field === "studentId" ? `••••${value.slice(-2)}` : `${Array.from(value)[0] ?? ""}•••`,
    ]),
  ) as StudentIdentity;
}
export function parseStudent(value: unknown, fields: readonly IdentityField[]): StudentIdentity {
  const input = object(value);
  const student: StudentIdentity = { studentId: studentId(input.studentId) };
  for (const field of IDENTITY_FIELDS) {
    if (fields.includes(field) || input[field] !== undefined)
      student[field] = text(
        input[field] ?? "",
        FIELD_LABELS[field],
        MAX_ATTENDANCE_IDENTITY_FIELD_LENGTH,
        fields.includes(field),
      );
  }
  return student;
}
export function uuid(value: unknown): string {
  const id = text(value, "Identifier", 36);
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    throw new Error("Invalid identifier.");
  return id;
}
export function parseAttendanceEvent(value: unknown): AttendanceEventInput {
  const input = object(value);
  const title = text(input.title, "Title", 160);
  const date = text(input.date, "Date", 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  )
    throw new Error("Choose a valid date.");
  if (!["draft", "open", "closed"].includes(String(input.status)))
    throw new Error("Choose a status.");
  if (!Array.isArray(input.fields)) throw new Error("Choose valid identity fields.");
  const activeFields = input.fields.filter((f) => f !== "section");
  if (activeFields.some((f) => !IDENTITY_FIELDS.includes(f)))
    throw new Error("Choose valid identity fields.");
  if (new Set(activeFields).size !== activeFields.length)
    throw new Error("Duplicate identity fields.");
  if (!Array.isArray(input.sessions) || input.sessions.length < 1 || input.sessions.length > 16)
    throw new Error("Add between 1 and 16 sessions.");
  const sessions = input.sessions.map((value) => {
    const s = object(value);
    const opensAt = text(s.opensAt, "Opening time", 35);
    const closesAt = text(s.closesAt, "Closing time", 35);
    const explicitZone = /(?:Z|[+-]\d{2}:\d{2})$/;
    if (
      !explicitZone.test(opensAt) ||
      !explicitZone.test(closesAt) ||
      !Number.isFinite(Date.parse(opensAt)) ||
      !Number.isFinite(Date.parse(closesAt)) ||
      Date.parse(opensAt) >= Date.parse(closesAt)
    )
      throw new Error("Each session needs a valid time window.");
    return {
      id: uuid(s.id),
      title: text(s.title, "Session title", 80),
      opensAt: new Date(opensAt).toISOString(),
      closesAt: new Date(closesAt).toISOString(),
    };
  });
  if (new Set(sessions.map((s) => s.id)).size !== sessions.length)
    throw new Error("Duplicate session identifiers.");
  if (!Array.isArray(input.roster) || input.roster.length > MAX_ATTENDANCE_ROSTER_ROWS)
    throw new Error("Roster supports up to 3,000 students.");
  const roster = input.roster.map((s) => parseStudent(s, []));
  if (new Set(roster.map((s) => s.studentId)).size !== roster.length)
    throw new Error("Duplicate roster student ID.");
  if (typeof input.description !== "string" || input.description.length > 2000)
    throw new Error("Description is too long.");
  const registrationOpensAt = String(input.registrationOpensAt ?? sessions[0]!.opensAt);
  const registrationClosesAt = String(input.registrationClosesAt ?? sessions[0]!.closesAt);
  if (
    ![registrationOpensAt, registrationClosesAt].every(
      (s) => /(?:Z|[+-]\d{2}:\d{2})$/.test(s) && Number.isFinite(Date.parse(s)),
    ) ||
    Date.parse(registrationOpensAt) >= Date.parse(registrationClosesAt)
  )
    throw new Error("Registration needs a valid separate time window.");
  if (input.selfCheckIn !== undefined && typeof input.selfCheckIn !== "boolean")
    throw new Error("Invalid check-in mode.");
  const parsed: AttendanceEventInput = {
    ...parseAttendancePolicy(input),
    title,
    date,
    venue: text(input.venue, "Venue", 200, false),
    description: input.description.trim(),
    status: input.status as AttendanceEventInput["status"],
    fields:
      roster.length && !activeFields.includes("name") ? ["name", ...activeFields] : activeFields,
    sessions,
    roster,
    registrationOpensAt: new Date(registrationOpensAt).toISOString(),
    registrationClosesAt: new Date(registrationClosesAt).toISOString(),
    selfCheckIn: input.selfCheckIn === true,
    privacyNotice: parsePrivacyNotice(input.privacyNotice),
    ...(input.publicEventId !== undefined
      ? {
          publicEventId:
            input.publicEventId === null || input.publicEventId === ""
              ? null
              : text(input.publicEventId, "Public event", 120),
        }
      : {}),
  };
  assertPolicyConsistent(parsed);
  return parsed;
}
export function sessionOpen(
  event: AttendanceEventInput,
  session: AttendanceSession,
  now: number,
): boolean {
  return (
    event.status === "open" &&
    now >= Date.parse(session.opensAt) &&
    now < Date.parse(session.closesAt)
  );
}
export function checkStudent(
  event: AttendanceEventInput,
  sessionId: string,
  value: unknown,
  source: AttendanceRecord["source"],
  now: number,
): StudentIdentity {
  if (event.status === "draft") throw new Error("Event was not found.");
  const session = event.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error("Session was not found.");
  if (source !== "manual" && !sessionOpen(event, session, now))
    throw new Error("Check-in is outside the session window or closed.");
  const id = studentId(object(value).studentId);
  const roster = event.roster.find((s) => s.studentId === id);
  if (event.roster.length && !roster)
    throw new Error("Student ID is not on the event roster. Ask an officer for help.");
  // Kiosk deliberately accepts only an ID; a roster can supply other details.
  const activeFields = event.fields.filter((f): f is IdentityField => IDENTITY_FIELDS.includes(f));
  const selected = Object.fromEntries(
    ["studentId", ...activeFields].map((key) => [key, object(value)[key]]),
  );
  return parseStudent(
    source === "kiosk" ? (roster ?? { studentId: id }) : selected,
    source === "kiosk" ? [] : activeFields,
  );
}
export function publicEvent(event: AttendanceEvent): PublicAttendanceEvent | null {
  if (event.status === "draft") return null;
  const activeFields = event.fields.filter((f): f is IdentityField => IDENTITY_FIELDS.includes(f));
  return {
    code: event.code,
    title: event.title,
    date: event.date,
    venue: event.venue,
    description: event.description,
    status: event.status,
    fields:
      event.roster?.length && !activeFields.includes("name")
        ? ["name", ...activeFields]
        : activeFields,
    sessions: event.sessions,
    registrationOpensAt: event.registrationOpensAt,
    registrationClosesAt: event.registrationClosesAt,
    selfCheckIn: event.selfCheckIn === true,
    excuseDeadline: event.excuseDeadline,
    attachmentRetentionDays: event.attachmentRetentionDays,
    privacyNotice: parsePrivacyNotice(event.privacyNotice ?? undefined),
  };
}
export function maskedConfirmation(record: AttendanceRecord, duplicate: boolean) {
  return {
    duplicate,
    checkedAt: record.checkedAt,
    studentId: `••••${record.student.studentId.length > 2 ? record.student.studentId.slice(-2) : ""}`,
    name: record.student.name ? `${Array.from(record.student.name)[0]}•••` : undefined,
  };
}
export function attendanceSummary(
  event: AttendanceEvent,
  records: AttendanceRecord[],
  excuses: EventExcuse[] = [],
  approved = indexApprovedExcuses(excuses),
) {
  const required = new Set(requiredRoster(event).map((s) => s.studentId));
  const students = new Map(
    event.roster.filter((s) => required.has(s.studentId)).map((s) => [s.studentId, s]),
  );
  const bySessionStudent = new Map(
    records.map((r) => [`${r.sessionId}:${r.student.studentId}`, r]),
  );
  for (const r of records)
    if (!students.has(r.student.studentId)) students.set(r.student.studentId, r.student);
  return [...students.values()].map((student) => ({
    student,
    required: required.has(student.studentId),
    sessions: event.sessions.map((session) => {
      const present = bySessionStudent.has(`${session.id}:${student.studentId}`);
      const excuse =
        !present && required.has(student.studentId)
          ? approved.get(student.studentId)?.get(session.id)
          : undefined;
      return {
        sessionId: session.id,
        title: session.title,
        record: bySessionStudent.get(`${session.id}:${student.studentId}`),
        status: present
          ? "Present"
          : !required.has(student.studentId)
            ? "Not required"
            : excuse
              ? "Excused"
              : "Absent",
        ...(excuse?.reference ? { excuseRef: shortExcuseRef(excuse.reference) } : {}),
      };
    }),
  }));
}
export type AbsenceFilter = "" | "unexcused" | "excused";
/** Absentees: All lists Absent and Excused; the other options narrow to one. */
export function matchesAbsence(status: string, absence: string) {
  if (absence === "unexcused") return status === "Absent";
  if (absence === "excused") return status === "Excused";
  return status === "Absent" || status === "Excused";
}
export type SessionCounts = {
  present: number;
  absent: number;
  excused: number;
  notRequired: number;
};
export function sessionCounts(
  event: AttendanceEvent,
  summary: ReturnType<typeof attendanceSummary>,
  records: readonly AttendanceRecord[],
  sessionId: string,
): SessionCounts {
  const status = (s: string) =>
    summary.filter((r) => r.sessions.find((c) => c.sessionId === sessionId)?.status === s).length;
  return {
    present: records.filter((r) => r.sessionId === sessionId).length,
    absent: status("Absent"),
    excused: status("Excused"),
    notRequired: event.roster.length - requiredRoster(event).length,
  };
}
/** "AM In: 38 present · 3 absent · 1 excused · 270 not required". */
export function absenteeCaption(title: string, counts: SessionCounts, provisional: boolean) {
  return [
    `${title}: ${counts.present} present`,
    `${counts.absent} ${provisional ? "not recorded (provisional)" : "absent"}`,
    `${counts.excused} excused`,
    ...(counts.notRequired ? [`${counts.notRequired} not required`] : []),
  ].join(" · ");
}
function csvCell(value: string): string {
  const safe = /^[\s]*[=+@\-\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function absenteeWarnings(event: AttendanceEvent, preparedDevices = 0, now = Date.now()) {
  const warnings: string[] = [];
  if (event.sessions.some((s) => now < Date.parse(s.closesAt)))
    warnings.push("Provisional: sessions are still open or have not finished.");
  if (preparedDevices)
    warnings.push(
      `Provisional: ${preparedDevices} prepared device(s) may have unsynced or needs-review attempts. Reconcile and clear every device before finalising absentees.`,
    );
  return warnings;
}
export function attendanceCsv(
  event: AttendanceEvent,
  records: AttendanceRecord[],
  preparedDevices = 0,
  excuses: EventExcuse[] = [],
): string {
  const warnings = absenteeWarnings(event, preparedDevices);
  const rows = [
    [
      "Student ID",
      "Full name",
      "Program",
      "Year",
      "Session",
      "Status",
      "Time",
      "Source",
      "Absentee warning",
    ],
  ];
  for (const row of attendanceSummary(event, records, excuses))
    for (const s of row.sessions) {
      if (!row.required && !s.record) continue;
      rows.push([
        row.student.studentId,
        row.student.name ?? "",
        row.student.program ?? "",
        row.student.year ?? "",
        s.title,
        s.status === "Absent" && warnings.length ? "Not recorded (provisional)" : s.status,
        s.record?.checkedAt ?? "",
        s.record?.source ?? "",
        warnings.join(" "),
      ]);
    }
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
/** RFC-4180 quoted cells, CRLF and pasted TSV. Header is mandatory; no padding after quotes. */
export function parseRosterCsv(input: string): StudentIdentity[] {
  if (input.length > 500_000) throw new Error("Roster file is too large.");
  const delimiter = input.split(/\r?\n/, 1)[0]?.includes("\t") ? "\t" : ",";
  const rows: { line: number; cells: string[] }[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  let line = 1;
  let start = 1;
  const quoteError = (message: string) =>
    new Error(`Row ${start}, column ${row.length + 1}: ${message}`);
  const source = input.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (closedQuote && c !== delimiter && c !== "\n" && c !== "\r")
      throw quoteError("Malformed CSV quote.");
    if (c === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (quoted) {
        quoted = false;
        closedQuote = true;
      } else if (!cell) quoted = true;
      else throw quoteError("Malformed CSV quote.");
    } else if (c === delimiter && !quoted) {
      row.push(cell);
      cell = "";
      closedQuote = false;
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((s) => s.trim())) rows.push({ line: start, cells: row });
      row = [];
      cell = "";
      closedQuote = false;
      start = ++line;
    } else {
      if (c === "\n" || (c === "\r" && source[i + 1] !== "\n")) line++;
      cell += c;
    }
  }
  if (quoted) throw quoteError("Unclosed CSV quote.");
  row.push(cell);
  if (row.some((s) => s.trim())) rows.push({ line: start, cells: row });
  const first = rows.shift();
  const header = first?.cells.map((s) => s.trim());
  if (!first || !header?.some((cell) => studentCsvColumn(cell) === "studentId"))
    throw new Error(
      `Row ${first?.line ?? 1}: studentId column is missing. Use headers: ${STUDENT_CSV_HEADER}.`,
    );
  const seenHeaders = new Set<string>();
  const columns = header.map((cell, i) => {
    if (cell.toLowerCase() === "college" || cell.toLowerCase() === "section") return undefined;
    const position = `Row ${first.line}, column ${i + 1}`;
    const key = studentCsvColumn(cell);
    if (!key)
      throw new Error(`${position}: Unknown header "${cell}". Use headers: ${STUDENT_CSV_HEADER}.`);
    if (seenHeaders.has(key)) throw new Error(`${position}: Duplicate ${key} header.`);
    seenHeaders.add(key);
    return key;
  });
  if (rows.length > MAX_ATTENDANCE_ROSTER_ROWS)
    throw new Error(
      `Roster supports up to ${MAX_ATTENDANCE_ROSTER_ROWS.toLocaleString("en-US")} students.`,
    );
  const seenStudents = new Map<string, string>();
  return rows.map(({ line, cells }) => {
    if (cells.length !== columns.length)
      throw new Error(
        `Row ${line}, column ${Math.min(cells.length, columns.length) + 1}: Expected ${columns.length} columns.`,
      );
    const value: Record<string, string> = Object.fromEntries(
      columns.flatMap((key, i) => (key ? [[key, cells[i]!]] : [])),
    );
    const typedId = value.studentId!.trim();
    let student: StudentIdentity;
    try {
      student = parseStudent(value, []);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw new Error(`Row ${line}: ${error.message}`);
    }
    const earlier = seenStudents.get(student.studentId);
    if (earlier !== undefined)
      throw new Error(
        earlier.toUpperCase() === typedId.toUpperCase()
          ? `Row ${line}: Duplicate roster student ID.`
          : `Row ${line}: Duplicate roster student ID. ${typedId} and ${earlier} are the same student.`,
      );
    seenStudents.set(student.studentId, typedId);
    return student;
  });
}

export const WALKIN_REASONS = {
  "no-phone": "No phone or dead battery",
  "not-registered": "Didn't register",
  "pass-broken": "Pass not working",
  other: "Other",
} as const;
export type WalkinReason = keyof typeof WALKIN_REASONS;
/** Audit text for a help-desk walk-in. The physical school ID check is mandatory. */
export function walkinReason(kind: unknown, detail: unknown, idChecked: unknown): string {
  if (idChecked !== true) throw new Error("Check the student's physical school ID first.");
  if (typeof kind !== "string" || !Object.hasOwn(WALKIN_REASONS, kind))
    throw new Error("Choose why this is a walk-in.");
  const extra = typeof detail === "string" ? detail.trim().slice(0, 300) : "";
  if (kind === "other" && extra.length < 3) throw new Error("Say why in a few words.");
  return `Walk-in: ${WALKIN_REASONS[kind as WalkinReason]}${extra ? ` (${extra})` : ""}. School ID checked.`;
}
