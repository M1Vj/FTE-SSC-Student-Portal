import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  NOT_ON_ROSTER,
  parseRoster,
  reportGroupKey,
  reportGroupMatches,
  reportStudentStatus,
  rosterProblemText,
  sectionReport,
  sectionReportCsv,
  studentGroupKey,
  ROSTER_MAX_BYTES,
  ROSTER_MAX_STUDENTS,
} from "../src/domain/payments-up1";

const header = "studentId,name,program,year\n";
const student = (studentId: string, name = "Synthetic") => ({
  studentId,
  name,
  program: "BSIT",
  year: "3",
});

describe("Roster import problems (H-1)", () => {
  it("Scenario: Given row 3 repeats a student ID, When checked, Then one row needs fixing and row 3 is named", () => {
    const result = parseRoster(header + "S-0041,Ana,BSIT,3\nS-0041,Ben,BSIT,3\nS-3,Cy,BSIT,3");
    expect(result.total).toBe(3);
    expect(result.problems).toEqual([{ row: 3, message: "S-0041 appears twice" }]);
    expect(rosterProblemText(result.problems[0])).toBe("Row 3: S-0041 appears twice");
  });

  it("Scenario: Given several bad rows, When checked, Then every bad row is listed with its line number", () => {
    const result = parseRoster(
      header +
        ",No ID,BSIT,3\n" +
        "S-2,Ana,,\n" +
        "S 3,Spaced,BSIT,3\n" +
        `S-4,${"x".repeat(161)},BSIT,3\n` +
        "S-5,Ok,BSIT,3,extra,more\n" +
        "S-6,Fine,BSIT,3",
    );
    expect(result.total).toBe(6);
    expect(result.problems.map(rosterProblemText)).toEqual([
      "Row 2: student ID is missing",
      "Row 3: program and year are missing",
      "Row 4: student ID S 3 can use only letters, numbers and dashes",
      "Row 5: name is too long (160 characters at most)",
      "Row 6: has 6 columns, but the header has 4",
    ]);
    expect(result.students.map((s) => s.studentId)).toEqual(["S-6"]);
  });

  it("Scenario: Given blank lines and a quoted multi-line cell, Then row numbers match the pasted lines", () => {
    const result = parseRoster(header + '\nS-1,"Two\nLines",BSIT,3\n\nS-1,Again,BSIT,3');
    expect(result.problems).toEqual([
      { row: 3, message: "name has a tab, line break or other hidden character" },
      { row: 6, message: "S-1 appears twice" },
    ]);
  });

  it("Scenario: Given a stray quote, Then the row is named and nothing is accepted", () => {
    const result = parseRoster(header + 'S-1,Ana,BSIT,3\nS-2,"bad,BSIT,3');
    expect(result.students).toEqual([]);
    expect(result.problems).toEqual([
      {
        row: 3,
        message: "column 2 has a quote mark that is never closed. Put quotes around the whole cell",
      },
    ]);
    expect(parseRoster(header + 'S-1,An"a,BSIT,3').problems).toEqual([
      {
        row: 2,
        message: "column 2 has a quote mark inside a cell. Put quotes around the whole cell",
      },
    ]);
  });

  it("Scenario: Given an empty paste, Then a list-level problem is returned instead of an exception", () => {
    for (const input of ["", " \t\r\n "]) {
      const result = parseRoster(input);
      expect(result).toEqual({
        students: [],
        total: 0,
        problems: [{ row: 0, message: "The list is empty. Add one student per line." }],
      });
      expect(rosterProblemText(result.problems[0])).toBe(
        "The list is empty. Add one student per line.",
      );
    }
  });

  it("Scenario: Given a structured array with a bad record, Then the record index is reported", () => {
    expect(parseRoster([student("S-1"), "nope", { ...student("S-3"), name: 7 }]).problems).toEqual([
      { row: 2, message: "is not a student record" },
      { row: 3, message: "name must be text" },
    ]);
    expect(parseRoster([])).toEqual({ students: [], problems: [], total: 0 });
    expect(parseRoster(42).problems).toEqual([{ row: 0, message: "Paste a list of students." }]);
  });
});

describe("Roster headers are optional (H-2)", () => {
  it.each([
    "Student ID,Name,Program,Year",
    "STUDENT ID,FULL NAME,COURSE,YEAR LEVEL",
    "student_id,name,program,year",
    "studentId,name,program,year",
  ])("Scenario: Given the header %j, When checked, Then it maps to the roster fields", (head) => {
    expect(parseRoster(`${head}\nS-1,Ana,BSIT,3`)).toEqual({
      students: [{ ...student("S-1", "Ana") }],
      problems: [],
      total: 1,
    });
  });

  it("Scenario: Given a sheet header in another order with legacy College and Section columns, Then both are ignored and columns follow the header", () => {
    expect(
      parseRoster(
        "Section\tYear level\tCollege\tStudent ID\tEmail\tName\tProgram\nA\t3\tCCS\ts-1\tx@example.invalid\tAna\tBSIT",
      ).students,
    ).toStrictEqual([{ ...student("S-1", "Ana") }]);
  });

  it("Scenario: Given no header row, When checked, Then columns are read by position and legacy fifth/sixth columns are ignored", () => {
    expect(parseRoster("S-1\tCruz, Ana\tBSIT\t3\tA\nS-2\tBen\tBSIT\t3\tA\tCCS")).toStrictEqual({
      students: [{ ...student("S-1", "Cruz, Ana") }, { ...student("S-2", "Ben") }],
      problems: [],
      total: 2,
    });
    expect(parseRoster("S-1,Ana,BSIT,3,A,CCS,extra").problems).toEqual([
      { row: 1, message: "has 7 columns. Use student ID, name, program, year" },
    ]);
  });

  it("Scenario: Given a header missing a required column or naming one twice, Then row 1 is reported", () => {
    expect(parseRoster("Student ID,Name,Program,Section\nS-1,Ana,BSIT,A").problems).toEqual([
      { row: 1, message: "the header has no year column" },
    ]);
    expect(parseRoster("Student ID,Name,Name,Program,Year\nS-1,A,B,C,3").problems).toEqual([
      { row: 1, message: "the header has name twice" },
    ]);
  });
});

describe("Roster limits (L-2)", () => {
  it("Scenario: Given more students than the limit, Then the spec sentence uses thousands separators", () => {
    expect(ROSTER_MAX_STUDENTS).toBe(3000);
    expect(ROSTER_MAX_BYTES).toBe(1024 * 1024);
    const rows = Array.from({ length: 3412 }, (_, i) => `S-${i},N,P,1,A`).join("\n");
    const result = parseRoster(rows);
    expect(result.total).toBe(3412);
    expect(result.problems).toContainEqual({
      row: 0,
      message: "This list has 3,412 students. The limit is 3,000 per collection.",
    });
    expect(parseRoster(Array(3001).fill(student("S-1"))).problems[0]).toEqual({
      row: 0,
      message: "This list has 3,001 students. The limit is 3,000 per collection.",
    });
    expect(parseRoster(Array.from({ length: 3000 }, (_, i) => student(`S-${i}`))).problems).toEqual(
      [],
    );
  });

  it("Scenario: Given text above 1 MB, Then the list is refused before parsing", () => {
    expect(parseRoster("x".repeat(ROSTER_MAX_BYTES + 1))).toEqual({
      students: [],
      total: 0,
      problems: [{ row: 0, message: "This list is too big. The limit is 1 MB." }],
    });
  });

  it("Scenario: Given a multi-byte paste above 1 MB, Then the byte limit still rejects it", () => {
    const input = Array.from(
      { length: 3000 },
      (_, i) => `S-${i},${"界".repeat(160)},BSIT,3,A`,
    ).join("\n");
    expect(input.length).toBeLessThan(ROSTER_MAX_BYTES);
    expect(new TextEncoder().encode(input).byteLength).toBeGreaterThan(ROSTER_MAX_BYTES);
    expect(parseRoster(input).problems).toEqual([
      { row: 0, message: "This list is too big. The limit is 1 MB." },
    ]);
  });
});

type Status = "verified" | "pending" | "rejected";
const paid = (studentId: string, paymentStatus: Status, year = "3", n = 1) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  reference: `PAY-0000-${String(n).padStart(4, "0")}`,
  identity: { studentId, name: `Payer ${studentId}`, program: "BSIT", year },
  paymentStatus,
  totalCents: 10000,
});
const rosterOf = (ids: string[], year = "3") =>
  parseRoster(ids.map((id) => ({ ...student(id, `Roster ${id}`), year }))).students;

describe("Program & year report keeps off-roster payers apart (M-3)", () => {
  it("Scenario: Given a roster and rejected, pending and verified payers who are not on it, Then group numbers add up to the roster", () => {
    const report = sectionReport(rosterOf(["S-1", "S-2", "S-3"]), [
      paid("S-1", "verified", "3", 1),
      paid("X-1", "rejected", "3", 2),
      paid("X-2", "verified", "2", 3),
      paid("X-3", "pending", "3", 4),
    ]);
    expect(report.groups).toEqual([
      {
        program: "BSIT",
        year: "3",
        paid: 1,
        pending: 0,
        notPaid: 2,
        verifiedCents: 10000,
      },
    ]);
    expect(report.offRoster).toEqual({ paid: 1, pending: 1, verifiedCents: 10000 });
    expect(report.notPaid.map((s) => s.studentId)).toEqual(["S-2", "S-3"]);
    const expected = report.groups.reduce((n, g) => n + g.paid + g.pending + g.notPaid, 0);
    expect(expected).toBe(report.rosterCount);
  });

  it("Scenario: Given no roster, Then every payer is grouped by program & year and offRoster is null", () => {
    const report = sectionReport([], [paid("X-1", "verified"), paid("X-2", "rejected", "3", 2)]);
    expect(report.offRoster).toBeNull();
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]).toMatchObject({ paid: 1, notPaid: 1 });
    expect(report.students.map((s) => [s.studentId, s.status, s.onRoster])).toEqual([
      ["X-1", "verified", false],
      ["X-2", "not_paid", false],
    ]);
  });
});

describe("Group students carry status and PAY code (M-1)", () => {
  it("Scenario: Given roster students with verified, pending and no payments, Then each student has a status and the deciding PAY code", () => {
    const report = sectionReport(rosterOf(["S-1", "S-2", "S-3"]), [
      paid("S-1", "rejected", "3", 1),
      paid("S-1", "verified", "3", 2),
      paid("S-2", "pending", "3", 3),
      paid("S-3", "rejected", "3", 4),
      paid("X-9", "verified", "3", 5),
      paid("X-8", "rejected", "3", 6),
    ]);
    expect(
      report.students.map((s) => [s.studentId, s.status, s.onRoster, s.reference, s.submissionId]),
    ).toEqual([
      ["S-1", "verified", true, "PAY-0000-0002", paid("S-1", "verified", "3", 2).id],
      ["S-2", "pending", true, "PAY-0000-0003", paid("S-2", "pending", "3", 3).id],
      ["S-3", "not_paid", true, "", ""],
      ["X-9", "verified", false, "PAY-0000-0005", paid("X-9", "verified", "3", 5).id],
    ]);
    expect(report.students[0].name).toBe("Roster S-1");
    expect(reportStudentStatus(report, report.students[0])).toBe("Verified");
    expect(reportStudentStatus(report, report.students[1])).toBe("Pending verification");
    expect(reportStudentStatus(report, report.students[2])).toBe("Not yet paid");
    expect(reportStudentStatus(report, report.students[3])).toBe("Paid, not on roster");
    expect(studentGroupKey(report, report.students[3])).toBe(NOT_ON_ROSTER);
    expect(studentGroupKey(report, report.students[0])).toBe(reportGroupKey(report.groups[0]));
  });
});

describe("Program & year CSV follows the view (M-2)", () => {
  const report = sectionReport(
    [...rosterOf(["S-1", "S-2"], "2"), ...rosterOf(["S-3"], "3")],
    [
      paid("S-1", "verified", "2", 1),
      paid("S-3", "pending", "3", 2),
      paid("X-1", "verified", "2", 3),
    ],
  );
  const lines = (csv: string) => csv.replace(/^\uFEFF/, "").split("\r\n");

  it("Scenario: Given the BSIT · 2 dialog, When its CSV is exported, Then only BSIT · 2 students are in the file", () => {
    const csv = lines(sectionReportCsv(report, { group: reportGroupKey(report.groups[0]) }));
    expect(csv[0]).toBe(
      '"Program","Year","Paid","Pending","Not paid","Verified order value PHP","Student ID","Name","Status","PAY code"',
    );
    expect(csv.slice(1)).toEqual([
      '"BSIT","2","1","0","1","100.00","","","",""',
      `"BSIT","2","","","","","'S-1","Roster S-1","Verified","PAY-0000-0001"`,
      `"BSIT","2","","","","","'S-2","Roster S-2","Not yet paid",""`,
    ]);
  });

  it("Scenario: Given the Not on roster row, When its CSV is exported, Then only off-roster payers are listed", () => {
    const csv = lines(sectionReportCsv(report, { group: NOT_ON_ROSTER }));
    expect(csv.slice(1)).toEqual([
      '"","Not on roster","1","0","","100.00","","","",""',
      `"BSIT","2","","","","","'X-1","Payer X-1","Paid, not on roster","PAY-0000-0003"`,
    ]);
  });

  it("Scenario: Given an active search or filter, Then the page CSV holds only matching groups and no off-roster row", () => {
    const searched = lines(sectionReportCsv(report, { query: "bsit · 3" }));
    expect(searched.slice(1).map((l) => l.split(",")[1])).toEqual(['"3"', '"3"']);
    const filtered = lines(sectionReportCsv(report, { program: "BSIT", year: "2" }));
    expect(filtered.some((l) => l.includes("Not on roster"))).toBe(false);
    const all = lines(sectionReportCsv(report));
    expect(all.filter((l) => l.includes("Not on roster"))).toHaveLength(1);
    expect(all).toHaveLength(1 + 2 + 3 + 1 + 1);
    expect(reportGroupMatches(report.groups[0], { program: "BSEd" })).toBe(false);
  });
});

describe("Report RPC returns the PAY code (M-1 SQL, static)", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261025000301_council_payment_report_rows_reference.sql",
      import.meta.url,
    ),
    "utf8",
  );
  it("Scenario: Given the replacement report RPC, Then it adds id and reference and nothing private", () => {
    const body = sql.split("as $$")[1].split("$$;")[0];
    expect(body).toContain("'id', s.id");
    expect(body).toContain("'reference', s.reference");
    expect(body).toContain("order by s.created_at, s.id");
    expect(body).not.toMatch(
      /'audit'|'proofPath'|'email'|'privacy'|'transactionReference'|select\s+\*/i,
    );
    expect(sql).toContain(
      "returns jsonb language sql stable security invoker set search_path = ''",
    );
    expect(sql).toContain(
      "revoke all on function public.council_payment_report_rows(uuid) from public,anon,authenticated",
    );
    expect(sql).toContain(
      "grant execute on function public.council_payment_report_rows(uuid) to service_role",
    );
  });
});
