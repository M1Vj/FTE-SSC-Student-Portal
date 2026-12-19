import { describe, expect, it } from "vitest";
import { previewRosterImport, MAX_ROSTER_PREVIEW_ROWS } from "../src/domain/student-roster-import";
const reference = { studentId: "S-1", name: "Synthetic Student" };
describe("roster import preview", () => {
  it("never matches a name without an ID", () => {
    expect(previewRosterImport([{ name: reference.name }], [reference])[0]).toMatchObject({
      status: "needs_review",
      normalizedId: null,
      problems: ["missing_id"],
    });
  });
  it("offers only candidates, not verified identities", () => {
    expect(previewRosterImport([reference], [reference])[0].status).toBe("existing_id_candidate");
    expect(previewRosterImport([reference])[0].status).toBe("new_id_candidate");
  });
  it("retains raw input while exposing normalization", () => {
    const row = { studentId: " s-1 ", name: "Synthetic Student" };
    expect(previewRosterImport([row], [reference])[0]).toMatchObject({
      input: row,
      normalizedId: "S-1",
    });
  });
  it("blocks every imported duplicate, regardless of matching name", () => {
    expect(
      previewRosterImport([reference, { ...reference, studentId: "s-1" }]).every((r) =>
        r.problems.includes("duplicate_import_id"),
      ),
    ).toBe(true);
  });
  it("does not select the first duplicate directory entry", () => {
    expect(previewRosterImport([reference], [reference, reference])[0].problems).toContain(
      "ambiguous_reference_id",
    );
  });
  it("requires review for conflicting names on the same ID", () => {
    expect(
      previewRosterImport([{ ...reference, name: "Other Person" }], [reference])[0].problems,
    ).toContain("name_conflict");
  });
  it("accepts harmless name casing and spacing differences only when IDs match", () => {
    expect(
      previewRosterImport([{ ...reference, name: "  SYNTHETIC   student  " }], [reference])[0]
        .status,
    ).toBe("existing_id_candidate");
  });
  it.each(["S.1", "S/1", "S_1", "S".repeat(41)])(
    "flags attendance-only ID %s without rewriting",
    (studentId) => {
      expect(previewRosterImport([{ studentId, name: "Synthetic" }])[0]).toMatchObject({
        normalizedId: studentId,
        problems: ["payment_id_incompatible"],
      });
    },
  );
  it.each(["S 1", "-S", "S".repeat(65), "Ｓ１", "S\u0000"])(
    "rejects invalid ID %s",
    (studentId) => {
      expect(previewRosterImport([{ studentId, name: "Synthetic" }])[0].problems).toContain(
        "invalid_id",
      );
    },
  );
  it.each(["", "   ", "x".repeat(161), "A\nB"])("rejects unsuitable name", (name) => {
    expect(previewRosterImport([{ studentId: "S-1", name }])[0].status).toBe("needs_review");
  });
  it("handles runtime malformed rows without inferring identity", () => {
    expect(
      previewRosterImport([null, { studentId: 42, name: 42 }] as never).every(
        (r) => r.status === "needs_review",
      ),
    ).toBe(true);
  });
  it("fails closed on invalid directory data", () => {
    expect(() => previewRosterImport([reference], [{ ...reference, studentId: "" }])).toThrow(
      "Invalid directory",
    );
  });
  it("bounds input work", () => {
    expect(() => previewRosterImport(Array(MAX_ROSTER_PREVIEW_ROWS + 1).fill(reference))).toThrow();
    expect(() =>
      previewRosterImport([], Array(MAX_ROSTER_PREVIEW_ROWS + 1).fill(reference)),
    ).toThrow();
  });
  it("does not mutate or alias inputs and ignores signature/attendance extra fields", () => {
    const row = Object.freeze({
      ...reference,
      signature: "",
      attendance: "absent",
    });
    const result = previewRosterImport(Object.freeze([row]), Object.freeze([reference]));
    expect(result[0].input).toEqual(reference);
    expect(result[0].input).not.toBe(row);
    expect(result[0]).not.toHaveProperty("attendance");
  });
  it("handles prototype-like IDs safely", () => {
    expect(previewRosterImport([{ studentId: "constructor", name: "Synthetic" }])[0].status).toBe(
      "new_id_candidate",
    );
  });
});

describe("adversarial identity preview regressions", () => {
  it.each(["ß-1", "ſ-1", "ı-1"])(
    "rejects non-ASCII ID before uppercase expansion: %s",
    (studentId) => {
      const result = previewRosterImport(
        [{ studentId, name: "Synthetic" }],
        [{ studentId: studentId.toUpperCase(), name: "Synthetic" }],
      )[0];
      expect(result.status).toBe("needs_review");
      expect(result.normalizedId).toBeNull();
      expect(result.problems).toContain("invalid_id");
    },
  );
  it.each(["\u200b", "\u2060", "\ufe0f", "\u0085", "\u202eName", "A\u200bB"])(
    "requires review for invisible/control name content",
    (name) => {
      expect(previewRosterImport([{ studentId: "S-1", name }])[0].problems).toContain(
        "invalid_name",
      );
    },
  );
  it("preserves sparse rows as unresolved slots", () => {
    const rows = new Array(3);
    rows[1] = reference;
    const result = previewRosterImport(rows);
    expect(result).toHaveLength(3);
    expect(result.map((row) => row.row)).toEqual([1, 2, 3]);
    expect(result.map((row) => row.status)).toEqual([
      "needs_review",
      "new_id_candidate",
      "needs_review",
    ]);
    expect(result[0].problems).toEqual(["missing_id", "missing_name"]);
  });
  it("fails closed on a sparse directory reference", () => {
    expect(() => previewRosterImport([reference], new Array(1))).toThrow(
      "Invalid directory reference",
    );
  });
  it("allows visible international names and canonical accent equivalence with exact ID", () => {
    expect(
      previewRosterImport(
        [{ studentId: "S-1", name: "Pen\u0303a" }],
        [{ studentId: "S-1", name: "Peña" }],
      )[0].status,
    ).toBe("existing_id_candidate");
  });
});
