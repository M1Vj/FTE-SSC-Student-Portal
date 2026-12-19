import { expect, it, vi, beforeEach } from "vitest";
import type {
  RosterRecoveryJournal,
  RosterRecoveryRecord,
} from "../src/server/clearance/roster-recovery-record";
import type { ExistingClearanceSession } from "../src/server/clearance/session-rpc-binding";
type SessionReader = () => Promise<ExistingClearanceSession | null>;
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  stageSession: undefined as SessionReader | undefined,
  applySession: undefined as SessionReader | undefined,
  stage: vi.fn(),
  recoverStage: vi.fn(),
  apply: vi.fn(),
  recoverApply: vi.fn(),
}));
vi.mock("../src/server/clearance/roster-plan-store", () => ({
  createRosterPlanStore: (_a: string, session: SessionReader) => {
    mocks.stageSession = session;
    return { stage: mocks.stage, recover: mocks.recoverStage };
  },
}));
vi.mock("../src/server/clearance/roster-apply", () => ({
  createRosterApplyTransport: (_a: string, session: SessionReader) => {
    mocks.applySession = session;
    return { apply: mocks.apply, recover: mocks.recoverApply };
  },
}));
import { createRosterConfirmation } from "../src/server/clearance/roster-confirmation";
const draft = {
  mode: "draft_only",
  planId: "00000000-0000-0000-0000-000000000001",
  digest: "a".repeat(64),
  expiresAt: "2099-01-01T00:00:00Z",
};
const source = {
  termId: "term",
  rows: [{ name: "Synthetic A", studentId: "S-1" }],
  resolutions: [],
};
const proof = [{ row: 1, studentId: "S-1", evidenceReference: "Synthetic card" }];
function setup(
  journal: RosterRecoveryJournal = {
    list: async () => [],
    insert: async () => {},
    claimApplication: async () => true,
    read: async () => null,
  },
  scope = "synthetic-session",
) {
  let epoch = 1;
  const flow = createRosterConfirmation({
    actor: "officer:1",
    readSession: async () => ({ subject: "officer:1", officerEpoch: epoch }),
    pool: {} as never,
    sessionScope: scope,
    journal,
    readSnapshot: async () => ({ revision: 1, identities: [], memberships: [] }),
    preview: {
      readGrants: async () =>
        ["read", "configure"].map((action) => ({
          subject: "officer:1",
          termId: "term",
          action,
          role: null,
          active: true,
        })),
      readDirectory: async () => ({ termId: "term", revision: "1", references: [] }),
    },
  });
  return {
    flow,
    revoke: () => {
      epoch++;
    },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.stage.mockResolvedValue(draft);
  mocks.apply.mockImplementation(async (req) => ({
    ...req,
    status: "applied",
    historicalReceipt: true,
    revision: 2,
    insertedIdentities: 1,
    insertedMemberships: 1,
  }));
});
it("stages a server-issued plan and requires distinct explicit confirmation", async () => {
  const { flow } = setup();
  const v = await flow.prepare(source, proof);
  expect(v.state).toBe("review");
  expect(v.reviewedRows).toEqual([{ sourceRow: 1, studentId: "S-1", name: "Synthetic A" }]);
  expect(mocks.apply).not.toHaveBeenCalled();
  await expect(flow.confirm(v.handle, { confirmedImport: true } as never)).rejects.toThrow();
  const done = await flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true });
  expect(done.state).toBe("applied");
  await expect(
    flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
  ).rejects.toThrow();
  expect(mocks.apply).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(v)).not.toContain("Synthetic card");
});
it("rejects name-only and missing ID evidence before staging", async () => {
  const { flow } = setup();
  await expect(
    flow.prepare({ ...source, rows: [{ name: "Synthetic A" }] }, proof),
  ).rejects.toThrow();
  await expect(flow.prepare(source, [])).rejects.toThrow();
  expect(mocks.stage).not.toHaveBeenCalled();
});
it("revoked session cannot confirm", async () => {
  const { flow, revoke } = setup();
  const v = await flow.prepare(source, proof);
  revoke();
  await expect(
    flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
  ).rejects.toThrow();
  expect(mocks.apply).not.toHaveBeenCalled();
});
it("uncertain apply recovers original request and never replays", async () => {
  const { flow } = setup();
  const v = await flow.prepare(source, proof);
  mocks.apply.mockRejectedValue(new Error("uncertain"));
  const r = await flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true });
  expect(r.state).toBe("apply_unknown");
  mocks.recoverApply.mockResolvedValue({ status: "unknown", automaticRetryAllowed: false });
  expect((await flow.recover(v.handle)).state).toBe("apply_unknown");
  expect(mocks.recoverApply.mock.calls[0][0]).toEqual(mocks.apply.mock.calls[0][0]);
  expect(mocks.apply).toHaveBeenCalledTimes(1);
});
it("uncertain staging only recovers original draft", async () => {
  const { flow } = setup();
  mocks.stage.mockRejectedValue(new Error("uncertain"));
  const v = await flow.prepare(source, proof);
  expect(v.state).toBe("stage_unknown");
  mocks.recoverStage.mockResolvedValue(draft);
  expect((await flow.recover(v.handle)).state).toBe("review");
  expect(mocks.stage).toHaveBeenCalledTimes(1);
  expect(mocks.apply).not.toHaveBeenCalled();
});
it("double confirmation cannot duplicate apply", async () => {
  const { flow } = setup();
  const v = await flow.prepare(source, proof);
  const attempts = await Promise.allSettled([
    flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
    flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
  ]);
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(mocks.apply).toHaveBeenCalledTimes(1);
});
it("unknown or other session handles fail closed", async () => {
  const a = setup().flow,
    b = setup().flow;
  const v = await a.prepare(source, proof);
  await expect(b.recover(v.handle)).rejects.toThrow();
});

it("audit: revoked during failed stage must not disclose reviewed student rows", async () => {
  const { flow, revoke } = setup();
  mocks.stage.mockImplementation(async () => {
    revoke();
    throw Error("revoked");
  });
  await expect(flow.prepare(source, proof)).rejects.toThrow();
});
it("audit: revoked during failed apply must not disclose reviewed student rows", async () => {
  const { flow, revoke } = setup();
  const v = await flow.prepare(source, proof);
  mocks.apply.mockImplementation(async () => {
    revoke();
    throw Error("revoked");
  });
  await expect(
    flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
  ).rejects.toThrow();
});
it("audit: empty roster cannot stage", async () => {
  await expect(setup().flow.prepare({ ...source, rows: [] }, [])).rejects.toThrow();
  expect(mocks.stage).not.toHaveBeenCalled();
});
it("audit: forged extra confirmation keys rejected", async () => {
  const f = setup().flow;
  const v = await f.prepare(source, proof);
  await expect(
    f.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true, planId: "evil" } as never),
  ).rejects.toThrow();
  expect(mocks.apply).not.toHaveBeenCalled();
});
it("audit: expired draft rejected", async () => {
  mocks.stage.mockResolvedValue({ ...draft, expiresAt: "2000-01-01T00:00:00Z" });
  const f = setup().flow;
  const v = await f.prepare(source, proof);
  await expect(
    f.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
  ).rejects.toThrow();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it("audit: stage transport is bound to original epoch", async () => {
  const { flow, revoke } = setup();
  mocks.stage.mockImplementation(async () => {
    revoke();
    await expect(mocks.stageSession!()).rejects.toThrow();
    throw Error("revoked");
  });
  await expect(flow.prepare(source, proof)).rejects.toThrow();
});
it("audit: apply transport is bound to original epoch", async () => {
  const { flow, revoke } = setup();
  const v = await flow.prepare(source, proof);
  mocks.apply.mockImplementation(async () => {
    revoke();
    await expect(mocks.applySession!()).rejects.toThrow();
    throw Error("revoked");
  });
  await expect(
    flow.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
  ).rejects.toThrow();
});
it("audit: wrong exact ID proof rejected", async () => {
  await expect(setup().flow.prepare(source, [{ ...proof[0], studentId: "S-2" }])).rejects.toThrow();
  expect(mocks.stage).not.toHaveBeenCalled();
});
it("audit: oversized source rejected", async () => {
  await expect(
    setup().flow.prepare({ ...source, rows: Array(5001).fill(source.rows[0]) }, proof),
  ).rejects.toThrow();
  expect(mocks.stage).not.toHaveBeenCalled();
});
it("audit: returned rows cannot mutate stored review", async () => {
  const f = setup().flow;
  const v = await f.prepare(source, proof);
  v.reviewedRows[0].studentId = "EVIL";
  expect((await f.recover(v.handle)).reviewedRows[0].studentId).toBe("S-1");
});
it("audit: capacity is bounded across preparations", async () => {
  const f = setup().flow;
  const outcomes = await Promise.allSettled(
    Array.from({ length: 21 }, () => f.prepare(source, proof)),
  );
  expect(outcomes.filter((x) => x.status === "fulfilled")).toHaveLength(20);
  expect(mocks.stage).toHaveBeenCalledTimes(20);
});

function journalFixture() {
  const records = new Map<string, RosterRecoveryRecord>();
  const journal: RosterRecoveryJournal = {
    list: async (actor, scope, limit) =>
      [...records.values()]
        .filter((r) => r.actor === actor && r.sessionScope === scope)
        .slice(0, limit)
        .map((r) => structuredClone(r)),
    insert: async (r) => {
      if (records.has(r.handle)) throw Error("duplicate");
      records.set(r.handle, structuredClone(r));
    },
    claimApplication: async (r, request) => {
      const old = records.get(r.handle);
      if (!old || JSON.stringify(old) !== JSON.stringify(r) || old.application) return false;
      records.set(r.handle, { ...old, application: structuredClone(request) });
      return true;
    },
    read: async (actor, scope, handle) => {
      const r = records.get(handle);
      return r?.actor === actor && r.sessionScope === scope ? structuredClone(r) : null;
    },
  };
  return { journal, records };
}
it("restart recovery uses durable original apply IDs without mutation or PII", async () => {
  const { journal, records } = journalFixture();
  const first = setup(journal).flow;
  const v = await first.prepare(source, proof);
  mocks.apply.mockRejectedValue(Error("lost commit reply"));
  await first.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true });
  const restarted = setup(journal).flow;
  mocks.recoverApply.mockResolvedValue({ status: "unknown", automaticRetryAllowed: false });
  const r = await restarted.recoverDurable(v.handle);
  expect(r.status).toBe("unknown");
  expect(r.confirmationAllowed).toBe(false);
  expect(mocks.recoverApply.mock.calls[0][0]).toEqual(mocks.apply.mock.calls[0][0]);
  expect(JSON.stringify([...records.values()])).not.toContain("Synthetic A");
  expect(JSON.stringify(r)).not.toContain("S-1");
  expect(mocks.apply).toHaveBeenCalledTimes(1);
  await expect(
    restarted.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true }),
  ).rejects.toThrow();
});
it("restart recovers staged draft but cannot convert it into automatic import", async () => {
  const { journal } = journalFixture();
  const v = await setup(journal).flow.prepare(source, proof);
  mocks.recoverStage.mockResolvedValue({
    ...draft,
    status: "stored",
    payloadText: "private evidence",
  });
  const r = await setup(journal).flow.recoverDurable(v.handle);
  expect(r.status).toBe("draft_stored");
  expect(JSON.stringify(r)).not.toContain("private evidence");
  expect(mocks.apply).not.toHaveBeenCalled();
});
it("journal write failure prevents staging", async () => {
  const { journal } = journalFixture();
  journal.insert = async () => {
    throw Error("unavailable");
  };
  await expect(setup(journal).flow.prepare(source, proof)).rejects.toThrow();
  expect(mocks.stage).not.toHaveBeenCalled();
});
it("uncertain durable claim prevents application and is recoverable only", async () => {
  const { journal } = journalFixture();
  journal.claimApplication = async () => {
    throw Error("uncertain");
  };
  const f = setup(journal).flow;
  const v = await f.prepare(source, proof);
  expect((await f.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true })).state).toBe(
    "apply_unknown",
  );
  expect(mocks.apply).not.toHaveBeenCalled();
});
it("restart lookup rejects other session scope and rotated epoch", async () => {
  const { journal } = journalFixture();
  const v = await setup(journal).flow.prepare(source, proof);
  await expect(setup(journal, "another-session").flow.recoverDurable(v.handle)).rejects.toThrow();
  const second = setup(journal);
  second.revoke();
  await expect(second.flow.recoverDurable(v.handle)).rejects.toThrow();
});

it("restart discovers opaque handles from scoped durable lookup", async () => {
  const { journal } = journalFixture();
  const v = await setup(journal).flow.prepare(source, proof);
  expect(await setup(journal).flow.recoveryHandles()).toEqual([v.handle]);
  expect(await setup(journal, "other-session").flow.recoveryHandles()).toEqual([]);
});
it("durable writes precede their corresponding mutation", async () => {
  const { journal, records } = journalFixture();
  mocks.stage.mockImplementation(async () => {
    expect(records.size).toBe(1);
    expect([...records.values()][0].application).toBeNull();
    return draft;
  });
  mocks.apply.mockImplementation(async (request) => {
    expect([...records.values()][0].application).toEqual(request);
    return { ...request, status: "applied", historicalReceipt: true };
  });
  const f = setup(journal).flow;
  const v = await f.prepare(source, proof);
  expect((await f.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true })).state).toBe(
    "applied",
  );
});
it("malformed cross-session journal listing fails closed", async () => {
  const { journal, records } = journalFixture();
  await setup(journal).flow.prepare(source, proof);
  journal.list = async () =>
    [...records.values()].map((r) => ({ ...r, sessionScope: "foreign-session" }));
  await expect(setup(journal).flow.recoveryHandles()).rejects.toThrow();
});
it("revocation during durable recovery suppresses its receipt", async () => {
  const { journal } = journalFixture();
  const first = setup(journal).flow;
  const v = await first.prepare(source, proof);
  await first.confirm(v.handle, { confirmedImport: true, reviewedExactIds: true });
  const { flow, revoke } = setup(journal);
  mocks.recoverApply.mockImplementation(async () => {
    revoke();
    return { status: "applied", historicalReceipt: true };
  });
  await expect(flow.recoverDurable(v.handle)).rejects.toThrow();
});
