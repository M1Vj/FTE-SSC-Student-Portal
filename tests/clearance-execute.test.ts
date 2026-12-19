import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  executeClearanceCommand,
  type ClearanceTransaction,
} from "../src/server/clearance/execute";
import { newClearanceRecord, type ClearanceCommand } from "../src/domain/clearance-commands";
import {
  evaluateClearance,
  type ClearanceTemplate,
  type ClearanceEvidence,
} from "../src/domain/clearance";
const template: ClearanceTemplate = {
  id: "test",
  revision: 1,
  termId: "term-1",
  requirements: [{ id: "dues", label: "Dues", kind: "payment", sourceId: "payable-1" }],
  signoffRoles: ["finance", "dean"],
};
const evidence: ClearanceEvidence[] = [
  {
    templateId: "test",
    templateRevision: 1,
    termId: "term-1",
    studentId: "DEMO-1",
    requirementId: "dues",
    sourceId: "payable-1",
    revision: 1,
    kind: "payment",
    final: true,
    chargeCents: 100,
    paidCents: 100,
  },
];
function fixture() {
  const record = newClearanceRecord(template, "DEMO-1");
  const command: ClearanceCommand = {
    action: "sign",
    role: "finance",
    expectedVersion: 0,
    requestId: "request-1",
    expectedEvaluationToken: evaluateClearance(template, "DEMO-1", evidence).evaluationToken,
  };
  const tx: ClearanceTransaction = {
    readCase: vi.fn(async () => ({ record, template, evidence, sourceRevision: "source-1" })),
    readGrants: vi.fn(async () =>
      ["read", "sign"].map((action) => ({
        subject: "officer:1",
        termId: "term-1",
        action,
        role: action === "sign" ? "finance" : null,
        active: true,
      })),
    ),
    commit: vi.fn(async (input) => ({ caseId: input.caseId, version: input.record.version })),
  };
  const transactionSpy = vi.fn();
  const deps = {
    authenticatedSubject: vi.fn(async () => "officer:1" as string | null),
    assertMutationRequest: vi.fn(async () => {}),
    now: () => "2026-11-09T13:00:00Z",
    transaction: async <T>(work: (tx: ClearanceTransaction) => Promise<T>) => {
      transactionSpy();
      return work(tx);
    },
  };
  return { record, command, tx, deps, transactionSpy };
}
describe("clearance server orchestration", () => {
  it("binds authenticated actor and loaded source to commit", async () => {
    const f = fixture();
    expect(await executeClearanceCommand("case-1", f.command, f.deps)).toEqual({
      caseId: "case-1",
      version: 1,
    });
    expect(f.tx.commit).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: "officer:1",
        expectedVersion: 0,
        expectedSourceRevision: "source-1",
      }),
    );
    expect(f.record.signoffs).toEqual([]);
  });
  it("rejects unauthenticated before storage", async () => {
    const f = fixture();
    f.deps.authenticatedSubject.mockResolvedValue(null);
    await expect(executeClearanceCommand("case-1", f.command, f.deps)).rejects.toMatchObject({
      status: 401,
    });
    expect(f.transactionSpy).not.toHaveBeenCalled();
  });
  it("requires mutation origin/rate checks before transaction", async () => {
    const f = fixture();
    f.deps.assertMutationRequest.mockRejectedValue(Error("origin denied"));
    await expect(executeClearanceCommand("case-1", f.command, f.deps)).rejects.toThrow(
      "origin denied",
    );
    expect(f.transactionSpy).not.toHaveBeenCalled();
  });
  it("does not grant another office signoff", async () => {
    const f = fixture();
    f.command = { ...f.command, action: "sign", role: "dean" };
    await expect(executeClearanceCommand("case-1", f.command, f.deps)).rejects.toMatchObject({
      status: 403,
    });
    expect(f.tx.commit).not.toHaveBeenCalled();
  });
  it("unknown and inaccessible cases have same error", async () => {
    const f = fixture();
    vi.mocked(f.tx.readCase).mockResolvedValue(null);
    await expect(executeClearanceCommand("missing", f.command, f.deps)).rejects.toMatchObject({
      status: 403,
    });
    const g = fixture();
    vi.mocked(g.tx.readGrants).mockResolvedValue([]);
    await expect(executeClearanceCommand("case-1", g.command, g.deps)).rejects.toMatchObject({
      status: 403,
    });
  });
  it("rejects stale record version", async () => {
    const f = fixture();
    f.command.expectedVersion = 1;
    await expect(executeClearanceCommand("case-1", f.command, f.deps)).rejects.toMatchObject({
      status: 409,
    });
    expect(f.tx.commit).not.toHaveBeenCalled();
  });
  it("does not report success on source conflict or audit failure", async () => {
    const f = fixture();
    vi.mocked(f.tx.commit).mockRejectedValue(Error("source changed"));
    await expect(executeClearanceCommand("case-1", f.command, f.deps)).rejects.toThrow(
      "source changed",
    );
  });
  it.each([
    { caseId: "other", version: 1 },
    { caseId: "case-1", version: 0 },
  ])("rejects mismatched commit acknowledgement %j", async (receipt) => {
    const f = fixture();
    vi.mocked(f.tx.commit).mockResolvedValue(receipt);
    await expect(executeClearanceCommand("case-1", f.command, f.deps)).rejects.toThrow(
      "could not be confirmed",
    );
  });
  it("does not accept foreign student evidence", async () => {
    const f = fixture();
    vi.mocked(f.tx.readCase).mockResolvedValue({
      record: f.record,
      template,
      evidence: evidence.map((e) => ({ ...e, studentId: "DEMO-2" })),
      sourceRevision: "source-2",
    });
    await expect(executeClearanceCommand("case-1", f.command, f.deps)).rejects.toThrow(
      "another student",
    );
    expect(f.tx.commit).not.toHaveBeenCalled();
  });
});
