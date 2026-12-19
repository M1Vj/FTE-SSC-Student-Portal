import { describe, expect, it } from "vitest";
import { parseClassList } from "../src/domain/payments-csv";
import { paymentCsvCell } from "../src/domain/payments";

it.each(["=", "+", "-", "@", "  =", "\n+"])(
  "Scenario: the shared class-cash CSV cell escapes formula prefix %j and quotes",
  (prefix) => {
    expect(paymentCsvCell(`${prefix}FORMULA("x")`)).toBe(`"'${prefix}FORMULA(""x"")"`);
    expect(paymentCsvCell("00123")).toBe('"00123"');
  },
);

describe("Scenario: class cash imports quoted spreadsheet records", () => {
  it.each([
    ['S1,"Cruz, Ana",BSIT,2', "Cruz, Ana"],
    ['S1,"Cruz, ""Ana""",BSIT,2', 'Cruz, "Ana"'],
    ['S1\t"Cruz, Ana"\tBSIT\t2', "Cruz, Ana"],
    ['S1\t"Cruz\tAna"\tBSIT\t2', "Cruz\tAna"],
    ['S1,"Cruz\nAna",BSIT,2\n', "Cruz\nAna"],
    ['studentId,name,program,year\r\nS1,"Cruz, Ana",BSIT,2\r\n', "Cruz, Ana"],
    ['studentId,name,program,year,section\r\nS1,"Cruz, Ana",BSIT,2,A\r\n', "Cruz, Ana"],
  ])("preserves quoted columns in %s", (input, name) => {
    expect(parseClassList(input)).toEqual({
      students: [{ studentId: "S1", name, program: "BSIT", year: "2" }],
      problems: [],
    });
  });
  it.each(['S1,"Cruz, Ana,BSIT,2', 'S1,Cr"uz,BSIT,2', 'S1,"Cruz"oops,BSIT,2'])(
    "rejects malformed quoting with its source row: %s",
    (row) => {
      const parsed = parseClassList(`studentId,name,program,year\r\n${row}`);
      expect(parsed.students).toEqual([]);
      expect(parsed.problems).toEqual([expect.stringMatching(/^Row 2, column 2: .*quot/i)]);
    },
  );
  it("rejects surplus columns rather than silently shifting identity fields", () => {
    expect(parseClassList("S1,Ana,BSIT,2,A,C,extra").problems).toEqual([
      "Row 1, column 7: unexpected column",
    ]);
  });
  it("maps a reordered header by name and ignores legacy College and Section columns", () => {
    expect(
      parseClassList("Name,Section,College,Student ID,Year Level,Program\nAna,A,CCS,S1,2,BSIT"),
    ).toStrictEqual({
      students: [{ studentId: "S1", name: "Ana", program: "BSIT", year: "2" }],
      problems: [],
    });
    expect(parseClassList("Name,Student ID\nAna,S1")).toStrictEqual({
      students: [{ studentId: "S1", name: "Ana", program: "", year: "" }],
      problems: [],
    });
  });
  it("ignores legacy fifth and sixth columns of a headerless record", () => {
    expect(parseClassList("S1,Ana,BSIT,2,A")).toStrictEqual({
      students: [{ studentId: "S1", name: "Ana", program: "BSIT", year: "2" }],
      problems: [],
    });
    expect(parseClassList("S1,Ana,BSIT,2,A,CCS")).toStrictEqual({
      students: [{ studentId: "S1", name: "Ana", program: "BSIT", year: "2" }],
      problems: [],
    });
  });
  it("names a missing required column and the row that needs the value", () => {
    expect(parseClassList("Student ID,Program,Year\nS1,BSIT,2")).toStrictEqual({
      students: [],
      problems: ["Row 1: name column is missing", "Row 2: name is missing"],
    });
    expect(parseClassList("Name,Program,Year\nAna,BSIT,2")).toStrictEqual({
      students: [],
      problems: ["Row 1: student ID column is missing", "Row 2: student ID is missing"],
    });
  });
  it("retains duplicate checks and physical row numbers after a blank line", () => {
    expect(parseClassList("S1,Ana,BSIT,2\n\nS1,Ben,BSIT,2\n").problems).toEqual([
      "Row 3: S1 appears twice",
    ]);
  });
});
