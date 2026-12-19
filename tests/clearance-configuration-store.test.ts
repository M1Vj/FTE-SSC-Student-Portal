import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  createConfigurationWorkflow,
  type ConfigurationState,
  type ConfigurationRepository,
} from "../src/server/clearance/configuration-store";
import { newClearanceConfiguration } from "../src/domain/clearance-configuration";
const draft = (revision = 1) => ({
  ...newClearanceConfiguration(),
  signoffRoles: ["Synthetic council office"],
  templateId: "synthetic-template",
  revision,
  termId: "synthetic-term",
  term: "Synthetic term",
  applicableGroups: ["Synthetic group"],
  requirements: [
    {
      id: "r1",
      sourceId: "source-1",
      label: "Synthetic checklist",
      kind: "manual" as const,
      manualVerification: true,
      verificationGuidance: "Synthetic evidence",
    },
  ],
});
const scope = { templateId: "synthetic-template", termId: "synthetic-term" };
function fixture() {
  // Synthetic serialized transactional persistence, not a production adapter.
  const records = new Map<string, ConfigurationState>();
  const keys: unknown[] = [];
  let tail = Promise.resolve();
  const repository: ConfigurationRepository = {
    async transaction(key, work) {
      keys.push(structuredClone(key));
      let release!: () => void;
      const wait = tail;
      tail = new Promise<void>((r) => (release = r));
      await wait;
      try {
        const k = JSON.stringify({ templateId: key.templateId, termId: key.termId });
        const s = structuredClone(
          records.get(k) ?? { versions: [], approvals: [], active: null, audit: [] },
        );
        const result = await work(s);
        records.set(k, structuredClone(s));
        return result;
      } finally {
        release();
      }
    },
  };
  let epoch = 1;
  let permitted = true;
  const review = vi.fn(async () => ({
    authorityReference: "synthetic-policy",
    reviewedStudentIds: ["SYNTHETIC-1"],
  }));
  const workflow = createConfigurationWorkflow({
    repository,
    session: async () => ({ subject: "officer:synthetic", officerEpoch: epoch }),
    grants: async () =>
      ["read", "configure"].map((action) => ({
        subject: "officer:synthetic",
        termId: scope.termId,
        action,
        active: permitted,
        role: null,
      })),
    review,
  });
  return {
    workflow,
    review,
    revoke() {
      permitted = false;
    },
    changeSession() {
      epoch++;
    },
    records,
    keys,
  };
}
async function approve(f: ReturnType<typeof fixture>) {
  const v = await f.workflow.stage(draft(), 0);
  return f.workflow.approve({ ...scope, revision: 1, draftDigest: v.digest, confirm: true });
}
describe("inactive versioned configuration workflow", () => {
  it("persists isolated immutable drafts, approval and explicit active pointer with audit", async () => {
    const f = fixture();
    const a = await approve(f);
    const result = await f.workflow.publish({
      ...scope,
      revision: 1,
      approvedDigest: a.digest,
      expectedActiveDigest: null,
      confirm: true,
    });
    expect(result.template.sourcePlan!.status).toBe("approved");
    result.template.signoffRoles[0] = "tamper";
    const state = await f.workflow.read(scope);
    expect(state.versions[0].draft.template.sourcePlan!.status).toBe("draft");
    expect(state.approvals[0].template.signoffRoles[0]).not.toBe("tamper");
    expect(state.audit.map((a) => a.action)).toEqual(["stage", "approve", "publish"]);
  });
  it("serializes competing revisions and retains one winner", async () => {
    const f = fixture();
    const results = await Promise.allSettled([
      f.workflow.stage(draft(), 0),
      f.workflow.stage(draft(), 0),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await f.workflow.read(scope)).versions).toHaveLength(1);
  });
  it("rejects unauthorized stage/read", async () => {
    const f = fixture();
    f.revoke();
    await expect(f.workflow.stage(draft(), 0)).rejects.toThrow("access");
    await expect(f.workflow.read(scope)).rejects.toThrow("access");
    expect(f.records.size).toBe(0);
  });
  it("requires exact current draft digest and explicit confirmation", async () => {
    const f = fixture();
    const v = await f.workflow.stage(draft(), 0);
    await expect(
      f.workflow.approve({ ...scope, revision: 1, draftDigest: "bad", confirm: true }),
    ).rejects.toThrow("exact current");
    await expect(
      f.workflow.approve({ ...scope, revision: 1, draftDigest: v.digest, confirm: false as true }),
    ).rejects.toThrow("confirmation");
  });
  it("rolls back approval when session or grant changes during review", async () => {
    for (const change of ["changeSession", "revoke"] as const) {
      const f = fixture();
      const v = await f.workflow.stage(draft(), 0);
      f.review.mockImplementation(async () => {
        f[change]();
        return { authorityReference: "policy", reviewedStudentIds: [] };
      });
      await expect(
        f.workflow.approve({ ...scope, revision: 1, draftDigest: v.digest, confirm: true }),
      ).rejects.toThrow();
      const state = [...f.records.values()][0];
      expect(state.approvals).toEqual([]);
      expect(state.audit).toHaveLength(1);
    }
  });
  it("rejects publication of old approval after newer draft", async () => {
    const f = fixture();
    const a = await approve(f);
    await f.workflow.stage(draft(2), 1);
    await expect(
      f.workflow.publish({
        ...scope,
        revision: 1,
        approvedDigest: a.digest,
        expectedActiveDigest: null,
        confirm: true,
      }),
    ).rejects.toThrow("current version");
  });
  it("rejects changed active pointer and missing confirmation", async () => {
    const f = fixture();
    const a = await approve(f);
    await expect(
      f.workflow.publish({
        ...scope,
        revision: 1,
        approvedDigest: a.digest,
        expectedActiveDigest: "stale",
        confirm: true,
      }),
    ).rejects.toThrow("Active template changed");
    await expect(
      f.workflow.publish({
        ...scope,
        revision: 1,
        approvedDigest: a.digest,
        expectedActiveDigest: null,
        confirm: false as true,
      }),
    ).rejects.toThrow("confirmation");
  });
  it("rechecks policy at publication and rolls back drift", async () => {
    const f = fixture();
    const a = await approve(f);
    f.review.mockResolvedValue({ authorityReference: "new-policy", reviewedStudentIds: [] });
    await expect(
      f.workflow.publish({
        ...scope,
        revision: 1,
        approvedDigest: a.digest,
        expectedActiveDigest: null,
        confirm: true,
      }),
    ).rejects.toThrow("Policy or membership changed");
    expect((await f.workflow.read(scope)).active).toBeNull();
  });
  it("does not replay approval or publication on uncertain retries", async () => {
    const f = fixture();
    const a = await approve(f);
    await expect(
      f.workflow.approve({ ...scope, revision: 1, draftDigest: a.draftDigest, confirm: true }),
    ).rejects.toThrow("already approved");
    await f.workflow.publish({
      ...scope,
      revision: 1,
      approvedDigest: a.digest,
      expectedActiveDigest: null,
      confirm: true,
    });
    await expect(
      f.workflow.publish({
        ...scope,
        revision: 1,
        approvedDigest: a.digest,
        expectedActiveDigest: a.digest,
        confirm: true,
      }),
    ).rejects.toThrow("Already published");
    expect((await f.workflow.read(scope)).audit).toHaveLength(3);
  });
  it("rejects invalid trusted policy identity list without partial approval", async () => {
    const f = fixture();
    f.review.mockResolvedValue({
      authorityReference: "policy",
      reviewedStudentIds: ["SYNTHETIC-1", "SYNTHETIC-1"],
    });
    await expect(approve(f)).rejects.toThrow("duplicate");
    expect((await f.workflow.read(scope)).approvals).toEqual([]);
  });
});

it("normalizes repository keys for every operation", async () => {
  const f = fixture();
  const a = await approve(f);
  await f.workflow.publish({
    ...scope,
    revision: 1,
    approvedDigest: a.digest,
    expectedActiveDigest: null,
    confirm: true,
  });
  await f.workflow.read(scope);
  expect(f.keys).toEqual([scope, scope, scope, scope]);
});
