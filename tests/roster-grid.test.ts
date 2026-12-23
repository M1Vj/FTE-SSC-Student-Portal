import { describe, it, expect } from "vitest";
import {
  makeRow,
  record,
  travel,
  fields,
  type Field,
  type Row,
  issues,
  delimited,
  parseBlock,
  mapChanges,
  type Member,
} from "@/components/admin/settings/roster/draft";
import {
  merge,
  transform,
  rank,
  reconcile,
  remember,
  locate,
  copyRange,
  single,
  insertion,
  isMatch,
  searchTerms,
  settleId,
  settleIds,
} from "@/components/admin/settings/roster/grid-state";
import { attest, matchesReview } from "@/components/admin/settings/roster/request";

const original: Member = {
  studentId: "0007",
  name: "Sample One",
  ledgerName: "Sample One",
  program: "BSEd",
  year: "1",
  archived: false,
};
const blank = makeRow("one");
let seq = 1;
const create = () => makeRow("row-" + ++seq);
function pasteRows(
  rows: Row[],
  id: string,
  start: Field,
  text: string,
  create: () => Row,
  extended: boolean,
) {
  return transform(
    rows,
    single({ row: rows.findIndex((row) => row.id === id), column: fields.indexOf(start) }),
    "paste",
    extended,
    create,
    text,
  ).updates;
}
const saved = makeRow("saved", { ...original, original, revision: 4 });
const other = makeRow("other", {
  ...original,
  studentId: "008",
  original: { ...original, studentId: "008" },
  revision: 4,
});
describe("roster draft", () => {
  it("corrects an unsaved student's ID in place when one ID is pasted into it", () => {
    const wrong = makeRow("wrong", { studentId: "2020-0241", name: "New Student" });
    const fixed = pasteRows([wrong, saved], "wrong", "studentId", "20-2-00241", create, true);
    expect(fixed.map((row) => [row.id, row.studentId, row.name])).toEqual([
      ["wrong", "20-2-00241", "New Student"],
    ]);
    const added = pasteRows([wrong, saved], "saved", "studentId", "20-2-00241", create, true);
    expect(added.map((row) => row.id)).not.toContain("saved");
  });
  it("never matches an older ID to a different student with the same digits", () => {
    const current = makeRow("current", {
      ...original,
      studentId: "20-2-00241",
      original: { ...original, studentId: "20-2-00241" },
    });
    const older = { ...current, id: "older", studentId: "2020-0241" };
    for (const [directory, studentId] of [
      [current, "2020-0241"],
      [older, "20-2-00241"],
    ] as const) {
      const result = reconcile([directory], [{ studentId, name: "Someone Else" }], true);
      expect(result).toMatchObject({ added: 1, updated: 0 });
      expect(result.updates[0]).toMatchObject({ studentId, name: "Someone Else" });
      expect(result.updates[0].original).toBeUndefined();
    }
    const draft = makeRow("draft", { studentId: "20-2-00241", name: "New Student" });
    expect(issues([draft], new Set(["2020-0241"])).get("draft")?.studentId).toBeUndefined();
  });
  it("pastes 200 records by header with quoted fields, accents and exact ID text, and undoes the whole paste", () => {
    const data = [
      "Year\tName\tStudent ID\tProgram",
      ...Array.from(
        { length: 200 },
        (_, i) => '2\t"Peña, José ""J"" ' + i + '"\t00a-' + i + "\tBEEd",
      ),
    ].join("\r\n");
    const rows = pasteRows([blank], blank.id, "studentId", data, create, true);
    expect(rows).toHaveLength(200);
    expect(rows[199]).toMatchObject({
      name: 'Peña, José "J" 199',
      studentId: "00a-199",
      program: "BEEd",
      year: "2",
    });
    const history = record({ past: [], future: [], rows: [blank] }, rows);
    expect(travel(history).rows).toEqual([blank]);
    expect(travel(travel(history), true).rows).toEqual(rows);
    expect(mapChanges(rows, 3).rows[0].studentId).toBe("00a-0");
    expect(attest(rows, "")[0].studentId).toBe("00A-0");
  });
  it("starts at the active column and refuses ambiguous or unsupported data without partial changes", () => {
    const [r] = pasteRows([blank], blank.id, "name", "María\tBSEd\t3", create, true);
    expect(r).toMatchObject({ studentId: "", name: "María", program: "BSEd", year: "3" });
    for (const t of [
      "Name\tID\tID\nDemo\t1\t2",
      "ID\tName\tOther\n1\tDemo\tX",
      "1\tExample\n".repeat(2001),
    ]) {
      expect(() => pasteRows([blank], blank.id, "studentId", t, create, false)).toThrow();
    }
    expect(blank.studentId).toBe("");
    const legacy = transform(
      [saved],
      single({ row: 0, column: 0 }),
      "paste",
      false,
      create,
      "0007\tSample One\tBSEd\t2\nID-001\tDemo\tBSEd\t3",
    );
    expect(legacy.updates).toMatchObject([
      { studentId: "ID-001", name: "Demo", program: "", year: "" },
    ]);
    expect(legacy.notice).toContain("1 cannot be changed yet");
    const reordered = transform(
      [saved],
      single({ row: 0, column: 3 }),
      "paste",
      true,
      create,
      "Year\tID\n4\t0007",
    );
    expect(reordered.updates[0]).toMatchObject({ id: saved.id, year: "4", name: saved.name });
  });
  it("flags both occurrences, a saved ID and a missing ID", () => {
    const rows = pasteRows(
      [blank],
      blank.id,
      "studentId",
      "ab-0\tOne\nAB-0\tTwo\n0007\tThree\n\tFour",
      create,
      false,
    );
    const problems = issues(rows, new Set(["0007"]));
    expect(problems.size).toBe(4);
    expect(problems.get(rows[1].id)?.studentId).toContain("twice");
    expect(problems.get(rows[2].id)?.studentId).toContain("Already");
    expect(problems.get(rows[3].id)?.studentId).toContain("Enter");
  });
  it("coalesces cell typing, drops reverted edits, and keeps original membership names separate from term-only details", () => {
    const h = record(
      record({ rows: [blank], past: [], future: [] }, [makeRow("one", { name: "A" })], "cell"),
      [makeRow("one", { name: "AB" })],
      "cell",
    );
    expect(travel(h).rows).toEqual([blank]);
    const edit = merge([], [{ ...saved, name: "Demo Ñ" }]);
    expect(merge(edit, [saved])).toEqual([]);
    const batch = merge(
      edit,
      [edit[0], other].map((row) => ({ ...row, year: "2", archived: true })),
    );
    expect(mapChanges(batch, 5)).toEqual({
      rows: [
        { studentId: "0007", name: "Sample One" },
        { studentId: "008", name: "Sample One" },
      ],
      details: {
        revision: 4,
        editing: [true, true],
        profiles: [
          { name: "Demo Ñ", year: "2", archived: true, program: "BSEd" },
          { name: "Sample One", year: "2", archived: true, program: "BSEd" },
        ],
      },
    });
  });
  it("reconciles saved, pending, duplicate, missing and legacy IDs without positional writes", () => {
    const pending = makeRow("pending", { studentId: "009", name: "Pending" });
    const result = reconcile(
      [saved, other, pending],
      [
        { studentId: "009", name: "Updated" },
        { studentId: "0007", name: "", year: "4" },
        { studentId: "010", name: "New" },
      ],
      true,
    );
    expect(result).toMatchObject({ added: 1, updated: 2, missing: 1, unchanged: 0 });
    expect(result.updates[0]).toMatchObject({ id: "pending", name: "Updated" });
    expect(result.updates[1]).toMatchObject({
      id: "saved",
      name: saved.name,
      year: "4",
      program: "BSEd",
    });
    const duplicate = reconcile(
      [saved],
      [
        { studentId: "0007", name: "One" },
        { studentId: "0007", name: "Two" },
      ],
      true,
    );
    expect(duplicate.duplicates).toBe(2);
    expect(duplicate.updates.every((row) => !row.original)).toBe(true);
    expect(
      issues(
        duplicate.updates.map((row, i) => ({ ...row, id: String(i) })),
        new Set(),
      ).size,
    ).toBe(2);
    const split = reconcile([], [{ studentId: "009" }], true, [
      { studentId: "009" },
      { studentId: "009" },
    ]);
    expect(split.updates[0].duplicateSource).toBe(true);
    const legacy = reconcile(
      [saved, other],
      [
        { studentId: "008", name: other.name },
        { studentId: "0007", name: "Different" },
        { studentId: "010", name: "Student" },
      ],
      false,
    );
    expect(legacy).toMatchObject({ unavailable: ["0007"], updated: 0, unchanged: 1, added: 1 });
    expect(legacy.updates.map((row) => row.studentId)).toEqual(["010"]);
    expect(mapChanges([{ ...saved, name: "Ña\u00a0" }], 4).details?.profiles[0]?.name).toBe("Ña");
  });
  it("reports what happens to each row in order, with tidied IDs", () => {
    const { outcomes } = reconcile(
      [saved, other],
      [
        { studentId: "23190001", name: "New" },
        { studentId: "0007", name: saved.name, year: "4" },
        { studentId: "008", name: other.name },
      ],
      true,
    );
    expect(outcomes.map(({ state, row }) => [state, row.studentId, row.year])).toEqual([
      ["Added", "23-1-90001", ""],
      ["Edited", "0007", "4"],
      ["Unchanged", "008", "1"],
    ]);
    const older = reconcile([saved], [{ studentId: "0007", name: "Different" }], false);
    expect(older.outcomes).toEqual([{ state: "Unavailable", row: saved }]);
  });
  it("keeps unsaved details unless the officer replaces them, and always fills blanks", () => {
    const edited = { ...saved, year: "3" };
    const added = makeRow("added", { studentId: "23-1-90001", name: "Typed", evidence: "Note" });
    const incoming = [
      { studentId: "0007", name: saved.name, program: "BEEd", year: "2", evidence: "" },
      { studentId: "23-1-90001", name: "From file", program: "BSEd", evidence: "" },
    ];
    const kept = reconcile([edited, added], incoming, true, incoming, false);
    expect(kept.conflicts).toBe(2);
    expect(kept.updates).toMatchObject([
      { program: "BEEd", year: "3" },
      { name: "Typed", program: "BSEd", evidence: "Note" },
    ]);
    const replaced = reconcile([edited, added], incoming, true);
    expect(replaced.updates).toMatchObject([{ year: "2" }, { name: "From file" }]);
    expect(reconcile([saved], incoming.slice(0, 1), true, incoming, false).conflicts).toBe(0);
  });
  describe("school IDs", () => {
    const student = (id: string, studentId: string) =>
      makeRow(id, { ...original, studentId, original: { ...original, studentId }, revision: 4 });
    const current = student("current", "23-1-00241");
    const older = student("older", "2019-0457");
    const bareDigits = student("digits", "22190001");
    const problem = "Use the format 23-1-00241: year, semester, number.";

    it("tidies a new ID, keeps an exact match and never edits a saved one", () => {
      const typed = makeRow("typed", { studentId: "24 1 90002", name: "Ana" });
      const [tidied, untouched] = settleIds([typed, older], [current]);
      expect(tidied.studentId).toBe("24-1-90002");
      expect(untouched).toBe(older);
      expect(settleId("22190001", new Set(["22190001"]))).toBe("22190001");
      expect(settleId("3100241", new Set())).toBe("3100241");
    });
    it("updates saved students from a list spelled differently", () => {
      const result = reconcile(
        [current, older, bareDigits],
        [
          { studentId: "23100241", name: "Updated" },
          { studentId: "2019-0457", name: "Older Updated" },
          { studentId: "22-1-90001", name: "Digits Updated" },
          { studentId: "24–1–90002", name: "New" },
        ],
        true,
      );
      expect(result).toMatchObject({ updated: 3, added: 1, duplicates: 0, missing: 0 });
      expect(result.updates.map((row) => row.studentId)).toEqual([
        "23-1-00241",
        "2019-0457",
        "22190001",
        "24-1-90002",
      ]);
    });
    it("flags rows that become the same ID", () => {
      const result = reconcile([], [{ studentId: "24190002" }, { studentId: "24-1-90002" }], true);
      expect(result.duplicates).toBe(2);
      const rows = result.updates.map((row, index) => ({ ...row, id: String(index), name: "A" }));
      expect([...issues(rows, new Set()).values()].map((found) => found.studentId)).toEqual(
        Array(2).fill("This ID appears twice or more in your changes."),
      );
    });
    it("flags other shapes on new students only", () => {
      const rows = ["3100241", "2023-00241", "24-1-90002"].map((studentId) =>
        makeRow(studentId, { studentId, name: "New" }),
      );
      const found = issues([...rows, { ...older, name: "Edited" }], new Set(["2019-0457"]));
      expect([...found]).toEqual([
        ["3100241", { studentId: problem }],
        ["2023-00241", { studentId: problem }],
      ]);
    });
    it("recognises a student saved earlier without dashes", () => {
      const typed = makeRow("typed", { studentId: "22-1-90001", name: "New" });
      expect(issues([typed], new Set(["22190001"])).get("typed")?.studentId).toContain("Already");
    });
    it("finds an ID with or without dashes", () => {
      const finds = (query: string) => isMatch(searchTerms(query), current.name, current.studentId);
      for (const query of ["", "23-1-00241", "23100241", "23 1 002", "00241", "sample"])
        expect(finds(query), query).toBe(true);
      for (const query of ["24100241", "sample 9"]) expect(finds(query), query).toBe(false);
    });
  });
  it("keeps ranges on their original students and ignores fill from insertion", () => {
    const range = { anchor: { row: 1, column: 1 }, end: { row: 2, column: 3 } };
    const selection = remember([insertion, saved, other], range);
    expect(locate([insertion, blank, saved, other], selection)).toEqual({
      anchor: { row: 2, column: 1 },
      end: { row: 3, column: 3 },
    });
    expect(locate([insertion, other], selection)).toEqual(single({ row: 0, column: 0 }));
    expect(
      transform(
        [insertion, saved, other],
        { anchor: { row: 0, column: 1 }, end: range.end },
        "fill",
        true,
        create,
      ).updates,
    ).toEqual([]);
  });
  it("matches a reordered ID block and applies ID-free scalar, fill and clear in visual order", () => {
    const rows = [other, saved];
    const selection = { anchor: { row: 0, column: 0 }, end: { row: 1, column: 3 } };
    const paste = transform(
      rows,
      selection,
      "paste",
      true,
      create,
      "0007\tFirst\tBEEd\t3\n999\tSecond\tBPEd\t4",
    );
    expect(paste.notice).toContain("1 updated, 1 added, 1 not in this list");
    expect(paste.updates.map((row) => [row.studentId, row.name, row.year])).toEqual([
      ["0007", "First", "3"],
      ["999", "Second", "4"],
    ]);
    const yearRange = { anchor: { row: 0, column: 3 }, end: { row: 1, column: 3 } };
    expect(transform(paste.updates, yearRange, "fill", true, create).updates[0].year).toBe("3");
    expect(
      transform(rows, yearRange, "paste", true, create, "5").updates.map((row) => row.year),
    ).toEqual(["5", "5"]);
    expect(
      transform(rows, selection, "clear", true, create).updates.map((row) => [
        row.name,
        row.studentId,
      ]),
    ).toEqual([
      ["", "008"],
      ["", "0007"],
    ]);
    expect(transform(rows, selection, "paste", false, create, "X").updates[0].studentId).toBe("X");
    expect(rank(paste.updates, "year", true).get("saved")).toBe(1);
    expect(() =>
      merge(
        [],
        Array.from({ length: 2001 }, () => ({ ...create(), name: "Student" })),
      ),
    ).toThrow("2,000");
  });
  it("copies exact text and preserves blank rows when pasting a column", () => {
    const rows = [
      { ...saved, name: '=Ñ "A"' },
      { ...other, name: "" },
      { ...saved, id: "third", name: "Other" },
    ];
    const range = { anchor: { row: 0, column: 1 }, end: { row: 2, column: 1 } };
    const text = copyRange(rows, range);
    expect(text).not.toContain("'=");
    expect(
      transform(rows, range, "paste", true, create, text).updates.map((row) => row.name),
    ).toEqual(rows.map((row) => row.name));
    const additions = transform(
      [insertion, ...rows],
      single({ row: 0, column: 0 }),
      "paste",
      true,
      create,
      "01\tAna\n02\tLeo",
    ).updates;
    expect(additions.every((row) => !row.original)).toBe(true);
  });
  it("will only confirm a staged result matching the exact reviewed profiles and rows", () => {
    const edited = { ...saved, name: "Updated" };
    const view = {
      handle: "handle",
      digest: "digest",
      status: "review",
      confirmationAllowed: true,
      rows: [
        {
          sourceRow: 1,
          studentId: "0007",
          name: saved.name,
          profile: { name: "Updated", year: "1", program: "BSEd", archived: false },
        },
      ],
    };
    expect(matchesReview(view, [edited])).toBe(true);
    expect(matchesReview(view, [{ ...edited, archived: true }])).toBe(false);
    expect(matchesReview(view, [{ ...edited, exclude: true }])).toBe(false);
    expect(matchesReview({ ...view, confirmationAllowed: false }, [edited])).toBe(false);
  });
  it("round-trips a trailing blank and keeps accented text, tabs and formula-like text unchanged", () => {
    const rows = [
      { ...saved, name: "=Ñ\tÉ" },
      { ...other, name: "" },
    ];
    const range = { anchor: { row: 0, column: 1 }, end: { row: 1, column: 1 } };
    expect(
      transform(rows, range, "paste", true, create, copyRange(rows, range)).updates.map(
        (row) => row.name,
      ),
    ).toEqual(["=Ñ\tÉ", ""]);
  });
  it("quotes spreadsheet delimiters and neutralizes formula prefixes", () => {
    expect(delimited([{ studentId: "001", name: "=SUM(1,2)" }], ",", false)).toBe(
      'Student ID,Name\r\n001,"\'=SUM(1,2)"',
    );
  });
});

describe("pasting into the table", () => {
  it("reads the same headings as Import list", () => {
    expect(
      parseBlock(
        "studentId",
        "Student No.\tFull Name\tDegree Program\tYr Level\n1\tA\tBSEd\t2",
        true,
      ),
    ).toEqual({
      columns: ["studentId", "name", "program", "year"],
      data: [["1", "A", "BSEd", "2"]],
    });
  });

  it("points to Import list when a column is unknown", () => {
    expect(() => parseBlock("studentId", "Student ID\tSection\n1\tA", true)).toThrow(
      "use Import list",
    );
  });
});
