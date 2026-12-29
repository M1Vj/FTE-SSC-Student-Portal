import { MAX_ROSTER_BATCH_ROWS } from "@/domain/roster-file-parser";
import { readStudentId } from "@/domain/student-id";
import { fields, makeRow, parseBlock, entered, type Row, type Field } from "./draft";
import type { RosterBootstrap } from "./request";

export const insertion = makeRow("insertion");
export type Point = { row: number; column: number };
export type Range = { anchor: Point; end: Point };
export const single = (point: Point): Range => ({ anchor: point, end: point });
export function rectangle({ anchor, end }: Range) {
  return {
    top: Math.min(anchor.row, end.row),
    bottom: Math.max(anchor.row, end.row),
    left: Math.min(anchor.column, end.column),
    right: Math.max(anchor.column, end.column),
  };
}

export function savedRows({ identities, profiles, revision }: RosterBootstrap["roster"]) {
  return identities.map((identity) => {
    const original = {
      ...identity,
      ledgerName: identity.name,
      program: "",
      year: "",
      archived: false,
      ...profiles?.[identity.studentId],
    };
    return makeRow("saved-" + identity.studentId, { ...original, original, revision });
  });
}

export function combine(saved: Row[], changes: Row[]) {
  const ids = new Set(saved.map((row) => row.id));
  const byId = new Map(changes.map((row) => [row.id, row]));
  return [
    ...changes.filter((row) => !ids.has(row.id)),
    ...saved.map((row) => byId.get(row.id) ?? row),
  ];
}

export function marker(row: Row) {
  if (!row.original) return "Added";
  if (row.archived !== row.original.archived) return row.archived ? "Archived" : "Restored";
  return fields.some((field) => row[field] !== row.original![field]) ? "Edited" : "";
}

export function merge(changes: Row[], updates: Row[]) {
  const previousIds = new Set(changes.map((row) => row.id));
  const additions = updates.filter((row) => !row.original && !previousIds.has(row.id));
  const byId = new Map([...additions, ...changes].map((row) => [row.id, row]));
  for (const row of updates) {
    if (!entered(row) || !marker(row)) byId.delete(row.id);
    else {
      const prior = byId.get(row.id);
      const changed = prior && fields.some((field) => prior[field] !== row[field]);
      byId.set(
        row.id,
        changed
          ? {
              ...row,
              correction: "",
              exclude: false,
              sameStudent: false,
              reason: "",
              duplicateSource: prior.studentId === row.studentId && row.duplicateSource,
              ambiguousReference: prior.studentId === row.studentId && row.ambiguousReference,
            }
          : row,
      );
    }
  }
  if (byId.size > MAX_ROSTER_BATCH_ROWS)
    throw Error("Review up to 2,000 changes at once. No cells were changed.");
  return [...byId.values()];
}

export function editable(row: Row, field: Field, extended: boolean) {
  return !row.original || (extended && field !== "studentId");
}

export function copyRange(rows: Row[], selection: Range) {
  const { top, bottom, left, right } = rectangle(selection);
  const quote = (value: string) =>
    !value || /[\t\r\n"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  return rows
    .slice(top, bottom + 1)
    .map((row) =>
      fields
        .slice(left, right + 1)
        .map((field) => quote(row[field]))
        .join("\t"),
    )
    .join("\r\n");
}

export type Incoming = Partial<Pick<Row, Field | "evidence">>;
function idKey(id = "") {
  const trimmed = id.trim();
  return /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/.test(trimmed) ? trimmed.toUpperCase() : "";
}
/** An ID already on the roster or in the draft is kept exactly. Anything else is tidied. */
export function settleId(text: string, known: { has: (key: string) => boolean }) {
  const key = idKey(text);
  return key && known.has(key) ? text : (readStudentId(text) ?? text);
}
export const knownIds = (rows: Row[]) =>
  new Set(rows.map((row) => idKey(row.studentId)).filter(Boolean));
export function settleIds(updates: Row[], directory: Row[]) {
  const known = knownIds(directory);
  return updates.map((row) =>
    row.original ? row : { ...row, studentId: settleId(row.studentId, known) },
  );
}
export type Outcome = { row: Row; state: "Added" | "Edited" | "Unchanged" | "Unavailable" };
const isUnsaved = (row: Row, field: Field) =>
  row.original ? row[field] !== row.original[field] : !!row[field].trim();
export function reconcile(
  directory: Row[],
  incoming: Incoming[],
  extended: boolean,
  wholeList = incoming,
  replaceUnsaved = true,
) {
  const matches = new Map<string, Row[]>();
  // Multiple saved spellings can share a school ID. Only an exact key can break that tie.
  const tidied = new Map<string, string | null>();
  for (const row of directory) {
    const key = idKey(row.studentId);
    if (!key) continue;
    matches.set(key, [...(matches.get(key) ?? []), row]);
    const tidy = readStudentId(key);
    if (tidy) tidied.set(tidy, tidied.has(tidy) && tidied.get(tidy) !== key ? null : key);
  }
  const match = (text = "") => {
    const key = idKey(text);
    if (matches.has(key)) return key;
    const tidy = readStudentId(text);
    return tidy ? (tidied.get(tidy) ?? tidy) : key;
  };
  const counts = new Map<string, number>();
  for (const item of wholeList) {
    const key = match(item.studentId);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const batchCounts = new Map<string, number>();
  for (const item of incoming) {
    const id = match(item.studentId);
    if (id) batchCounts.set(id, (batchCounts.get(id) ?? 0) + 1);
  }
  const updates: Row[] = [];
  /** One entry per incoming row, in order. */
  const outcomes: Outcome[] = [];
  const unavailable: string[] = [];
  const ignoredDetails =
    !extended && incoming.some((row) => row.program?.trim() || row.year?.trim());
  let added = 0,
    updated = 0,
    unchanged = 0,
    duplicates = 0,
    conflicts = 0;
  for (const item of incoming) {
    const key = match(item.studentId);
    const candidates = matches.get(key);
    const ambiguous =
      (candidates?.length ?? 0) > 1 ||
      (!matches.has(idKey(item.studentId)) && tidied.get(key) === null);
    const duplicate = (counts.get(key) ?? 0) > 1 || ambiguous;
    const target = duplicate ? undefined : candidates?.[0];
    const next = target
      ? { ...target }
      : makeRow("", { studentId: settleId(item.studentId ?? "", matches) });
    let conflict = false;
    for (const field of ["name", "program", "year"] as const) {
      const value = item[field]?.trim();
      if (!value || (field !== "name" && !extended)) continue;
      if (target && value !== target[field].trim() && isUnsaved(target, field)) {
        conflict = true;
        if (!replaceUnsaved) continue;
      }
      next[field] = value;
    }
    if (conflict) conflicts++;
    if (duplicate) {
      next.ambiguousReference = ambiguous;
      // In-batch duplicates resolve as soon as one is corrected or excluded.
      // A duplicate in a later batch is invisible to the normal draft check.
      next.duplicateSource = (counts.get(key) ?? 0) > (batchCounts.get(key) ?? 0);
      duplicates++;
    }
    if (target?.original && !extended && (item.program?.trim() || item.year?.trim())) {
      unavailable.push(target.studentId);
      outcomes.push({ row: target, state: "Unavailable" });
      continue;
    }
    if (target && fields.every((field) => target[field].trim() === next[field].trim())) {
      unchanged++;
      outcomes.push({ row: target, state: "Unchanged" });
      continue;
    }
    if (target?.original && !extended) {
      unavailable.push(target.studentId);
      outcomes.push({ row: target, state: "Unavailable" });
      continue;
    }
    if (target) updated++;
    else if (!duplicate) added++;
    const update = {
      ...next,
      evidence: replaceUnsaved
        ? item.evidence || next.evidence
        : next.evidence || item.evidence || "",
    };
    updates.push(update);
    outcomes.push({ row: update, state: target ? "Edited" : "Added" });
  }
  const missing = directory.filter(
    (row) => row.original && !counts.has(idKey(row.studentId)),
  ).length;
  const counted = [
    [updated, "updated"],
    [added, "added"],
    [unchanged, "already up to date"],
    [duplicates, "duplicate rows to check"],
    [unavailable.length, "cannot be changed yet"],
    [missing, "not in this list, left unchanged"],
  ] as const;
  const summary =
    (counted
      .filter(([total]) => total > 0)
      .map(([total, words]) => total.toLocaleString() + " " + words)
      .join(", ") || "No changes") +
    "." +
    (ignoredDetails ? " Only IDs and names can be added here." : "");
  return {
    updates,
    outcomes,
    unavailable,
    added,
    updated,
    unchanged,
    missing,
    duplicates,
    conflicts,
    summary,
  };
}
export function materialize(updates: Row[], create: () => Row) {
  return updates.map((row) => (row.id ? row : { ...row, id: create().id }));
}
export function matchBlock(
  directory: Row[],
  block: ReturnType<typeof parseBlock>,
  extended: boolean,
) {
  const incoming = block.data.map((cells) =>
    Object.fromEntries(block.columns.map((field, index) => [field, cells[index] ?? ""])),
  );
  return reconcile(directory, incoming, extended, incoming, false);
}

export type StableSelection = { ids: string[]; anchor: number; end: number; reverse: boolean };
export function remember(rows: Row[], selection: Range): StableSelection {
  const { top, bottom } = rectangle(selection);
  return {
    ids: rows.slice(top, bottom + 1).map((row) => row.id),
    anchor: selection.anchor.column,
    end: selection.end.column,
    reverse: selection.anchor.row > selection.end.row,
  };
}
export function locate(rows: Row[], selection: StableSelection | null) {
  if (!selection?.ids.length) return single({ row: 0, column: 0 });
  const start = rows.findIndex((row) => row.id === selection.ids[0]);
  if (start < 0 || selection.ids.some((id, index) => rows[start + index]?.id !== id))
    return single({ row: 0, column: 0 });
  const last = start + selection.ids.length - 1;
  return {
    anchor: { row: selection.reverse ? last : start, column: selection.anchor },
    end: { row: selection.reverse ? start : last, column: selection.end },
  };
}

// Always read from the rendered order. Compute the entire change before a single history write.
export function transform(
  rows: Row[],
  selection: Range,
  action: "clear" | "fill" | "paste",
  extended: boolean,
  create: () => Row,
  text = "",
  directory = rows,
) {
  const { top, bottom, left, right } = rectangle(selection);
  const block = action === "paste" ? parseBlock(fields[left], text, extended) : null;
  if (action === "fill" && rows[top] === insertion)
    return { updates: [] as Row[], skipped: 0, notice: "Choose a populated source row." };
  const scalar = block?.data.length === 1 && block.columns.length === 1;
  // One ID pasted into an unsaved student's ID cell corrects that student. Anything else is a list.
  const correcting =
    scalar && top === bottom && left === right && rows[top] !== insertion && !rows[top]?.original;
  if (block?.columns.includes("studentId") && !correcting) {
    const result = matchBlock(directory, block, extended);
    return {
      updates: materialize(result.updates, create),
      skipped: 0,
      notice:
        result.summary +
        (result.conflicts
          ? " Kept your unsaved details. Use Import list to compare and replace them."
          : "") +
        (result.unavailable.length
          ? " Cannot be changed yet: " + result.unavailable.join(", ")
          : ""),
    };
  }
  const columns = block && !scalar ? block.columns : fields.slice(left, right + 1);
  const height = block && !scalar ? block.data.length : bottom - top + 1;
  const inserting = rows[top] === insertion && top === bottom;
  const updates: Row[] = [];
  let skipped = 0;
  for (let offset = 0; offset < height; offset++) {
    if (action === "fill" && offset === 0) continue;
    const target = inserting ? undefined : rows[top + offset];
    if (target === insertion) continue;
    const next = target ? { ...target } : create();
    let touched = false;
    columns.forEach((field, index) => {
      const value = block
        ? scalar
          ? block.data[0][0]
          : block.data[offset][index]
        : action === "fill"
          ? rows[top][field]
          : "";
      if (value === undefined) return;
      if (!editable(next, field, extended)) {
        skipped++;
        return;
      }
      next[field] = value;
      touched = true;
    });
    if (touched) updates.push(next);
  }
  return { updates, skipped, notice: "" };
}

export const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const simplify = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
/** Matches names without accents, and IDs with or without their dashes. */
export function searchTerms(query: string) {
  const text = simplify(query.trim());
  return { text, digits: /^[\d\s\p{Pd}]+$/u.test(text) ? text.replace(/\D/g, "") : "" };
}
export function isMatch(
  { text, digits }: ReturnType<typeof searchTerms>,
  name: string,
  studentId: string,
) {
  return (
    simplify(name + " " + studentId).includes(text) ||
    (!!digits && studentId.replace(/[^a-z0-9]/gi, "").includes(digits))
  );
}
export function rank(rows: Row[], field: Field, descending: boolean) {
  const sorted = [...rows].sort(
    (first, second) => collator.compare(first[field], second[field]) * (descending ? -1 : 1),
  );
  return new Map(sorted.map((row, index) => [row.id, index]));
}
