import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  validateClearanceSourcePlan,
  type ConfiguredClearanceTemplate,
} from "../src/server/clearance/source-plan";
import {
  loadMappedClearanceEvidence,
  type ClearanceSourceReaders,
} from "../src/server/clearance/evidence-loader";
import { newClearanceRecord } from "../src/domain/clearance-commands";
import { evaluateClearance } from "../src/domain/clearance";
import type { AttendanceEvent } from "../src/domain/event-attendance";
const token = "a".repeat(64),
  now = Date.parse("2026-11-09T00:00:00Z");
function template(): ConfiguredClearanceTemplate {
  return {
    id: "demo",
    revision: 1,
    termId: "term",
    requirements: [
      { id: "dues", kind: "payment", sourceId: "payable", label: "Dues" },
      { id: "assembly", kind: "attendance", sourceId: "event", label: "Assembly" },
    ],
    signoffRoles: ["finance"],
    sourcePlan: {
      templateId: "demo",
      templateRevision: 1,
      termId: "term",
      status: "approved",
      authorityReference: "Approved sample policy",
      approvedBy: "officer:sample",
      reviewedStudentIds: ["D-1"],
      bindings: [
        { requirementId: "dues", kind: "payment", sourceId: "payable", chargeCents: 100 },
        { requirementId: "assembly", kind: "attendance", sourceId: "event" },
      ],
    },
  };
}
const event: AttendanceEvent = {
  id: "event",
  code: "EVT",
  revision: 1,
  title: "Sample",
  date: "2026-11-01",
  venue: "Sample",
  description: "Sample",
  status: "closed",
  fields: ["name"],
  roster: [{ studentId: "D-1", name: "Sample" }],
  sessions: [
    {
      id: "session",
      title: "Session",
      opensAt: "2026-11-01T00:00:00Z",
      closesAt: "2026-11-01T01:00:00Z",
    },
  ],
};
function readers(): ClearanceSourceReaders {
  return {
    payment: vi.fn(async () => ({
      sourceId: "payable",
      revision: 1,
      complete: true,
      submissions: [
        {
          id: "receipt",
          payableId: "payable",
          identity: { studentId: "D-1" },
          paymentStatus: "verified" as const,
          paidCents: 100,
          totalCents: 100,
        },
      ],
    })),
    attendance: vi.fn(async () => ({
      event: structuredClone(event),
      complete: true,
      preparedDevices: 0,
      records: [
        {
          id: "rec",
          eventId: "event",
          sessionId: "session",
          student: { studentId: "d-1" },
          checkedAt: "2026-11-01T00:30:00Z",
          source: "manual" as const,
        },
      ],
      excuses: [],
    })),
  };
}
async function load(t = template(), r = readers()) {
  const record = newClearanceRecord(t, "D-1");
  return loadMappedClearanceEvidence(record, t, token, r, now);
}
describe("clearance source plan", () => {
  it("accepts explicit reviewed mappings", () =>
    expect(validateClearanceSourcePlan(template())).toMatchObject({ status: "approved" }));
  for (const field of ["templateId", "termId", "templateRevision"] as const)
    it(`rejects mismatched ${field}`, () => {
      const t = template();
      Object.assign(t.sourcePlan!, { [field]: field === "templateRevision" ? 2 : "other" });
      expect(() => validateClearanceSourcePlan(t)).toThrow();
    });
  it("rejects duplicate requirement bindings", () => {
    const t = template();
    t.sourcePlan!.bindings.push(t.sourcePlan!.bindings[0]);
    expect(() => validateClearanceSourcePlan(t)).toThrow();
  });
  it("rejects inferred or fractional charge", () => {
    const t = template();
    t.sourcePlan!.bindings[0].chargeCents = 1.5;
    expect(() => validateClearanceSourcePlan(t)).toThrow();
  });
  it("rejects missing approval authority", () => {
    const t = template();
    t.sourcePlan!.authorityReference = "";
    expect(() => validateClearanceSourcePlan(t)).toThrow();
  });
  it("rejects name-only or confusable identity", () => {
    const t = template();
    t.sourcePlan!.reviewedStudentIds = ["ß-1"];
    expect(() => validateClearanceSourcePlan(t)).toThrow();
  });
});
describe("trusted evidence mapping", () => {
  it("derives verified payment and attendance with exact shared token", async () => {
    const t = template(),
      out = await load(t);
    expect(out.notices).toEqual([]);
    expect(out.evidence.every((e) => e.sourceToken === token)).toBe(true);
    expect(evaluateClearance(t, "D-1", out.evidence).eligibleForSignoff).toBe(true);
  });
  it("missing plan does not fetch sources or infer absence", async () => {
    const t = template();
    delete t.sourcePlan;
    const r = readers();
    const out = await load(t, r);
    expect(out.evidence).toEqual([]);
    expect(out.notices.map((n) => n.code)).toEqual(["unconfigured", "unconfigured"]);
    expect(r.payment).not.toHaveBeenCalled();
  });
  it("draft plan does not establish dues", async () => {
    const t = template();
    t.sourcePlan!.status = "draft";
    expect((await load(t)).evidence).toEqual([]);
  });
  it("unreviewed identity never autojoins by name", async () => {
    const t = template();
    t.sourcePlan!.reviewedStudentIds = [];
    expect((await load(t)).notices.every((n) => n.code === "identity_review")).toBe(true);
  });
  it("failure preserves independent source and does not expose private errors", async () => {
    const r = readers();
    r.payment = async () => {
      throw new Error("private receipt");
    };
    const out = await load(template(), r);
    expect(out.evidence).toHaveLength(1);
    expect(JSON.stringify(out.notices)).not.toContain("private receipt");
  });
  it("unrelated payable snapshot stays unknown", async () => {
    const r = readers(),
      base = await r.payment("payable", "D-1");
    r.payment = async () => ({ ...base!, sourceId: "wrong" });
    expect((await load(template(), r)).notices[0].code).toBe("source_unavailable");
  });
  it("pending payment is unknown, not unpaid", async () => {
    const r = readers(),
      base = await r.payment("payable", "D-1");
    base!.submissions[0].paymentStatus = "pending";
    r.payment = async () => base;
    const t = template(),
      out = await load(t, r);
    expect(evaluateClearance(t, "D-1", out.evidence).requirements[0].status).toBe("unknown");
  });
  it("prepared devices prevent final attendance", async () => {
    const r = readers(),
      base = await r.attendance("event", "D-1");
    base!.preparedDevices = 1;
    r.attendance = async () => base;
    const t = template(),
      out = await load(t, r);
    expect(evaluateClearance(t, "D-1", out.evidence).requirements[1].status).toBe("unknown");
  });
  it("unrelated attendance record cannot verify student", async () => {
    const r = readers(),
      base = await r.attendance("event", "D-1");
    base!.records[0].eventId = "other";
    r.attendance = async () => base;
    expect((await load(template(), r)).notices[0].code).toBe("source_unavailable");
  });
  it("open event is not final even with past sessions", async () => {
    const r = readers(),
      base = await r.attendance("event", "D-1");
    base!.event.status = "open";
    r.attendance = async () => base;
    const t = template(),
      out = await load(t, r);
    expect(evaluateClearance(t, "D-1", out.evidence).requirements[1].status).toBe("unknown");
  });
  it("invalid session dates cannot silently finish event", async () => {
    const r = readers(),
      base = await r.attendance("event", "D-1");
    base!.event.sessions[0].closesAt = "bad";
    r.attendance = async () => base;
    expect((await load(template(), r)).notices[0].code).toBe("source_unavailable");
  });
  it("unrecognized excuse status does not become absence", async () => {
    const r = readers(),
      base = await r.attendance("event", "D-1");
    base!.excuses = [
      {
        id: "x",
        eventId: "event",
        student: { studentId: "D-1" },
        sessionIds: ["session"],
        status: "oops",
      } as never,
    ];
    r.attendance = async () => base;
    expect((await load(template(), r)).notices[0].code).toBe("source_unavailable");
  });
});

it("rejects double-counting the same source under two requirements", () => {
  const t = template();
  t.requirements.push({ ...t.requirements[0], id: "dues-copy" });
  t.sourcePlan!.bindings.push({ ...t.sourcePlan!.bindings[0], requirementId: "dues-copy" });
  expect(() => validateClearanceSourcePlan(t)).toThrow();
});
it("manual requirements do not require an electronic source", async () => {
  const t = template();
  t.requirements = [{ id: "paper", label: "Paper evidence", kind: "manual", sourceId: "manual" }];
  delete t.sourcePlan;
  const out = await load(t);
  expect(out.evidence).toEqual([]);
  expect(out.notices[0].code).toBe("manual");
});
it("approved absence remains distinct from unavailable evidence", async () => {
  const t = template(),
    r = readers(),
    rows = await r.attendance("event", "D-1");
  rows!.records = [];
  r.attendance = async () => rows;
  const out = await load(t, r);
  expect(evaluateClearance(t, "D-1", out.evidence).requirements[1].status).toBe("outstanding");
});
it("provisional appeals cannot become final nonattendance", async () => {
  const t = template(),
    r = readers(),
    rows = await r.attendance("event", "D-1");
  rows!.records = [];
  rows!.excuses = [
    {
      id: "appeal",
      eventId: "event",
      reference: "synthetic",
      student: { studentId: "D-1" },
      sessionIds: ["session"],
      reason: "Sample",
      status: "Appealed",
      createdAt: "2026-11-02T00:00:00Z",
      revision: 1,
    },
  ];
  r.attendance = async () => rows;
  const out = await load(t, r);
  expect(evaluateClearance(t, "D-1", out.evidence).requirements[1].status).toBe("unknown");
});

it("another student's pending appeal does not block this student's clearance", async () => {
  const t = template(),
    r = readers(),
    rows = await r.attendance("event", "D-1");
  rows!.event.roster.push({ studentId: "D-2", name: "Other sample" });
  rows!.excuses = [
    {
      id: "other-appeal",
      eventId: "event",
      reference: "synthetic",
      student: { studentId: "D-2" },
      sessionIds: ["session"],
      reason: "Sample",
      status: "Appealed",
      createdAt: "2026-11-02T00:00:00Z",
      revision: 1,
    },
  ];
  r.attendance = async () => rows;
  const out = await load(t, r);
  expect(evaluateClearance(t, "D-1", out.evidence).requirements[1].status).toBe("satisfied");
});

it("ignores unrelated malformed attendance while target malformed rows stay unknown", async () => {
  const t = template(),
    r = readers(),
    rows = await r.attendance("event", "D-1");
  const malformed = {
    id: "other",
    eventId: "wrong",
    sessionIds: null,
    status: "bad",
    student: { studentId: "D-2" },
  } as never;
  rows!.excuses.push(malformed);
  r.attendance = async () => rows;
  expect(evaluateClearance(t, "D-1", (await load(t, r)).evidence).requirements[1].status).toBe(
    "satisfied",
  );
  (malformed as { student: { studentId: string } }).student.studentId = "D-1";
  expect((await load(t, r)).notices[0].code).toBe("source_unavailable");
});
it("unknown attendance identity remains unresolved, not discarded", async () => {
  const t = template(),
    r = readers(),
    rows = await r.attendance("event", "D-1");
  rows!.records.push({ ...rows!.records[0], id: "unknown", student: { studentId: "" } });
  r.attendance = async () => rows;
  expect((await load(t, r)).notices[0].code).toBe("source_unavailable");
});
it("ignores unrelated malformed payment but retains unknown identity", async () => {
  const t = template(),
    r = readers(),
    rows = await r.payment("payable", "D-1");
  rows!.submissions.push({
    ...rows!.submissions[0],
    id: "other",
    identity: { studentId: "D-2" },
    paymentStatus: "bad" as never,
  });
  r.payment = async () => rows;
  expect(evaluateClearance(t, "D-1", (await load(t, r)).evidence).requirements[0].status).toBe(
    "satisfied",
  );
  rows!.submissions[1].identity.studentId = "";
  expect(evaluateClearance(t, "D-1", (await load(t, r)).evidence).requirements[0].status).toBe(
    "unknown",
  );
});
