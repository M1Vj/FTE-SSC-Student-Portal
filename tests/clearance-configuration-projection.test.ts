import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  newClearanceConfiguration,
  projectConfigurationDraft,
  projectConfigurationEnvelope,
} from "../src/domain/clearance-configuration";
import { validateConfigurationDraft } from "../src/server/clearance/configuration-draft";
const draft = () => ({
  ...newClearanceConfiguration(),
  templateId: "synthetic-template",
  revision: 1,
  termId: "synthetic-term",
  term: "Synthetic term",
  applicableGroups: ["Synthetic group"],
  signoffRoles: ["Synthetic council office"],
  requirements: [
    {
      id: "r1",
      sourceId: "payable-1",
      label: "Synthetic payable",
      kind: "payment" as const,
      chargeCents: "12500",
      manualVerification: false,
      verificationGuidance: "",
    },
  ],
});
describe("draft source projection", () => {
  it("validates actual template/source plan contracts without approval or enrollment", () => {
    const result = validateConfigurationDraft(draft());
    expect(result.publishable).toBe(false);
    expect(result.template.sourcePlan).toMatchObject({
      status: "draft",
      approvedBy: "",
      authorityReference: "",
      reviewedStudentIds: [],
      bindings: [
        { requirementId: "r1", sourceId: "payable-1", kind: "payment", chargeCents: 12500 },
      ],
    });
    expect(result.planning.applicableGroupLabels).toEqual(["Synthetic group"]);
  });
  it.each([undefined, "", " ", "-1", "1.1", "1e3", "01", "9007199254740992"])(
    "rejects absent/invalid cents %s",
    (amount) => {
      const d = draft();
      d.requirements[0].chargeCents = amount as string;
      expect(() => projectConfigurationDraft(d)).toThrow("integer cents");
    },
  );
  it("preserves explicit zero", () => {
    const d = draft();
    d.requirements[0].chargeCents = "0";
    expect(projectConfigurationDraft(d).sourcePlan!.bindings[0].chargeCents).toBe(0);
  });
  it("rejects duplicate source mappings and requirements", () => {
    const d = draft();
    d.requirements.push({ ...d.requirements[0], id: "r2", label: "Second" });
    expect(() => projectConfigurationDraft(d)).toThrow("multiple requirements");
    d.requirements[1].sourceId = "other";
    d.requirements[1].id = "r1";
    expect(() => projectConfigurationDraft(d)).toThrow("Duplicate requirement ID");
  });
  it("requires exact IDs and positive integer revision", () => {
    for (const revision of [0, -1, 1.5, Infinity])
      expect(() => projectConfigurationDraft({ ...draft(), revision })).toThrow();
    expect(() => projectConfigurationDraft({ ...draft(), termId: " t " })).toThrow("exact term ID");
  });
  it("rejects roles beyond domain contract limit", () => {
    expect(() =>
      projectConfigurationDraft({
        ...draft(),
        signoffRoles: Array.from({ length: 21 }, (_, i) => `Role ${i}`),
      }),
    ).toThrow("1–20");
  });
  it("maps attendance without money and manual without invented binding", () => {
    const d = {
      ...draft(),
      requirements: [
        {
          id: "event-rule",
          sourceId: "event-1",
          label: "Synthetic event",
          kind: "attendance" as const,
          manualVerification: false,
          verificationGuidance: "",
        },
        {
          id: "manual-rule",
          sourceId: "checklist-1",
          label: "Synthetic checklist",
          kind: "manual" as const,
          manualVerification: true,
          verificationGuidance: "Inspect synthetic receipt",
        },
      ],
    };
    const result = validateConfigurationDraft(d);
    expect(result.template.sourcePlan!.bindings).toEqual([
      { requirementId: "event-rule", sourceId: "event-1", kind: "attendance" },
    ]);
    expect(result.planning.manualVerificationProposals[1].enabled).toBe(true);
  });
});

it("retains all client-visible proposals in an isolated envelope", () => {
  const d = draft();
  d.requirements[0].manualVerification = true;
  d.requirements[0].verificationGuidance = "Synthetic receipt";
  const e = projectConfigurationEnvelope(d);
  d.term = "changed";
  d.applicableGroups[0] = "changed";
  d.requirements[0].verificationGuidance = "changed";
  expect(e.planning).toEqual({
    termLabel: "Synthetic term",
    applicableGroupLabels: ["Synthetic group"],
    manualVerificationProposals: [
      { requirementId: "r1", enabled: true, guidance: "Synthetic receipt" },
    ],
  });
  expect(e.publishable).toBe(false);
  expect(e.template.sourcePlan!.status).toBe("draft");
});
