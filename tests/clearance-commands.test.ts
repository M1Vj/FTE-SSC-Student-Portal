import { describe, expect, it } from "vitest";
import {
  applyClearanceCommand,
  newClearanceRecord,
  ClearanceCommandError,
  type ClearancePrincipal,
  type ClearanceCommand,
  type ClearanceRecord,
} from "../src/domain/clearance-commands";
import {
  evaluateClearance,
  type ClearanceTemplate,
  type ClearanceEvidence,
} from "../src/domain/clearance";
const template: ClearanceTemplate = {
  id: "demo",
  revision: 1,
  termId: "term-demo",
  requirements: [{ id: "dues", label: "Demo dues", kind: "payment", sourceId: "payable-demo" }],
  signoffRoles: ["finance", "dean"],
};
const now = "2026-11-09T13:00:00Z";
const principal: ClearancePrincipal = {
  actor: "officer-demo",
  canView: true,
  canOverride: true,
  canRevoke: true,
  signoffRoles: ["finance", "dean"],
};
function evidence(): ClearanceEvidence[] {
  return [
    {
      templateId: template.id,
      templateRevision: 1,
      termId: template.termId,
      studentId: "DEMO-1",
      requirementId: "dues",
      sourceId: "payable-demo",
      revision: 1,
      kind: "payment",
      final: true,
      chargeCents: 100,
      paidCents: 100,
    },
  ];
}
type CommandAction<T = ClearanceCommand> = T extends unknown
  ? Omit<T, "requestId" | "expectedVersion" | "expectedEvaluationToken">
  : never;
function command(
  record: ClearanceRecord,
  action: CommandAction,
  rows = evidence(),
): ClearanceCommand {
  return {
    requestId: `request-${record.version + 1}`,
    expectedVersion: record.version,
    expectedEvaluationToken: evaluateClearance(
      template,
      record.scope.studentId,
      rows,
      record.overrides,
      record.signoffs,
    ).evaluationToken,
    ...action,
  } as ClearanceCommand;
}
function sign(record: ClearanceRecord, role = "finance") {
  return applyClearanceCommand(
    record,
    template,
    evidence(),
    principal,
    command(record, { action: "sign", role }),
    now,
  );
}
function fails(fn: () => unknown, status: number) {
  try {
    fn();
    throw new Error("Unexpected success");
  } catch (error) {
    expect(error).toBeInstanceOf(ClearanceCommandError);
    expect((error as ClearanceCommandError).status).toBe(status);
  }
}
describe("clearance officer command transaction", () => {
  it("signs each configured role explicitly and records an audit date", () => {
    const record = newClearanceRecord(template, "demo-1");
    const first = sign(record);
    expect(first.record.version).toBe(1);
    expect(first.evaluation.cleared).toBe(false);
    expect(first.record.audit[0]).toMatchObject({
      actor: principal.actor,
      at: now,
      action: "sign",
      targetId: "finance",
      version: 1,
    });
    const second = sign(first.record, "dean");
    expect(second.record.version).toBe(2);
    expect(second.evaluation.cleared).toBe(true);
    expect(second.record.audit).toHaveLength(2);
    expect(record.signoffs).toEqual([]);
    expect(record.audit).toEqual([]);
  });
  it("requires viewing access for every mutation", () => {
    const record = newClearanceRecord(template, "DEMO-1");
    fails(
      () =>
        applyClearanceCommand(
          record,
          template,
          evidence(),
          { ...principal, canView: false },
          command(record, { action: "sign", role: "finance" }),
          now,
        ),
      403,
    );
  });
  it("never treats an override permission as signing permission", () => {
    const record = newClearanceRecord(template, "DEMO-1");
    fails(
      () =>
        applyClearanceCommand(
          record,
          template,
          evidence(),
          { ...principal, signoffRoles: [] },
          command(record, { action: "sign", role: "finance" }),
          now,
        ),
      403,
    );
  });
  it("rejects stale record versions before applying concurrent signoffs", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const first = sign(initial);
    fails(
      () =>
        applyClearanceCommand(
          first.record,
          template,
          evidence(),
          principal,
          command(initial, { action: "sign", role: "dean" }),
          now,
        ),
      409,
    );
  });
  it("rejects changed source evidence even when the case version did not change", () => {
    const record = newClearanceRecord(template, "DEMO-1");
    const rows = evidence();
    rows[0].revision++;
    fails(
      () =>
        applyClearanceCommand(
          record,
          template,
          rows,
          principal,
          command(record, { action: "sign", role: "finance" }),
          now,
        ),
      409,
    );
  });
  it("blocks signing an unpaid or unknown requirement", () => {
    for (const rows of [
      [],
      [{ ...evidence()[0], kind: "payment" as const, final: true, chargeCents: 100, paidCents: 0 }],
    ]) {
      const record = newClearanceRecord(template, "DEMO-1");
      fails(
        () =>
          applyClearanceCommand(
            record,
            template,
            rows,
            principal,
            command(record, { action: "sign", role: "finance" }, rows),
            now,
          ),
        409,
      );
    }
  });
  it("waives without rewriting evidence or signing", () => {
    const record = newClearanceRecord(template, "DEMO-1");
    const rows: ClearanceEvidence[] = [];
    const cmd = command(
      record,
      { action: "waive", requirementId: "dues", reason: " Approved exemption " },
      rows,
    );
    const result = applyClearanceCommand(record, template, rows, principal, cmd, now);
    expect(result.evaluation.requirements[0]).toMatchObject({
      evidenceStatus: "unknown",
      status: "waived",
    });
    expect(result.record.overrides[0].reason).toBe("Approved exemption");
    expect(result.record.signoffs).toEqual([]);
    expect(result.evaluation.cleared).toBe(false);
    expect(record.overrides).toEqual([]);
  });
  it("invalidates active signatures after a hold while preserving them in audit", () => {
    const signed = sign(newClearanceRecord(template, "DEMO-1"));
    const held = applyClearanceCommand(
      signed.record,
      template,
      evidence(),
      principal,
      command(signed.record, { action: "hold", requirementId: "dues", reason: "Needs review" }),
      now,
    );
    expect(held.evaluation.eligibleForSignoff).toBe(false);
    expect(held.evaluation.missingSignoffRoles).toEqual(["finance", "dean"]);
    expect(held.record.signoffs).toHaveLength(0);
    expect(held.record.audit[1].invalidatedSignoffs).toEqual(signed.record.signoffs);
    expect(held.record.audit).toHaveLength(2);
  });
  it("removes an override with a reason and preserves its audit history", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const held = applyClearanceCommand(
      initial,
      template,
      evidence(),
      principal,
      command(initial, { action: "hold", requirementId: "dues", reason: "Review" }),
      now,
    );
    const removed = applyClearanceCommand(
      held.record,
      template,
      evidence(),
      principal,
      command(held.record, {
        action: "remove_override",
        requirementId: "dues",
        reason: "Review completed",
      }),
      now,
    );
    expect(removed.record.overrides).toEqual([]);
    expect(removed.record.audit.map((a) => a.action)).toEqual(["hold", "remove_override"]);
    const next = applyClearanceCommand(
      removed.record,
      template,
      evidence(),
      principal,
      command(removed.record, { action: "hold", requirementId: "dues", reason: "New issue" }),
      now,
    );
    expect(next.record.overrides[0].revision).toBe(3);
  });
  it("revokes explicitly without deleting the earlier signing audit", () => {
    const signed = sign(newClearanceRecord(template, "DEMO-1"));
    const cmd = command(signed.record, {
      action: "revoke",
      role: "finance",
      reason: "Corrected decision",
    });
    fails(
      () =>
        applyClearanceCommand(
          signed.record,
          template,
          evidence(),
          { ...principal, canRevoke: false },
          cmd,
          now,
        ),
      403,
    );
    const revoked = applyClearanceCommand(signed.record, template, evidence(), principal, cmd, now);
    expect(revoked.record.signoffs).toEqual([]);
    expect(revoked.record.audit.map((a) => a.action)).toEqual(["sign", "revoke"]);
  });
  it("rejects a repeat request ID rather than recording two decisions", () => {
    const signed = sign(newClearanceRecord(template, "DEMO-1"));
    const cmd = {
      ...command(signed.record, { action: "sign", role: "dean" }),
      requestId: "request-1",
    };
    fails(
      () => applyClearanceCommand(signed.record, template, evidence(), principal, cmd, now),
      409,
    );
    expect(signed.record.audit).toHaveLength(1);
  });
  it("rejects signing the same current role twice", () => {
    const signed = sign(newClearanceRecord(template, "DEMO-1"));
    fails(() => sign(signed.record), 409);
  });
  it("can re-sign a stale role after authorized evidence review", () => {
    const signed = sign(newClearanceRecord(template, "DEMO-1"));
    const rows = evidence();
    rows[0].revision++;
    const result = applyClearanceCommand(
      signed.record,
      template,
      rows,
      principal,
      command(signed.record, { action: "sign", role: "finance" }, rows),
      now,
    );
    expect(result.record.signoffs).toHaveLength(1);
    expect(result.evaluation.staleSignoffRoles).toEqual([]);
    expect(result.record.audit).toHaveLength(2);
  });
  it.each(["waive", "hold", "remove_override"] as const)(
    "requires separate permission and reason for %s",
    (action) => {
      const record = newClearanceRecord(template, "DEMO-1");
      const cmd = command(record, { action, requirementId: "dues", reason: "Reviewed" });
      fails(
        () =>
          applyClearanceCommand(
            record,
            template,
            evidence(),
            { ...principal, canOverride: false },
            cmd,
            now,
          ),
        403,
      );
      fails(
        () =>
          applyClearanceCommand(
            record,
            template,
            evidence(),
            principal,
            { ...cmd, reason: " " } as ClearanceCommand,
            now,
          ),
        400,
      );
    },
  );
  it.each(["bad", "2026-02-30T00:00:00Z", "2026-11-09T13:00:00", "2026-11-09"])(
    "rejects invalid audit time %s",
    (time) => {
      const record = newClearanceRecord(template, "DEMO-1");
      fails(
        () =>
          applyClearanceCommand(
            record,
            template,
            evidence(),
            principal,
            command(record, { action: "sign", role: "finance" }),
            time,
          ),
        400,
      );
    },
  );
  it("blocks a stale template version", () => {
    const record = newClearanceRecord(template, "DEMO-1");
    fails(
      () =>
        applyClearanceCommand(
          record,
          { ...template, revision: 2 },
          evidence(),
          principal,
          command(record, { action: "sign", role: "finance" }),
          now,
        ),
      409,
    );
  });
  it("rejects unconfigured roles and requirements", () => {
    const record = newClearanceRecord(template, "DEMO-1");
    fails(
      () =>
        applyClearanceCommand(
          record,
          template,
          evidence(),
          principal,
          command(record, { action: "sign", role: "unknown" }),
          now,
        ),
      400,
    );
    fails(
      () =>
        applyClearanceCommand(
          record,
          template,
          evidence(),
          principal,
          command(record, { action: "hold", requirementId: "unknown", reason: "Test" }),
          now,
        ),
      400,
    );
  });
});

it("cannot resurrect old signatures by adding and removing a temporary hold", () => {
  const first = sign(newClearanceRecord(template, "DEMO-1"));
  const signed = sign(first.record, "dean");
  expect(signed.evaluation.cleared).toBe(true);
  const held = applyClearanceCommand(
    signed.record,
    template,
    evidence(),
    principal,
    command(signed.record, { action: "hold", requirementId: "dues", reason: "Review" }),
    now,
  );
  const removed = applyClearanceCommand(
    held.record,
    template,
    evidence(),
    principal,
    command(held.record, { action: "remove_override", requirementId: "dues", reason: "Resolved" }),
    now,
  );
  expect(removed.evaluation.eligibleForSignoff).toBe(true);
  expect(removed.evaluation.cleared).toBe(false);
  expect(removed.record.signoffs).toEqual([]);
  expect(removed.record.audit[2].invalidatedSignoffs).toEqual(signed.record.signoffs);
});

it("retains exact decision evidence and prior overrides in immutable audit snapshots", () => {
  const initial = newClearanceRecord(template, "DEMO-1");
  const held = applyClearanceCommand(
    initial,
    template,
    evidence(),
    principal,
    command(initial, { action: "hold", requirementId: "dues", reason: "First review" }),
    now,
  );
  const changed = applyClearanceCommand(
    held.record,
    template,
    evidence(),
    principal,
    command(held.record, { action: "waive", requirementId: "dues", reason: "Approved exception" }),
    now,
  );
  expect(changed.record.audit[1].evaluationToken).toBe(held.evaluation.evaluationToken);
  expect(changed.record.audit[1].resultEvaluationToken).toBe(changed.evaluation.evaluationToken);
  expect(changed.record.audit[1].previousOverride).toEqual(held.record.overrides[0]);
  expect(changed.record.audit[1].nextOverride).toEqual(changed.record.overrides[0]);
  changed.record.overrides[0].reason = "Local caller mutation";
  expect(changed.record.audit[1].nextOverride?.reason).toBe("Approved exception");
  changed.record.audit[0].nextOverride!.reason = "Changed copied history";
  expect(held.record.audit[0].nextOverride?.reason).toBe("First review");
});

describe("off-system manual verification", () => {
  const verifier: ClearancePrincipal = { ...principal, canOverride: false, canVerifyManual: true };
  const manualAction = {
    action: "verify_manual" as const,
    requirementId: "dues",
    reason: "Payment was made before online records began",
    evidenceDescription: "Paper receipt reviewed with student on clearance day",
  };
  it("records verified completion separately from a waiver without editing underlying data", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const rows: ClearanceEvidence[] = [];
    const result = applyClearanceCommand(
      initial,
      template,
      rows,
      verifier,
      command(initial, manualAction, rows),
      now,
    );
    expect(result.evaluation.requirements[0]).toMatchObject({
      status: "manually_verified",
      evidenceStatus: "unknown",
      balanceCents: null,
      override: {
        actor: verifier.actor,
        reason: manualAction.reason,
        decision: "verify_manual",
        evidenceDescription: manualAction.evidenceDescription,
      },
    });
    expect(result.evaluation.eligibleForSignoff).toBe(true);
    expect(result.evaluation.cleared).toBe(false);
    expect(result.record.audit[0]).toMatchObject({
      actor: verifier.actor,
      at: now,
      action: "verify_manual",
      nextOverride: { evidenceDescription: manualAction.evidenceDescription },
    });
    expect(rows).toEqual([]);
    expect(initial.overrides).toEqual([]);
  });
  it("preserves an online outstanding balance while recording separate offline verification", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const rows: ClearanceEvidence[] = [
      { ...evidence()[0], kind: "payment", final: true, chargeCents: 100, paidCents: 0 },
    ];
    const result = applyClearanceCommand(
      initial,
      template,
      rows,
      verifier,
      command(initial, manualAction, rows),
      now,
    );
    expect(result.evaluation.requirements[0]).toMatchObject({
      status: "manually_verified",
      evidenceStatus: "outstanding",
      balanceCents: 100,
    });
    expect(rows[0]).toMatchObject({ paidCents: 0 });
  });
  it("requires its distinct permission even when override/signoff permissions exist", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    fails(
      () =>
        applyClearanceCommand(
          initial,
          template,
          evidence(),
          principal,
          command(initial, manualAction),
          now,
        ),
      403,
    );
  });
  it.each(["reason", "evidenceDescription"] as const)("requires a nonempty %s", (field) => {
    const initial = newClearanceRecord(template, "DEMO-1");
    fails(
      () =>
        applyClearanceCommand(
          initial,
          template,
          evidence(),
          verifier,
          command(initial, { ...manualAction, [field]: " " }),
          now,
        ),
      400,
    );
  });
  it("does not let manual-verification permission bypass an existing hold", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const held = applyClearanceCommand(
      initial,
      template,
      evidence(),
      principal,
      command(initial, {
        action: "hold",
        requirementId: "dues",
        reason: "Review unresolved issue",
      }),
      now,
    );
    fails(
      () =>
        applyClearanceCommand(
          held.record,
          template,
          evidence(),
          verifier,
          command(held.record, manualAction),
          now,
        ),
      409,
    );
  });
  it("requires explicit authorized removal of manual verification", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const verified = applyClearanceCommand(
      initial,
      template,
      evidence(),
      verifier,
      command(initial, manualAction),
      now,
    );
    fails(
      () =>
        applyClearanceCommand(
          verified.record,
          template,
          evidence(),
          principal,
          command(verified.record, {
            action: "remove_override",
            requirementId: "dues",
            reason: "Correction",
          }),
          now,
        ),
      409,
    );
    const removal = command(verified.record, {
      action: "remove_manual_verification",
      requirementId: "dues",
      reason: "Evidence corrected",
    });
    fails(
      () => applyClearanceCommand(verified.record, template, evidence(), principal, removal, now),
      403,
    );
    const removed = applyClearanceCommand(
      verified.record,
      template,
      evidence(),
      verifier,
      removal,
      now,
    );
    expect(removed.record.overrides).toEqual([]);
    expect(removed.record.audit[1].previousOverride).toMatchObject({
      decision: "verify_manual",
      evidenceDescription: manualAction.evidenceDescription,
    });
  });
  it("invalidates prior signatures when recording or removing manual verification", () => {
    const first = sign(newClearanceRecord(template, "DEMO-1"));
    const signed = sign(first.record, "dean");
    const verified = applyClearanceCommand(
      signed.record,
      template,
      evidence(),
      verifier,
      command(signed.record, manualAction),
      now,
    );
    expect(verified.record.signoffs).toEqual([]);
    expect(verified.evaluation.cleared).toBe(false);
    const removed = applyClearanceCommand(
      verified.record,
      template,
      evidence(),
      verifier,
      command(verified.record, {
        action: "remove_manual_verification",
        requirementId: "dues",
        reason: "Corrected",
      }),
      now,
    );
    expect(removed.evaluation.cleared).toBe(false);
    expect(verified.record.audit.at(-1)?.invalidatedSignoffs).toEqual(signed.record.signoffs);
  });
  it("invalidates a manual verification when underlying source fingerprint changes without totals changing", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const rows = evidence();
    rows[0].sourceToken = "source-snapshot-one";
    const verified = applyClearanceCommand(
      initial,
      template,
      rows,
      verifier,
      command(initial, manualAction, rows),
      now,
    );
    rows[0].sourceToken = "source-snapshot-two";
    const changed = evaluateClearance(template, "DEMO-1", rows, verified.record.overrides, []);
    expect(changed.requirements[0].staleOverride).toBe(true);
    expect(changed.requirements[0].status).toBe("satisfied");
    expect(changed.eligibleForSignoff).toBe(false);
    fails(
      () =>
        applyClearanceCommand(
          verified.record,
          template,
          rows,
          verifier,
          {
            ...command(verified.record, manualAction, rows),
            expectedEvaluationToken: verified.evaluation.evaluationToken,
          },
          now,
        ),
      409,
    );
  });
  it("records revised evidence descriptions as new decisions and invalidates prior approval", () => {
    const initial = newClearanceRecord(template, "DEMO-1");
    const verified = applyClearanceCommand(
      initial,
      template,
      evidence(),
      verifier,
      command(initial, manualAction),
      now,
    );
    const signed = sign(verified.record);
    const updated = applyClearanceCommand(
      signed.record,
      template,
      evidence(),
      verifier,
      command(signed.record, {
        ...manualAction,
        evidenceDescription: "Corrected receipt reference",
      }),
      now,
    );
    expect(updated.record.signoffs).toEqual([]);
    expect(updated.record.audit.at(-1)?.previousOverride?.evidenceDescription).toBe(
      manualAction.evidenceDescription,
    );
    expect(updated.record.audit.at(-1)?.nextOverride?.evidenceDescription).toBe(
      "Corrected receipt reference",
    );
  });
});
