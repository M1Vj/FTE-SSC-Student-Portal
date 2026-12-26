import { MAX_ROSTER_BATCH_ROWS, parseDelimitedText } from "@/domain/roster-file-parser";
import { studentCsvColumn } from "@/domain/student-roster-csv";
import { previewRosterImport } from "@/domain/student-roster-import";
import { validProfile, type RosterProfile } from "@/domain/student-roster-profile";
import { readStudentId, STUDENT_ID_PROBLEM } from "@/domain/student-id";
export type Saved = { studentId: string; name: string };
export type Member = RosterProfile & Saved & { ledgerName: string };
export type Row = RosterProfile &
  Saved & {
    id: string;
    duplicateSource?: boolean;
    ambiguousReference?: boolean;
    sameStudent?: boolean;
    correction: string;
    reason: string;
    exclude: boolean;
    evidence: string;
    original?: Member;
    revision?: number;
  };
export const fields = ["studentId", "name", "program", "year"] as const;
export type Field = (typeof fields)[number];
export const labels = { studentId: "Student ID", name: "Name", program: "Program", year: "Year" };
export const makeRow = (id: string, init?: Partial<Row>): Row => ({
  id,
  name: "",
  studentId: "",
  program: "",
  year: "",
  archived: false,
  correction: "",
  exclude: false,
  reason: "",
  evidence: "",
  ...init,
});
export const entered = (row: Row) =>
  !!(
    row.original ||
    fields.some((field) => row[field]) ||
    row.evidence ||
    row.correction ||
    row.reason ||
    row.exclude
  );
export const profile = (row: RosterProfile) => ({
  name: row.name.trim(),
  program: row.program.trim(),
  year: row.year.trim(),
  archived: row.archived,
});
export function mapChanges(rows: Row[], revision: number) {
  const profiles = rows.map((row) =>
    row.original || row.program || row.year ? profile(row) : null,
  );
  return {
    rows: rows.map((row) => ({
      studentId: row.studentId,
      name: (row.original?.ledgerName ?? row.name).trim(),
    })),
    ...(profiles.some(Boolean)
      ? {
          details: {
            revision: rows.find((row) => row.original)?.revision ?? revision,
            profiles,
            editing: rows.map((row) => !!row.original),
          },
        }
      : {}),
  };
}
export type History = { past: Row[][]; rows: Row[]; future: Row[][]; group?: string };
export function record(history: History, rows: Row[], group?: string): History {
  return {
    past:
      group && group === history.group ? history.past : [...history.past.slice(-49), history.rows],
    rows,
    future: [],
    group,
  };
}
export function travel(history: History, redo = false): History {
  const stack = redo ? history.future : history.past;
  const rows = stack.at(-1);
  if (!rows) return history;
  return redo
    ? { rows, past: [...history.past, history.rows], future: stack.slice(0, -1) }
    : { rows, past: stack.slice(0, -1), future: [...history.future, history.rows] };
}
export function issues(rows: Row[], saved: Set<string>) {
  const found = new Map<string, Partial<Record<Field, string>>>();
  const checks = previewRosterImport(
    rows.map((row) => ({ studentId: row.studentId, name: row.name.trim() })),
  );
  const savedIds = new Set([...saved].map((id) => readStudentId(id) ?? id));
  rows.forEach((row, index) => {
    if (!entered(row)) return;
    const id = row.studentId.trim().toUpperCase();
    const problems = checks[index].problems;
    const reasons: Partial<Record<Field, string>> = {};
    if (problems.includes("missing_id")) reasons.studentId = "Enter a student ID.";
    else if (row.ambiguousReference)
      reasons.studentId = "Matches multiple students. Check the exact ID or edit the saved row.";
    else if (row.duplicateSource || (!row.original && problems.includes("duplicate_import_id")))
      reasons.studentId = "This ID appears twice or more in your changes.";
    else if (!row.original && (saved.has(id) || savedIds.has(id)))
      reasons.studentId = "Already on this roster. Edit the saved student instead.";
    // Students saved with an older ID style stay valid.
    else if (!row.original && readStudentId(row.studentId) !== row.studentId.trim())
      reasons.studentId = STUDENT_ID_PROBLEM;
    else if (problems.includes("invalid_id") || problems.includes("payment_id_incompatible"))
      reasons.studentId = "Use up to 40 letters, digits or hyphens. Start with a letter or digit.";
    if (problems.includes("missing_name")) reasons.name = "Enter a name.";
    else if (problems.includes("invalid_name"))
      reasons.name = "Use a plain name up to 160 characters.";
    for (const key of ["year", "program"] as const)
      if (
        !validProfile({
          name: "Student",
          year: "",
          program: "",
          archived: false,
          [key]: row[key].trim(),
        })
      )
        reasons[key] = "Use plain text up to " + (key === "year" ? 24 : 80) + " characters.";
    if (Object.keys(reasons).length) found.set(row.id, reasons);
  });
  return found;
}
export function parseBlock(start: Field, text: string, extended: boolean) {
  if (text.length > 4 * 1024 * 1024) throw Error("Paste a smaller block or use Import list.");
  const block = parseDelimitedText(text, "\t", true);
  const first = block.rows[0];
  if (!first) throw Error("Copy at least one student.");
  const keys = first.map(studentCsvColumn);
  const headed = keys.includes("studentId") || (keys.length > 1 && keys.every(Boolean));
  const columns = headed
    ? keys
    : fields.slice(fields.indexOf(start), fields.indexOf(start) + block.columnCount);
  if (
    columns.length < block.columnCount ||
    columns.some(
      (field) =>
        !field ||
        (!extended && !columns.includes("studentId") && (field === "program" || field === "year")),
    ) ||
    new Set(columns).size !== columns.length
  )
    throw Error("Check the column order, or use Import list to choose the columns.");
  const data = block.rows.slice(headed ? 1 : 0);
  if (!data.length) throw Error("Copy the students below the header too.");
  if (block.truncated || data.length > MAX_ROSTER_BATCH_ROWS)
    throw Error("Paste up to 2,000 rows in one batch.");
  return { columns: columns as Field[], data };
}
export function delimited(
  rows: (Saved & Partial<RosterProfile>)[],
  separator: string,
  extended: boolean,
  includeStatus = false,
) {
  const keys = extended ? fields : fields.slice(0, 2);
  const escape = (s: string) => {
    const safe = /^\s*[=+@-]/.test(s) ? "'" + s : s;
    return /[",\t\n\r]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
  };
  const header = keys.map((field) => labels[field]);
  if (includeStatus) header.push("Status");
  return [
    header.join(separator),
    ...rows.map((row) => {
      const cells = keys.map((field) => escape(row[field] ?? ""));
      if (includeStatus) cells.push(row.archived ? "Archived" : "Active");
      return cells.join(separator);
    }),
  ].join("\r\n");
}
