import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { newClearanceRecord } from "../src/domain/clearance-commands";
import {
  evaluateClearance,
  type ClearanceEvidence,
  type ClearanceOverride,
} from "../src/domain/clearance";
import { projectClearancePrint } from "../src/server/clearance/print-projection";
import { clearancePrintHref, validateClearancePrintData } from "../src/domain/clearance-print";
import { ClearancePrint } from "../src/components/admin/clearance/clearance-print";
const template = {
  id: "template",
  termId: "term",
  revision: 1,
  requirements: [
    { id: "one", label: "First dues", kind: "payment" as const, sourceId: "source1" },
    { id: "two", label: "Second dues", kind: "payment" as const, sourceId: "source2" },
  ],
  signoffRoles: ["Finance", "Dean"],
};
const record = newClearanceRecord(template, "S-1"),
  at = "2026-11-10T08:00:00.000Z";
const student = { studentId: "S-1", name: "Synthetic Student", program: "", year: "" };
function projection(
  rows: ClearanceEvidence[],
  overrides: ClearanceOverride[] = [],
  signed = false,
  identity = student,
  signoffToken?: string,
) {
  const before = evaluateClearance(template, "S-1", rows, overrides);
  const signoffs = signed
    ? template.signoffRoles.map((role) => ({
        ...record.scope,
        role,
        actor: "PRIVATE-ACTOR",
        evaluationToken: signoffToken ?? before.evaluationToken,
      }))
    : [];
  const evaluation = evaluateClearance(template, "S-1", rows, overrides, signoffs);
  return projectClearancePrint(
    "case",
    "Configured semester",
    {
      record: {
        ...record,
        overrides,
        signoffs,
        audit: signoffs.map((signature, index) => ({
          requestId: `legacy-signature-${index}`,
          version: index + 1,
          actor: signature.actor,
          action: "sign",
          targetId: signature.role,
          at,
          reason: "",
          invalidatedSignoffs: [],
          previousOverride: null,
          nextOverride: null,
          evaluationToken: signature.evaluationToken,
          resultEvaluationToken: signature.evaluationToken,
        })),
      },
      template,
      evidence: rows,
      evaluation,
      sourceRevision: "a".repeat(64),
      access: {
        actor: "officer:synthetic",
        canView: true,
        canConfigure: false,
        canOverride: false,
        canRevoke: false,
        canVerifyManual: false,
        signoffRoles: [],
      },
    },
    identity,
    at,
  );
}
const evidence = (paid1 = 0, paid2 = 0): ClearanceEvidence[] =>
  template.requirements.map((r, i) => ({
    ...record.scope,
    requirementId: r.id,
    sourceId: r.sourceId,
    revision: 1,
    kind: "payment",
    final: true,
    chargeCents: 10000,
    paidCents: i ? paid2 : paid1,
  }));
it("sums per-obligation balances without carrying overpayment across dues", () => {
  const data = projection(evidence(20000, 0));
  expect(data.finances).toEqual({
    collectiblesCents: 20000,
    balanceCents: 10000,
    finesCents: null,
  });
  expect(data.student.programAndYear).toBe("Not recorded");
  expect(data.review?.status).toBe("needs_review");
  expect(data.signoffRoles).toEqual(template.signoffRoles);
});
it.each(
  [[], evidence().slice(0, 1), evidence().map((r, i) => ({ ...r, final: i === 0 }))].map(
    (rows) => ({ rows }),
  ),
)("does not present partial or unconfirmed totals", ({ rows }) => {
  expect(projection(rows).finances).toEqual({
    collectiblesCents: null,
    balanceCents: null,
    finesCents: null,
  });
});
it("preserves debt when explicit manual verification permits signoff", () => {
  const rows = evidence(),
    evaluation = evaluateClearance(template, "S-1", rows);
  const overrides = template.requirements.map((r, i) => ({
    ...record.scope,
    requirementId: r.id,
    revision: 1,
    actor: "PRIVATE-ACTOR",
    reason: "PRIVATE-REASON",
    decision: "verify_manual" as const,
    evidenceDescription: "PRIVATE-EVIDENCE",
    evidenceToken: evaluation.requirements[i].evidenceToken,
  }));
  const data = projection(rows, overrides, true);
  expect(data.finances.balanceCents).toBe(20000);
  expect(data.review?.status).toBe("cleared");
  expect(JSON.stringify(data)).not.toContain("PRIVATE");
  const html = renderToStaticMarkup(createElement(ClearancePrint, { data }));
  expect(html).toContain("All sign-offs complete");
  expect(html).toContain("Cleared by Clearance officer on");
  expect(data.review?.signoffs).toMatchObject(
    template.signoffRoles.map((role) => ({ role, name: "Clearance officer", at })),
  );
  expect(html).toContain("DRAFT");
  expect(html).not.toContain("PRIVATE");
});
it("uses evaluation completeness rather than the selected officer's queue status", () => {
  expect(projection(evidence(10000, 10000)).review?.status).toBe("awaiting_signoffs");
  expect(projection(evidence(10000, 10000), [], true).review?.status).toBe("cleared");
});
it("rejects cross-student and malformed status projections", () => {
  expect(() => projection(evidence(), [], false, { ...student, studentId: "FOREIGN" })).toThrow();
  const data = projection(evidence());
  expect(() =>
    validateClearancePrintData({ ...data, review: { ...data.review!, status: "cleared" } }),
  ).toThrow();
  expect(() =>
    validateClearancePrintData({ ...data, review: { ...data.review!, signoffs: [] } }),
  ).toThrow();
  expect(() =>
    validateClearancePrintData({ ...data, review: { ...data.review!, checkedAt: "invalid" } }),
  ).toThrow();
});
it("creates only bounded same-site case/cursor links", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  expect(clearancePrintHref(id, null)).toBe(`/admin/clearance/print/${id}`);
  expect(clearancePrintHref(id, id)).toBe(`/admin/clearance/print/${id}?afterCaseId=${id}`);
  for (const bad of ["../foreign", "https://other.test", id + "?scope=other", ""])
    expect(() => clearancePrintHref(bad, null)).toThrow();
});

it("marks previously recorded signatures stale after their evaluation changes", () => {
  const data = projection(evidence(10000, 10000), [], true, student, "old-evaluation");
  expect(data.review?.status).toBe("awaiting_signoffs");
  expect(data.review?.signoffs.every((s) => s.status === "stale")).toBe(true);
  expect(renderToStaticMarkup(createElement(ClearancePrint, { data }))).toContain(
    "Needs fresh review",
  );
});
