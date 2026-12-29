import {
  HALF_PAYMENT_GUIDANCE,
  demand,
  normalizeStudentId,
  publicSubmission,
  paymentCsvCell,
  METHOD_LABELS,
  type Payable,
  type PaymentSubmission,
} from "./payments";
import { STUDENT_CSV_COLUMNS, studentCsvColumn } from "./student-roster-csv";

export type RosterStudent = {
  studentId: string;
  name: string;
  program: string;
  year: string;
};
export type Remittance = {
  id: string;
  from: string;
  to: string;
  amountCents: number;
  at: string;
  notes: string;
  actor: string;
  recordedAt: string;
};
export type RemittanceCorrection = {
  id: string;
  kind: "correction" | "reversal";
  correctsId: string;
  amountCents: number;
  notes: string;
  reason: string;
  actor: string;
  recordedAt: string;
};
export type CollectionAuditEvent = {
  actor: string;
  at: string;
  action: string;
  reason: string;
  correctsId?: string;
  verifiedCents?: number;
  remittedCents?: number;
  varianceCents?: number;
};
export const PAYMENTS_SEPARATION_NOTE =
  "Payments are separate from public Finances and transparency reports. To include a collection in Finances, an officer must add it manually through the existing Finances flow.";

export const ROSTER_MAX_STUDENTS = 3000;
export const ROSTER_MAX_BYTES = 1024 * 1024;
export type RosterProblem = { row: number; message: string };
export type RosterCheck = { students: RosterStudent[]; problems: RosterProblem[]; total: number };
type RosterKey = keyof RosterStudent;
const POSITIONAL = [...STUDENT_CSV_COLUMNS, undefined, undefined];
const FIELD_LABELS: Record<RosterKey, string> = {
  studentId: "student ID",
  name: "name",
  program: "program",
  year: "year",
};
const plural = (n: number) => n.toLocaleString("en-US");
const listText = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

type CsvRecord = { line: number; cells: string[] };
function csvRows(input: string): { records: CsvRecord[]; quoteProblem?: RosterProblem } {
  const records: CsvRecord[] = [];
  let delimiter: "," | "\t" | undefined;
  let row: string[] = [],
    cell = "",
    quoted = false,
    ended = false,
    line = 1,
    start = 1;
  const stray = (message: string) => ({
    records,
    quoteProblem: {
      row: start,
      message: `column ${row.length + 1} ${message}. Put quotes around the whole cell`,
    },
  });
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        ended = true;
      } else {
        if (c === "\n" || (c === "\r" && input[i + 1] !== "\n")) line++;
        cell += c;
      }
    } else if ((c === "," || c === "\t") && (!delimiter || c === delimiter)) {
      // The first unquoted separator in the header fixes the import dialect.
      delimiter ??= c;
      row.push(cell);
      cell = "";
      ended = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((s) => s.trim())) records.push({ line: start, cells: row });
      else if (records.length === 0) delimiter = undefined;
      row = [];
      cell = "";
      ended = false;
      start = ++line;
    } else if (c === '"' && cell === "" && !ended) quoted = true;
    else if (ended || c === '"') return stray("has a quote mark inside a cell");
    else cell += c;
  }
  if (quoted) return stray("has a quote mark that is never closed");
  row.push(cell);
  if (row.some((s) => s.trim())) records.push({ line: start, cells: row });
  return { records };
}
type RosterRow = { row: number; value: unknown; skip?: boolean };
function rosterFields(input: string): { rows: RosterRow[]; problems: RosterProblem[] } {
  const { records, quoteProblem } = csvRows(input.replace(/^\uFEFF/, ""));
  if (quoteProblem) return { rows: [], problems: [quoteProblem] };
  if (!records.length)
    return {
      rows: [],
      problems: [{ row: 0, message: "The list is empty. Add one student per line." }],
    };
  const first = records[0];
  const known = first.cells.map(studentCsvColumn);
  const hasHeader = known.filter(Boolean).length >= 2;
  const columns = hasHeader ? known : POSITIONAL;
  const data = hasHeader ? records.slice(1) : records;
  const problems: RosterProblem[] = [];
  if (hasHeader) {
    const named = known.filter((k): k is RosterKey => !!k);
    const twice = named.find((k, i) => named.indexOf(k) !== i);
    const missing = STUDENT_CSV_COLUMNS.filter((k) => !named.includes(k));
    if (twice)
      problems.push({ row: first.line, message: `the header has ${FIELD_LABELS[twice]} twice` });
    else if (missing.length)
      problems.push({
        row: first.line,
        message: `the header has no ${listText(missing.map((k) => FIELD_LABELS[k]))} column${missing.length > 1 ? "s" : ""}`,
      });
    if (problems.length)
      return { rows: data.map((r) => ({ row: r.line, value: {}, skip: true })), problems };
  }
  const rows: RosterRow[] = [];
  for (const { line, cells } of data) {
    const used = cells.length - [...cells].reverse().findIndex((c) => c.trim());
    if (used > columns.length) {
      problems.push({
        row: line,
        message: hasHeader
          ? `has ${used} columns, but the header has ${columns.length}`
          : `has ${used} columns. Use student ID, name, program, year`,
      });
      rows.push({ row: line, value: {}, skip: true });
      continue;
    }
    const value: Record<string, unknown> = {};
    columns.forEach((key, i) => {
      if (key && cells[i] !== undefined) value[key] = cells[i];
    });
    rows.push({ row: line, value });
  }
  return { rows, problems };
}
function rosterStudent(value: unknown): RosterStudent | string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "is not a student record";
  const result = {} as RosterStudent;
  const missing: string[] = [];
  for (const key of STUDENT_CSV_COLUMNS) {
    const text = (value as Record<string, unknown>)[key] ?? "";
    const label = FIELD_LABELS[key];
    if (typeof text !== "string") return `${label} must be text`;
    if (/[\p{Cc}]/u.test(text)) return `${label} has a tab, line break or other hidden character`;
    const max = key === "studentId" ? 40 : 160;
    if (text.length > max) return `${label} is too long (${max} characters at most)`;
    result[key] = text.trim();
    if (!result[key]) missing.push(label);
  }
  if (missing.length) return `${listText(missing)} ${missing.length > 1 ? "are" : "is"} missing`;
  result.studentId = normalizeStudentId(result.studentId);
  if (!/^[A-Z0-9-]+$/.test(result.studentId))
    return `student ID ${result.studentId} can use only letters, numbers and dashes`;
  return result;
}
export function rosterProblemText(problem: RosterProblem): string {
  return problem.row > 0 ? `Row ${problem.row}: ${problem.message}` : problem.message;
}
/** Checks a pasted list or stored roster; every problem is collected with its row number. */
export function parseRoster(input: unknown): RosterCheck {
  let rows: RosterRow[];
  const problems: RosterProblem[] = [];
  if (typeof input === "string") {
    if (new TextEncoder().encode(input).byteLength > ROSTER_MAX_BYTES)
      return {
        students: [],
        total: 0,
        problems: [{ row: 0, message: "This list is too big. The limit is 1 MB." }],
      };
    const fields = rosterFields(input);
    rows = fields.rows;
    problems.push(...fields.problems);
  } else if (Array.isArray(input)) rows = input.map((value, i) => ({ row: i + 1, value }));
  else
    return { students: [], total: 0, problems: [{ row: 0, message: "Paste a list of students." }] };
  if (rows.length > ROSTER_MAX_STUDENTS)
    problems.unshift({
      row: 0,
      message: `This list has ${plural(rows.length)} students. The limit is ${plural(ROSTER_MAX_STUDENTS)} per collection.`,
    });
  const seen = new Map<string, string>();
  const students: RosterStudent[] = [];
  for (const { row, value, skip } of rows) {
    if (skip) continue;
    const student = rosterStudent(value);
    const typedId = String((value as Record<string, unknown> | null)?.studentId ?? "")
      .trim()
      .toUpperCase();
    if (typeof student === "string") {
      problems.push({ row, message: student });
      const id = normalizeStudentId(typedId);
      if (/^[A-Z0-9-]+$/.test(id) && !seen.has(id)) seen.set(id, typedId);
      continue;
    }
    const earlier = seen.get(student.studentId);
    if (earlier !== undefined)
      problems.push({
        row,
        message:
          earlier === typedId
            ? `${typedId} appears twice`
            : `${typedId} and ${earlier} are the same student ID`,
      });
    else {
      seen.set(student.studentId, typedId);
      students.push(student);
    }
  }
  problems.sort((a, b) => a.row - b.row);
  return { students, problems, total: rows.length };
}
/** Server boundary: whole-import rejection, nothing is stored while any row needs fixing. */
export function rosterOrThrow({ students, problems }: RosterCheck): RosterStudent[] {
  const rowProblems = problems.filter((p) => p.row > 0).length;
  demand(
    problems.length === 0,
    problems.length
      ? `${rosterProblemText(problems[0])}${rowProblems > 1 ? ` (${plural(rowProblems)} rows need fixing)` : ""}`
      : "",
  );
  return students;
}
export type ReportSubmission = Pick<
  PaymentSubmission,
  "identity" | "paymentStatus" | "totalCents"
> &
  Partial<Pick<PaymentSubmission, "id" | "reference">>;
export type ReportStatus = "verified" | "pending" | "not_paid";
export type ReportStudent = RosterStudent & {
  status: ReportStatus;
  onRoster: boolean;
  reference: string;
  submissionId: string;
};
type SectionParts = Pick<RosterStudent, "program" | "year">;
export type ReportGroup = SectionParts & {
  paid: number;
  pending: number;
  notPaid: number;
  verifiedCents: number;
};
export type ReportFilter = {
  query?: string;
  program?: string;
  year?: string;
  group?: string;
};
export const NOT_ON_ROSTER = "not-on-roster";
export const reportGroupKey = (g: SectionParts) => JSON.stringify([g.program, g.year]);
export function sectionLabel(g: Pick<RosterStudent, "program" | "year">) {
  const parts = [g.program, g.year].filter(Boolean);
  return parts.length ? parts.join(" · ") : "No program or year given";
}
const filtered = (f: ReportFilter) => !!(f.query?.trim() || f.program || f.year);
export function reportGroupMatches(g: SectionParts, f: ReportFilter): boolean {
  const q = f.query?.trim().toLowerCase();
  return (
    (!f.group || f.group === reportGroupKey(g)) &&
    (!q || sectionLabel(g).toLowerCase().includes(q)) &&
    (!f.program || f.program === g.program) &&
    (!f.year || f.year === g.year)
  );
}
export function studentGroupKey(report: { withoutRoster: boolean }, s: ReportStudent): string {
  return !report.withoutRoster && !s.onRoster ? NOT_ON_ROSTER : reportGroupKey(s);
}
export type ReportStatusLabel =
  "Verified" | "Pending verification" | "Not yet paid" | "Paid, not on roster";
export function reportStudentStatus(
  report: { withoutRoster: boolean },
  s: ReportStudent,
): ReportStatusLabel {
  if (s.status === "pending") return "Pending verification";
  if (s.status === "not_paid") return "Not yet paid";
  return report.withoutRoster || s.onRoster ? "Verified" : "Paid, not on roster";
}
export function sectionReport(roster: RosterStudent[], submissions: ReportSubmission[]) {
  type Entry = {
    identity: RosterStudent;
    onRoster: boolean;
    cents: number;
    verified?: ReportSubmission;
    pending?: ReportSubmission;
  };
  const students = new Map<string, Entry>();
  for (const identity of roster)
    students.set(identity.studentId, { identity, onRoster: true, cents: 0 });
  for (const s of submissions) {
    const id = normalizeStudentId(s.identity.studentId ?? "");
    if (!id) continue;
    let student = students.get(id);
    if (!student) {
      const identity = Object.fromEntries(
        STUDENT_CSV_COLUMNS.map((k) => [k, s.identity[k] ?? ""]),
      ) as RosterStudent;
      identity.studentId = id;
      student = { identity, onRoster: false, cents: 0 };
      students.set(id, student);
    }
    if (s.paymentStatus === "verified") {
      student.verified = s;
      student.cents += s.totalCents;
    }
    if (s.paymentStatus === "pending") student.pending = s;
  }
  const withoutRoster = roster.length === 0;
  const groups = new Map<string, ReportGroup>();
  const offRoster = withoutRoster ? null : { paid: 0, pending: 0, verifiedCents: 0 };
  const notPaid: RosterStudent[] = [];
  const list: ReportStudent[] = [];
  for (const s of students.values()) {
    const decided = s.verified ?? s.pending;
    const status: ReportStatus = s.verified ? "verified" : s.pending ? "pending" : "not_paid";
    if (offRoster && !s.onRoster) {
      // Off-roster payers never become expected payers; a rejected one is simply not listed.
      if (status === "not_paid") continue;
      if (status === "verified") offRoster.paid++;
      else offRoster.pending++;
      offRoster.verifiedCents += s.cents;
    } else {
      const { program, year } = s.identity;
      const key = reportGroupKey(s.identity);
      const g = groups.get(key) ?? {
        program,
        year,
        paid: 0,
        pending: 0,
        notPaid: 0,
        verifiedCents: 0,
      };
      if (status === "verified") g.paid++;
      else if (status === "pending") g.pending++;
      else {
        g.notPaid++;
        notPaid.push(s.identity);
      }
      g.verifiedCents += s.cents;
      groups.set(key, g);
    }
    list.push({
      ...s.identity,
      status,
      onRoster: s.onRoster,
      reference: decided?.reference ?? "",
      submissionId: decided?.id ?? "",
    });
  }
  return {
    groups: [...groups.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    offRoster,
    students: list,
    notPaid,
    rosterCount: roster.length,
    withoutRoster,
  };
}
export type SectionReport = ReturnType<typeof sectionReport>;

function exportedOffRoster(report: SectionReport, filter: ReportFilter) {
  const off = report.offRoster;
  return off &&
    off.paid + off.pending > 0 &&
    !filtered(filter) &&
    (!filter.group || filter.group === NOT_ON_ROSTER)
    ? off
    : null;
}

export function sectionReportMetadata(report: SectionReport, filter: ReportFilter = {}) {
  const groups = report.groups.filter((group) => reportGroupMatches(group, filter));
  const inSections = groups.reduce(
    (count, group) => count + group.paid + group.pending + group.notPaid,
    0,
  );
  const off = exportedOffRoster(report, filter);
  return {
    populationBasis: report.withoutRoster
      ? "observed-submitters-only"
      : "expected-payer-roster-plus-additional-submitters",
    expectedPayerRosterCount: report.rosterCount,
    includedSectionCount: groups.length,
    includedExpectedPayerCount: report.withoutRoster ? 0 : inSections,
    includedObservedSubmittersOutsideRosterCount: report.withoutRoster
      ? inSections
      : (off?.paid ?? 0) + (off?.pending ?? 0),
  };
}

/** One summary row per program & year group, then one row per student with their status. */
export function sectionReportCsv(report: SectionReport, filter: ReportFilter = {}): string {
  const rows: unknown[][] = [
    [
      "Program",
      "Year",
      "Paid",
      "Pending",
      "Not paid",
      "Verified order value PHP",
      "Student ID",
      "Name",
      "Status",
      "PAY code",
    ],
  ];
  const studentsByGroup = new Map<string, ReportStudent[]>();
  for (const student of report.students) {
    const key = studentGroupKey(report, student);
    const students = studentsByGroup.get(key);
    if (students) students.push(student);
    else studentsByGroup.set(key, [student]);
  }
  const studentRows = (key: string) => {
    for (const s of studentsByGroup.get(key) ?? [])
      rows.push([
        s.program,
        s.year,
        "",
        "",
        "",
        "",
        `'${s.studentId}`,
        s.name,
        reportStudentStatus(report, s),
        s.reference,
      ]);
  };
  for (const g of report.groups) {
    if (!reportGroupMatches(g, filter)) continue;
    rows.push([
      g.program,
      g.year,
      g.paid,
      g.pending,
      g.notPaid,
      (g.verifiedCents / 100).toFixed(2),
      "",
      "",
      "",
      "",
    ]);
    studentRows(reportGroupKey(g));
  }
  const off = exportedOffRoster(report, filter);
  if (off) {
    rows.push([
      "",
      "Not on roster",
      off.paid,
      off.pending,
      "",
      (off.verifiedCents / 100).toFixed(2),
      "",
      "",
      "",
      "",
    ]);
    studentRows(NOT_ON_ROSTER);
  }
  return "\uFEFF" + rows.map((r) => r.map(paymentCsvCell).join(",")).join("\r\n");
}
export function paymentReceipt(s: PaymentSubmission, p?: Payable | null, now = Date.now()) {
  const verifiedAt = s.audit.findLast((e) => ["verified", "cash_recorded"].includes(e.action))?.at;
  const valid =
    s.paymentStatus === "verified" && !!verifiedAt && Number.isFinite(Date.parse(verifiedAt));
  const { reason: _reason, ...publicRecord } = publicSubmission(s, p);
  void _reason;
  return {
    ...publicRecord,
    lines: s.lines.map(({ label, quantity, unitCents, totalCents }) => ({
      label: s.goods ? label : "Contribution",
      quantity,
      unitCents,
      totalCents,
    })),
    method: METHOD_LABELS[s.method.kind],
    verifiedAt: valid ? verifiedAt : null,
    checkedAt: new Date(now).toISOString(),
    validity: valid ? "VALID" : "NOT VALID",
    amountLabel:
      (valid ? "Verified " : "Unverified ") +
      (s.paymentPlan === "half" ? "half payment" : "order value"),
    amountNotice:
      (s.paymentPlan === "half"
        ? HALF_PAYMENT_GUIDANCE + " The installment amount"
        : "The saved order value") +
      " is not an independently confirmed transferred amount. Contact the council about excess payments or corrections. A saved copy shows the record at its status-check time; the current online status takes precedence.",
  };
}
export function parseRemittance(value: unknown): Omit<Remittance, "id" | "actor" | "recordedAt"> {
  demand(value && typeof value === "object" && !Array.isArray(value), "Enter remittance details.");
  const v = value as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const k of ["from", "to", "notes", "at"]) {
    demand(
      typeof v[k] === "string" &&
        (k === "notes" || v[k].trim().length > 0) &&
        v[k].length <= (k === "notes" ? 1000 : 160) &&
        !/[\p{Cc}]/u.test(v[k]),
      "Complete who turned over the money, who received it and when.",
    );
    result[k] = v[k].trim();
  }
  demand(
    Number.isSafeInteger(v.amountCents) &&
      (v.amountCents as number) > 0 &&
      (v.amountCents as number) <= 100_000_000,
    "Enter a valid remittance amount in centavos.",
  );
  demand(
    /Z$|[+-]\d\d:\d\d$/.test(result.at) &&
      Number.isFinite(Date.parse(result.at)) &&
      Date.parse(result.at) <= Date.now(),
    "Enter a remittance date with timezone, not in the future.",
  );
  return {
    from: result.from,
    to: result.to,
    notes: result.notes,
    at: new Date(result.at).toISOString(),
    amountCents: v.amountCents as number,
  };
}

export const CORRECTION_REASON_MIN = 10;
export const CORRECTION_REASON_MAX = 500;
export const CLOSE_REASON_MIN = 10;
export const CLOSE_REASON_MAX = 1000;
const chars = (value: string) => Array.from(value).length;
export function parseRemittanceCorrection(
  value: unknown,
): Pick<RemittanceCorrection, "correctsId" | "amountCents" | "notes" | "reason"> {
  demand(value && typeof value === "object" && !Array.isArray(value), "Enter the correction.");
  const v = value as Record<string, unknown>;
  demand(
    typeof v.correctsId === "string" && v.correctsId.length > 0 && v.correctsId.length <= 64,
    "Choose the remittance record to correct.",
  );
  demand(
    Number.isSafeInteger(v.amountCents) &&
      (v.amountCents as number) >= 0 &&
      (v.amountCents as number) <= 100_000_000,
    "Enter a corrected amount from ₱0.00 to ₱1,000,000.00.",
  );
  demand(
    typeof v.notes === "string" && v.notes.length <= 1000 && !/[\p{Cc}]/u.test(v.notes),
    "Keep the notes under 1000 characters.",
  );
  const reason = typeof v.reason === "string" ? v.reason.trim() : "";
  demand(
    chars(reason) >= CORRECTION_REASON_MIN &&
      chars(reason) <= CORRECTION_REASON_MAX &&
      !/[\p{Cc}]/u.test(reason),
    `Give a correction reason of ${CORRECTION_REASON_MIN} to ${CORRECTION_REASON_MAX} characters.`,
  );
  return {
    correctsId: v.correctsId,
    amountCents: v.amountCents as number,
    notes: v.notes.trim(),
    reason,
  };
}
export type EffectiveRemittance = Remittance & {
  originalAmountCents: number;
  originalNotes: string;
  corrections: RemittanceCorrection[];
};
/** Originals stay untouched; the latest correction for each record gives its current values. */
export function effectiveRemittances(
  remittances: Remittance[],
  corrections: RemittanceCorrection[] = [],
): EffectiveRemittance[] {
  return remittances.map((r) => {
    const own = corrections.filter((c) => c.correctsId === r.id);
    const last = own.at(-1);
    return {
      ...r,
      amountCents: last ? last.amountCents : r.amountCents,
      notes: last ? last.notes : r.notes,
      originalAmountCents: r.amountCents,
      originalNotes: r.notes,
      corrections: own,
    };
  });
}
export function remittedCents(
  remittances: Remittance[],
  corrections: RemittanceCorrection[] = [],
): number {
  return effectiveRemittances(remittances, corrections).reduce((t, r) => t + r.amountCents, 0);
}
export function collectionTotals(
  submissions: Pick<PaymentSubmission, "paymentStatus" | "totalCents">[],
  remittances: Remittance[],
  corrections: RemittanceCorrection[] = [],
) {
  let verified = 0,
    pending = 0;
  for (const s of submissions) {
    if (s.paymentStatus === "verified") verified += s.totalCents;
    if (s.paymentStatus === "pending") pending++;
  }
  const remitted = remittedCents(remittances, corrections);
  return {
    verifiedCents: verified,
    remittedCents: remitted,
    varianceCents: verified - remitted,
    pendingCount: pending,
  };
}
export function pendingCloseMessage(count: number) {
  return `Verify or reject the ${count} pending ${count === 1 ? "submission" : "submissions"} before closing out.`;
}
