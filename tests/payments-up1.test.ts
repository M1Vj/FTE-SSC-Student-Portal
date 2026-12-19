import { describe, expect, it } from "vitest";
import {
  parseRoster,
  sectionReport,
  sectionReportCsv,
  paymentReceipt,
} from "../src/domain/payments-up1";
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  IDENTITY_FIELDS,
  parsePayable,
  prepareSubmission,
  transitionSubmission,
  type PaymentSubmission,
} from "../src/domain/payments";

const payable = paymentFixtures()[0];
function submission(studentId: string, status = "verified"): PaymentSubmission {
  const data = prepareSubmission(
    payable,
    {
      identity: { studentId, name: "Synthetic Student", program: "BSIT", year: "3", section: "A" },
      extras: {},
      lines: [{ variantId: "L-Polo", quantity: 1 }],
      methodId: "gcash",
      transactionReference: studentId,
      paidCents: 50000,
      consent: true,
    },
    [],
  );
  const s = {
    ...data,
    id: studentId,
    reference: "PAY-0000-0001",
    proofPath: "private-proof",
    audit: [],
  };
  return status === "pending"
    ? s
    : transitionSubmission(
        s,
        { version: 1, action: "verified" },
        "private-officer",
        Date.parse("2026-10-23T10:00:00Z"),
      );
}
describe("PAY UP1 domain acceptance", () => {
  it.each(["", "\n \t \r\n", "\uFEFF\r\n"])(
    "Scenario: Given a TSV header after %j, When imported, Then a comma stays in the name",
    (prefix) => {
      expect(
        parseRoster(`${prefix}studentId\tname\tprogram\tyear\nS1\tCruz, Ana\tBSIT\t2`).students,
      ).toEqual([
        {
          studentId: "S1",
          name: "Cruz, Ana",
          program: "BSIT",
          year: "2",
        },
      ]);
    },
  );
  it("Scenario: Given a TSV missing year, When imported, Then a comma cannot replace the missing column", () => {
    expect(parseRoster("studentId\tname\tprogram\tyear\nS1\tCruz, Ana\tBSIT")).toEqual({
      students: [],
      total: 1,
      problems: [{ row: 2, message: "year is missing" }],
    });
  });
  it("Scenario: Given quoted CSV headers and a comma in a quoted name, Then CSV imports as before and ignores legacy section", () => {
    expect(
      parseRoster('"studentId","name","program","year","section"\nS1,"Cruz, Ana",BSIT,2,A')
        .students,
    ).toEqual([{ studentId: "S1", name: "Cruz, Ana", program: "BSIT", year: "2" }]);
  });
  it("Scenario: Given a CSV header and tabs in a row, Then tabs remain field content subject to field validation", () => {
    expect(parseRoster("studentId,name,program,year\nS1,Cruz\tAna,BSIT,2").problems).toEqual([
      { row: 2, message: "name has a tab, line break or other hidden character" },
    ]);
    expect(parseRoster("studentId,name,program,year\nS1,Cruz\tAna,BSIT").problems).toEqual([
      { row: 2, message: "name has a tab, line break or other hidden character" },
    ]);
  });
  it("Scenario: Given empty, whitespace-only or header-only input, Then existing outcomes are unchanged", () => {
    for (const input of ["", " \t\r\n "])
      expect(parseRoster(input).problems).toEqual([
        { row: 0, message: "The list is empty. Add one student per line." },
      ]);
    for (const delimiter of [",", "\t"])
      expect(parseRoster(["studentId", "name", "program", "year"].join(delimiter))).toEqual({
        students: [],
        problems: [],
        total: 0,
      });
  });
  it("Scenario: six-student roster reports 3 paid, 1 pending, 2 not paid and safe CSV", () => {
    const roster = parseRoster(
      "studentId,name,program,year\n" +
        Array.from({ length: 6 }, (_, i) => `S-${i},"Surname, ${i}",BSIT,3`).join("\n"),
    ).students;
    const rows = [
      submission("S-0"),
      submission("S-1"),
      submission("S-2"),
      submission("S-3", "pending"),
    ];
    const report = sectionReport(roster, rows);
    expect(report.groups).toEqual([
      {
        program: "BSIT",
        year: "3",
        paid: 3,
        pending: 1,
        notPaid: 2,
        verifiedCents: 135000,
      },
    ]);
    expect(report.notPaid.map((p) => p.studentId)).toEqual(["S-4", "S-5"]);
    expect(sectionReportCsv(report)).toContain('"3","1","2","1350.00"');
    const hostile = sectionReport(
      parseRoster([
        { studentId: "00123", name: "=HYPERLINK()", program: "@bad", year: "1", section: "A" },
      ]).students,
      [],
    );
    expect(sectionReportCsv(hostile)).toContain("'@bad");
    expect(sectionReportCsv(hostile)).toContain("'=HYPERLINK()");
    expect(sectionReportCsv(hostile)).toContain("'00123");
  });
  it("Scenario: legacy section keys on stored payables and submissions are silently ignored", () => {
    expect(Object.keys(IDENTITY_FIELDS)).not.toContain("section");
    const parsedPayable = parsePayable({
      ...payable,
      identityFields: [...payable.identityFields, { key: "section", required: true }],
    });
    expect(parsedPayable.identityFields.map((f) => f.key)).not.toContain("section");
    const legacyPayable = {
      ...payable,
      identityFields: [
        ...payable.identityFields,
        { key: "section" as unknown as "year", required: true },
      ],
    };
    const submitted = prepareSubmission(
      legacyPayable,
      {
        identity: { studentId: "S-9", name: "Ana", program: "BSIT", year: "2", section: "A" },
        extras: {},
        lines: [{ variantId: "L-Polo", quantity: 1 }],
        methodId: "gcash",
        transactionReference: "LEGACY-SEC-1",
        paidCents: 50000,
        consent: true,
      },
      [],
    );
    expect(submitted.identity).toEqual({
      studentId: "S-9",
      name: "Ana",
      program: "BSIT",
      year: "2",
    });
  });
  it("rejects duplicate IDs, malformed CSV and overlarge rosters", () => {
    expect(
      parseRoster("studentId,name,program,year,section\na,A,X,1,A\nA,B,X,1,A").problems,
    ).toEqual([{ row: 3, message: "A appears twice" }]);
    expect(parseRoster('studentId,name,program,year,section\na,"bad,X,1,A').problems).toHaveLength(
      1,
    );
    expect(parseRoster(Array(10001).fill({})).problems[0].row).toBe(0);
  });
  it("Scenario: receipts use saved order value, masked identities and real verification evidence", () => {
    const s = submission("S-123");
    const receipt = paymentReceipt(s, payable, Date.parse("2026-10-23T11:00:00Z"));
    expect(receipt.validity).toBe("VALID");
    expect(receipt.verifiedAt).toBe("2026-10-23T10:00:00.000Z");
    expect(receipt.totalCents).toBe(45000);
    expect(JSON.stringify(receipt)).not.toMatch(/private-proof|private-officer|S-123|50000/);
    const contribution = paymentReceipt({
      ...s,
      goods: false,
      lines: s.lines.map((line) => ({ ...line, label: "hidden-line-label" })),
    });
    expect(contribution.lines.map((line) => line.label)).toEqual(["Contribution"]);
    expect(JSON.stringify(contribution)).not.toContain("hidden-line-label");
    const refunded = paymentReceipt(
      transitionSubmission(
        s,
        { version: 2, action: "refunded", reason: "Officer correction" },
        "officer",
      ),
      payable,
    );
    expect(refunded).toMatchObject({ validity: "NOT VALID", verifiedAt: null });
    expect(paymentReceipt({ ...s, audit: [] }, payable).validity).toBe("NOT VALID");
  });
});
