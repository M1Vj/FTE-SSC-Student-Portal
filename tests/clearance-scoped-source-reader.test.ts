import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createScopedClearanceReaders } from "../src/server/clearance/scoped-source-reader";
import { newClearanceRecord } from "../src/domain/clearance-commands";
import type { ConfiguredClearanceTemplate } from "../src/server/clearance/source-plan";
const id = "11111111-1111-4111-8111-111111111111",
  student = "S-1";
function fixture(kind: "payment" | "attendance" = "payment") {
  const template: ConfiguredClearanceTemplate = {
    id: "template",
    revision: 1,
    termId: "term",
    requirements: [{ id: "req", kind, sourceId: id, label: "Requirement" }],
    signoffRoles: ["finance"],
    sourcePlan: {
      templateId: "template",
      templateRevision: 1,
      termId: "term",
      status: "approved",
      approvedBy: "officer:synthetic",
      authorityReference: "Synthetic approved policy",
      reviewedStudentIds: [student],
      bindings: [
        {
          requirementId: "req",
          kind,
          sourceId: id,
          ...(kind === "payment" ? { chargeCents: 100 } : {}),
        },
      ],
    },
  };
  const record = newClearanceRecord(template, student);
  const response = {
    caseId: id,
    caseVersion: record.version,
    templateId: template.id,
    templateRevision: 1,
    termId: "term",
    studentId: student,
    requirementId: "req",
    sourceId: id,
    kind,
    complete: true,
    source:
      kind === "payment"
        ? { payable: { id, version: 1, config: { id, version: 1 } }, submissions: [] }
        : {
            event: {
              id,
              code: "demo",
              revision: 1,
              data: { roster: [], sessions: [], status: "closed" },
            },
            records: [],
            registrations: [],
            excuses: [],
            preparedDevices: 2,
          },
  };
  const rpc = vi.fn(async () => response),
    authorize = vi.fn(async () => {}),
    context = { caseId: id, subject: "officer:synthetic", record, template };
  return {
    template,
    record,
    response,
    rpc,
    authorize,
    context,
    readers: createScopedClearanceReaders(context, rpc, authorize),
  };
}
describe("inactive scoped SQL bridge", () => {
  it("binds server context before authenticated RPC and decodes payment", async () => {
    const f = fixture();
    expect((await f.readers.payment(id, student))?.revision).toBe(1);
    expect(f.rpc).toHaveBeenCalledWith({
      p_case: id,
      p_actor: "officer:synthetic",
      p_term: "term",
      p_requirement: "req",
      p_source: id,
    });
    expect(f.authorize.mock.invocationCallOrder[0]).toBeLessThan(f.rpc.mock.invocationCallOrder[0]);
  });
  it("does not call RPC after denied authorization", async () => {
    const f = fixture();
    f.authorize.mockRejectedValue(Error("denied"));
    await expect(f.readers.payment(id, student)).rejects.toThrow();
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it("rejects another student before authorization", async () => {
    const f = fixture();
    await expect(f.readers.payment(id, "OTHER")).rejects.toThrow();
    expect(f.authorize).not.toHaveBeenCalled();
  });
  it("rejects unmapped source before authorization", async () => {
    const f = fixture();
    await expect(
      f.readers.payment("22222222-2222-4222-8222-222222222222", student),
    ).rejects.toThrow();
    expect(f.authorize).not.toHaveBeenCalled();
  });
  for (const field of [
    "caseId",
    "caseVersion",
    "templateId",
    "templateRevision",
    "termId",
    "studentId",
    "requirementId",
    "sourceId",
    "kind",
    "complete",
  ]) {
    it(`rejects mismatched ${field}`, async () => {
      const f = fixture();
      Object.assign(f.response, { [field]: "wrong" });
      await expect(f.readers.payment(id, student)).rejects.toThrow();
    });
  }
  it("clones caller context against later mutation", async () => {
    const f = fixture();
    f.context.subject = "officer:other";
    f.template.sourcePlan!.bindings = [];
    expect((await f.readers.payment(id, student))?.complete).toBe(true);
    expect(f.rpc.mock.calls[0]).toEqual([
      {
        p_case: id,
        p_actor: "officer:synthetic",
        p_term: "term",
        p_requirement: "req",
        p_source: id,
      },
    ]);
  });
  it("does not cache RPC across repeated reads", async () => {
    const f = fixture();
    await f.readers.payment(id, student);
    await f.readers.payment(id, student);
    expect(f.rpc).toHaveBeenCalledTimes(2);
  });
  it("decodes shared device count without fabricating device records", async () => {
    const f = fixture("attendance");
    expect((await f.readers.attendance(id, student))?.preparedDevices).toBe(2);
  });
  it("rejects invalid aggregate count", async () => {
    const f = fixture("attendance");
    Object.assign(f.response.source, { preparedDevices: NaN });
    await expect(f.readers.attendance(id, student)).rejects.toThrow();
  });
  it("keeps SQL-selected malformed Unicode rows fail closed", async () => {
    const f = fixture("attendance");
    Object.assign(f.response.source, {
      records: [{ id: "r", event_id: id, student: { studentId: "ß" }, session_id: "s" }],
    });
    await expect(f.readers.attendance(id, student)).rejects.toThrow();
  });
  it("rejects SQL envelope containing unexpected unrelated rows instead of silently filtering", async () => {
    const f = fixture("attendance");
    Object.assign(f.response.source, {
      records: [{ id: "r", event_id: id, student: { studentId: "OTHER" }, session_id: "s" }],
    });
    await expect(f.readers.attendance(id, student)).rejects.toThrow();
  });
  it("rejects draft plan", () => {
    const f = fixture();
    f.template.sourcePlan!.status = "draft";
    expect(() => createScopedClearanceReaders(f.context, f.rpc, f.authorize)).toThrow();
  });
});
