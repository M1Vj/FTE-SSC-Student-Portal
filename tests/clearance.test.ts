import { describe, expect, it } from "vitest";
import {
  clearanceStudentId,
  evaluateClearance,
  type ClearanceEvidence,
  type ClearanceOverride,
  type ClearanceScope,
  type ClearanceSignoff,
  type ClearanceTemplate,
} from "../src/domain/clearance";

const template: ClearanceTemplate = {
  id: "template-demo",
  revision: 1,
  termId: "term-demo",
  requirements: [
    {
      id: "dues",
      label: "Council dues",
      kind: "payment",
      sourceId: "payable-demo",
    },
    {
      id: "attendance",
      label: "Event attendance",
      kind: "attendance",
      sourceId: "event-demo",
    },
    {
      id: "property",
      label: "Returned property",
      kind: "manual",
      sourceId: "property-demo",
    },
  ],
  signoffRoles: ["treasurer", "secretary"],
};
const scope: ClearanceScope = {
  templateId: template.id,
  templateRevision: 1,
  termId: template.termId,
  studentId: "DEMO-001",
};
function evidence(): ClearanceEvidence[] {
  return [
    {
      ...scope,
      requirementId: "dues",
      sourceId: "payable-demo",
      revision: 1,
      kind: "payment",
      final: true,
      chargeCents: 10000,
      paidCents: 10000,
    },
    {
      ...scope,
      requirementId: "attendance",
      sourceId: "event-demo",
      revision: 1,
      kind: "attendance",
      final: true,
      missingCount: 0,
    },
    {
      ...scope,
      requirementId: "property",
      sourceId: "property-demo",
      revision: 1,
      kind: "manual",
      final: true,
      satisfied: true,
    },
  ];
}
function signoffs(token: string): ClearanceSignoff[] {
  return template.signoffRoles.map((role) => ({
    ...scope,
    role,
    actor: "officer-demo",
    evaluationToken: token,
  }));
}
function override(token: string): ClearanceOverride {
  return {
    ...scope,
    requirementId: "dues",
    revision: 1,
    actor: "officer-demo",
    reason: "Documented council exemption",
    decision: "waive",
    evidenceToken: token,
  };
}

describe("clearance evidence and human signoff", () => {
  it("does not infer clearance or a zero balance from missing records", () => {
    const result = evaluateClearance(template, scope.studentId, []);
    expect(result.requirements.every((item) => item.status === "unknown")).toBe(true);
    expect(result.requirements[0].balanceCents).toBeNull();
    expect(result.eligibleForSignoff).toBe(false);
    expect(result.cleared).toBe(false);
  });
  it("checks satisfied requirements without automatically signing", () => {
    const result = evaluateClearance(template, scope.studentId, evidence());
    expect(result.eligibleForSignoff).toBe(true);
    expect(result.cleared).toBe(false);
    expect(result.missingSignoffRoles).toEqual(template.signoffRoles);
    expect(
      evaluateClearance(template, scope.studentId, evidence(), [], signoffs(result.evaluationToken))
        .cleared,
    ).toBe(true);
  });
  it.each([0, 1, 2])(
    "keeps provisional source %i unknown, even when its values look satisfied",
    (index) => {
      const records = evidence();
      records[index].final = false;
      const result = evaluateClearance(template, scope.studentId, records);
      expect(result.requirements[index].status).toBe("unknown");
      expect(result.eligibleForSignoff).toBe(false);
      if (index === 0) expect(result.requirements[0].balanceCents).toBeNull();
    },
  );
  it("keeps financial balances in integer cents and does not transfer overpayment", () => {
    const records = evidence();
    records[0] = {
      ...records[0],
      kind: "payment",
      final: true,
      chargeCents: 10001,
      paidCents: 10000,
    };
    const result = evaluateClearance(template, scope.studentId, records);
    expect(result.requirements[0].balanceCents).toBe(1);
    expect(result.requirements[0].status).toBe("outstanding");
    records[0].paidCents = 20000;
    expect(evaluateClearance(template, scope.studentId, records).requirements[0].balanceCents).toBe(
      0,
    );
  });
  it("blocks missing attendance and unresolved manual requirements", () => {
    const records = evidence();
    records[1] = {
      ...records[1],
      kind: "attendance",
      final: true,
      missingCount: 1,
    };
    records[2] = {
      ...records[2],
      kind: "manual",
      final: true,
      satisfied: false,
    };
    expect(
      evaluateClearance(template, scope.studentId, records).requirements.map((r) => r.status),
    ).toEqual(["satisfied", "outstanding", "outstanding"]);
  });
  it("retains original evidence under a reasoned waiver", () => {
    const records = evidence();
    records[0] = {
      ...records[0],
      kind: "payment",
      final: true,
      chargeCents: 10000,
      paidCents: 0,
    };
    const original = evaluateClearance(template, scope.studentId, records);
    const waiver = override(original.requirements[0].evidenceToken);
    const result = evaluateClearance(template, scope.studentId, records, [waiver]);
    expect(result.requirements[0]).toMatchObject({
      status: "waived",
      evidenceStatus: "outstanding",
      balanceCents: 10000,
      override: { reason: waiver.reason, actor: waiver.actor },
    });
    expect(result.eligibleForSignoff).toBe(true);
    expect(result.cleared).toBe(false);
  });
  it("requires an explicit waiver to proceed with unknown evidence", () => {
    const records = evidence().slice(1);
    const token = evaluateClearance(template, scope.studentId, records).requirements[0]
      .evidenceToken;
    const result = evaluateClearance(template, scope.studentId, records, [override(token)]);
    expect(result.requirements[0]).toMatchObject({
      evidenceStatus: "unknown",
      status: "waived",
      balanceCents: null,
    });
    expect(result.eligibleForSignoff).toBe(true);
  });
  it("lets an officer hold otherwise satisfied evidence without altering it", () => {
    const before = evaluateClearance(template, scope.studentId, evidence());
    const hold = {
      ...override(before.requirements[0].evidenceToken),
      decision: "hold" as const,
    };
    const result = evaluateClearance(template, scope.studentId, evidence(), [hold]);
    expect(result.requirements[0]).toMatchObject({
      evidenceStatus: "satisfied",
      status: "outstanding",
    });
    expect(result.eligibleForSignoff).toBe(false);
  });
  it("invalidates old waivers and signatures after the evidence changes", () => {
    const records = evidence();
    const before = evaluateClearance(template, scope.studentId, records);
    const waiver = override(before.requirements[0].evidenceToken);
    const waived = evaluateClearance(template, scope.studentId, records, [waiver]);
    records[0].revision++;
    const after = evaluateClearance(
      template,
      scope.studentId,
      records,
      [waiver],
      signoffs(waived.evaluationToken),
    );
    expect(after.requirements[0].staleOverride).toBe(true);
    expect(after.requirements[0].override).toBeNull();
    expect(after.eligibleForSignoff).toBe(false);
    expect(after.staleSignoffRoles).toEqual(template.signoffRoles);
    expect(after.cleared).toBe(false);
  });
  it("invalidates a signature after a waiver reason changes", () => {
    const records = evidence();
    const before = evaluateClearance(template, scope.studentId, records);
    const waiver = override(before.requirements[0].evidenceToken);
    const waived = evaluateClearance(template, scope.studentId, records, [waiver]);
    waiver.reason = "Corrected exemption evidence";
    waiver.revision++;
    expect(
      evaluateClearance(
        template,
        scope.studentId,
        records,
        [waiver],
        signoffs(waived.evaluationToken),
      ).cleared,
    ).toBe(false);
  });
  it("requires all configured signatures and ignores no extra roles", () => {
    const before = evaluateClearance(template, scope.studentId, evidence());
    expect(
      evaluateClearance(
        template,
        scope.studentId,
        evidence(),
        [],
        signoffs(before.evaluationToken).slice(0, 1),
      ).cleared,
    ).toBe(false);
    expect(() =>
      evaluateClearance(
        template,
        scope.studentId,
        evidence(),
        [],
        [{ ...signoffs(before.evaluationToken)[0], role: "unconfigured" }],
      ),
    ).toThrow();
  });
  it("does not mutate inputs and is independent of input list order", () => {
    const records = evidence();
    const snapshot = JSON.stringify([template, records]);
    const a = evaluateClearance(template, scope.studentId, records);
    const b = evaluateClearance(
      {
        ...template,
        requirements: [...template.requirements].reverse(),
        signoffRoles: [...template.signoffRoles].reverse(),
      },
      scope.studentId,
      [...records].reverse(),
    );
    expect(a.evaluationToken).toBe(b.evaluationToken);
    expect(JSON.stringify([template, records])).toBe(snapshot);
  });
});

describe("clearance boundaries", () => {
  it("canonicalizes only case and surrounding whitespace, preserving identifier punctuation", () => {
    expect(clearanceStudentId(" demo.001/a ")).toBe("DEMO.001/A");
    expect(clearanceStudentId("demo-001")).not.toBe(clearanceStudentId("demo001"));
  });
  it.each(["", "Ana Example", "-123", "A@B", "a".repeat(65)])(
    "rejects unverifiable student ID %s",
    (id) => {
      expect(() => clearanceStudentId(id)).toThrow();
    },
  );
  it.each(["studentId", "termId", "templateId", "templateRevision"])(
    "rejects foreign %s evidence/override/signoff",
    (key) => {
      const before = evaluateClearance(template, scope.studentId, evidence());
      const change = { [key]: key === "templateRevision" ? 2 : "OTHER" };
      expect(() =>
        evaluateClearance(template, scope.studentId, [{ ...evidence()[0], ...change }]),
      ).toThrow();
      expect(() =>
        evaluateClearance(template, scope.studentId, evidence(), [
          { ...override(before.requirements[0].evidenceToken), ...change },
        ]),
      ).toThrow();
      expect(() =>
        evaluateClearance(
          template,
          scope.studentId,
          evidence(),
          [],
          [{ ...signoffs(before.evaluationToken)[0], ...change }],
        ),
      ).toThrow();
    },
  );
  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects unsafe monetary values %s",
    (value) => {
      for (const field of ["chargeCents", "paidCents"]) {
        const records = evidence();
        records[0] = { ...records[0], [field]: value };
        expect(() => evaluateClearance(template, scope.studentId, records)).toThrow();
      }
    },
  );
  it("rejects duplicate evidence, waivers and signatures rather than choosing one", () => {
    const before = evaluateClearance(template, scope.studentId, evidence());
    const waiver = override(before.requirements[0].evidenceToken);
    const signature = signoffs(before.evaluationToken)[0];
    expect(() =>
      evaluateClearance(template, scope.studentId, [evidence()[0], evidence()[0]]),
    ).toThrow();
    expect(() =>
      evaluateClearance(template, scope.studentId, evidence(), [waiver, waiver]),
    ).toThrow();
    expect(() =>
      evaluateClearance(template, scope.studentId, evidence(), [], [signature, signature]),
    ).toThrow();
  });
  it("rejects invalid evidence kinds, sources, revisions and finality", () => {
    for (const change of [
      { kind: "manual" },
      { sourceId: "wrong" },
      { revision: 0 },
      { final: "yes" },
    ]) {
      expect(() =>
        evaluateClearance(template, scope.studentId, [
          { ...evidence()[0], ...change } as ClearanceEvidence,
        ]),
      ).toThrow();
    }
  });
  it("rejects unsigned or unexplained overrides", () => {
    const before = evaluateClearance(template, scope.studentId, evidence());
    for (const change of [
      { actor: "" },
      { reason: " " },
      { decision: "approve" },
      { revision: 0 },
    ]) {
      expect(() =>
        evaluateClearance(template, scope.studentId, evidence(), [
          {
            ...override(before.requirements[0].evidenceToken),
            ...change,
          } as ClearanceOverride,
        ]),
      ).toThrow();
    }
  });
  it("rejects empty or duplicate template requirements and signing roles", () => {
    for (const change of [
      { requirements: [] },
      { signoffRoles: [] },
      { revision: 0 },
      { requirements: [template.requirements[0], template.requirements[0]] },
      { signoffRoles: ["officer", "officer"] },
    ]) {
      expect(() => evaluateClearance({ ...template, ...change }, scope.studentId, [])).toThrow();
    }
  });
});

it("preserves signatures across database property ordering and unrelated metadata", () => {
  const before = evaluateClearance(template, scope.studentId, evidence());
  const waiver = override(before.requirements[0].evidenceToken);
  const first = evaluateClearance(template, scope.studentId, evidence(), [waiver]);
  const reordered = Object.fromEntries(Object.entries(waiver).reverse()) as ClearanceOverride;
  Object.assign(reordered, { databaseUpdatedAt: "synthetic-metadata" });
  const after = evaluateClearance(
    template,
    scope.studentId,
    evidence(),
    [reordered],
    signoffs(first.evaluationToken),
  );
  expect(after.evaluationToken).toBe(first.evaluationToken);
  expect(after.cleared).toBe(true);
});

it("rejects manual verification missing its evidence description", () => {
  const before = evaluateClearance(template, scope.studentId, evidence());
  expect(() =>
    evaluateClearance(template, scope.studentId, evidence(), [
      {
        ...override(before.requirements[0].evidenceToken),
        decision: "verify_manual",
        evidenceDescription: " ",
      },
    ]),
  ).toThrow();
});
it("binds signatures to source provenance even when revision and money stay identical", () => {
  const records = evidence();
  records[0].sourceToken = "snapshot-one";
  const before = evaluateClearance(template, scope.studentId, records);
  records[0].sourceToken = "snapshot-two";
  expect(
    evaluateClearance(template, scope.studentId, records, [], signoffs(before.evaluationToken))
      .cleared,
  ).toBe(false);
});
