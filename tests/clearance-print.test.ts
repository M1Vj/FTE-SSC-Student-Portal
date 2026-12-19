import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClearancePrint } from "../src/components/admin/clearance/clearance-print";
import {
  validateClearancePrintData,
  formatClearancePrintAmount,
  type ClearancePrintData,
} from "../src/domain/clearance-print";
const fixture = (): ClearancePrintData => ({
  caseId: "synthetic-001",
  revision: 2,
  termLabel: "1st Semester, A.Y. 2026–2027",
  student: {
    name: "Example Student",
    id: "TEST-001",
    programAndYear: "Example Program · Year 2",
    faculty: "Teacher Education",
  },
  finances: { collectiblesCents: 10001, balanceCents: null, finesCents: 0 },
  signoffRoles: [
    "Course Org. Treasurer",
    "FTE-SSC Finance Officer",
    "USSC-Baybay Treasurer",
    "FTE Dean",
  ],
});
describe("clearance draft printing", () => {
  it("uses one term, all template fields and four pending sign-offs", () => {
    const html = renderToStaticMarkup(createElement(ClearancePrint, { data: fixture() }));
    expect(html).toContain("DRAFT — NOT AN ISSUED CLEARANCE");
    expect(html.match(/1st Semester/g)).toHaveLength(1);
    expect(html).not.toContain("2025");
    for (const role of fixture().signoffRoles) expect(html).toContain(role);
    expect(html.match(/Awaiting sign-off/g)).toHaveLength(4);
    expect(html).toContain("Not recorded");
    expect(html).toContain("PHP 0.00");
    expect(html).toContain("PHP 100.01");
    expect(html).not.toContain("<script");
  });
  it("escapes user text", () => {
    const data = fixture();
    data.student.name = '<script>alert("x")</script>';
    const html = renderToStaticMarkup(createElement(ClearancePrint, { data }));
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
  it.each([NaN, Infinity, -1, 0.1, Number.MAX_SAFE_INTEGER])(
    "rejects invalid money %s",
    (value) => {
      const data = fixture();
      data.finances.balanceCents = value;
      expect(() => validateClearancePrintData(data)).toThrow();
      expect(() => formatClearancePrintAmount(value)).toThrow();
    },
  );
  it.each(["", "\u200b", "a\nb", "x".repeat(201)])("rejects unusable/overlong name %s", (name) => {
    const data = fixture();
    data.student.name = name;
    expect(() => validateClearancePrintData(data)).toThrow();
  });
  it("rejects empty/duplicate or oversized signoff configuration", () => {
    for (const roles of [
      [],
      Array.from({ length: 21 }, (_, i) => `role-${i}`),
      ["a", "A", "b", "c"],
    ]) {
      expect(() => validateClearancePrintData({ ...fixture(), signoffRoles: roles })).toThrow();
    }
  });
  it("preserves international name", () => {
    const data = fixture();
    data.student.name = "José Dela Peña";
    expect(() => validateClearancePrintData(data)).not.toThrow();
  });
  it("does not render extra actor, evidence, signature or approval properties", () => {
    const data = {
      ...fixture(),
      signature: "signed-secret",
      evidenceDescription: "medical-secret",
      cleared: true,
    };
    const html = renderToStaticMarkup(createElement(ClearancePrint, { data }));
    expect(html).not.toContain("signed-secret");
    expect(html).not.toContain("medical-secret");
    expect(html).toContain("NOT AN ISSUED CLEARANCE");
  });
  it("rejects bad revision and missing projection", () => {
    expect(() => validateClearancePrintData({ ...fixture(), revision: -1 })).toThrow();
    expect(() => validateClearancePrintData(null as unknown as ClearancePrintData)).toThrow();
  });
});

it("rejects sparse roles rather than dropping a signature box", () => {
  const data = fixture();
  const roles = ["a", "b", "c", "d"];
  delete roles[1];
  data.signoffRoles = roles;
  expect(() => validateClearancePrintData(data)).toThrow();
});
it("rejects projections beyond the tested print layout bounds", () => {
  for (const change of [
    { caseId: "x".repeat(65) },
    { termLabel: "x".repeat(201) },
    { student: { ...fixture().student, name: "x".repeat(201) } },
    { student: { ...fixture().student, programAndYear: "x".repeat(404) } },
    { student: { ...fixture().student, faculty: "x".repeat(81) } },
    { signoffRoles: ["x".repeat(201), "b", "c", "d"] },
  ])
    expect(() => validateClearancePrintData({ ...fixture(), ...change })).toThrow();
});

it.each([1, 4, 20])(
  "preserves all %s stored sign-offs and hides the label for a single sign-off",
  (count) => {
    const data = {
      ...fixture(),
      signoffRoles: Array.from({ length: count }, (_, i) => `Configured office ${i + 1}`),
    };
    const html = renderToStaticMarkup(createElement(ClearancePrint, { data }));
    expect(html.match(/Awaiting sign-off/g)).toHaveLength(count);
    for (const role of data.signoffRoles) {
      if (count === 1) expect(html).not.toContain(role);
      else expect(html).toContain(role);
    }
  },
);
