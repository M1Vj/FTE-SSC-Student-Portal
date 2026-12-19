import { describe, it, expect, vi } from "vitest";
import { readdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
vi.mock("server-only", () => ({}));
import {
  createConfigurationWorkflow,
  type ConfigurationState,
} from "../src/server/clearance/configuration-store";
import { createConfigurationSqlRepository } from "../src/server/clearance/configuration-sql-repository";
import { createRosterConfirmation } from "../src/server/clearance/roster-confirmation";
import { createRosterJournalStore } from "../src/server/clearance/roster-journal-store";
import {
  openApprovedOfficerApplication,
  type ApprovedOfficerInputs,
} from "../src/server/clearance/approved-officer-application";
import type { RosterPlanPool } from "../src/server/clearance/roster-plan-store";
import type { RosterRecoveryRecord } from "../src/server/clearance/roster-recovery-record";
import type { RosterApplyReceipt } from "../src/server/clearance/roster-apply";
import type { ImportPlan, Snapshot } from "../src/server/clearance/roster-import-plan";
import { fixture, manual, sign } from "./fixtures/officer-application-fixture";
import { filterClearanceQueue, acceptSignoffReceipt } from "../src/domain/clearance-workspace";
import { reconcileClearanceDeskOperation } from "../src/domain/clearance-desk-recovery";
const actor = "officer:synthetic",
  sessionScope = "synthetic-session",
  session = async () => ({ subject: actor, officerEpoch: 1 });
const grants = async () =>
  ["read", "configure", "verify_manual", "sign"].map((action) => ({
    subject: actor,
    termId: "term",
    action,
    role: action === "sign" ? "FTE SSC" : null,
    active: true,
  }));
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Synthetic semester",
  templateLabel: "Synthetic clearance",
  role: "FTE SSC",
};
type Stage = { planId: string; digest: string; expiresAt: string; plan: ImportPlan };
/** Synthetic RPC emulator exercises actual transport adapters. It is NOT PostgreSQL,
 * permission enforcement, concurrent transactions or durable crash storage. */
function database() {
  const db = {
    config: {
      generation: 0,
      state: { versions: [], approvals: [], active: null, audit: [] } as ConfigurationState,
    },
    journal: {} as Record<string, RosterRecoveryRecord>,
    stages: {} as Record<string, Stage>,
    receipts: {} as Record<string, RosterApplyReceipt>,
    roster: { revision: 0, identities: [], memberships: [] } as Snapshot,
  };
  let loseApply = false,
    applyCalls = 0;
  const pool: RosterPlanPool = {
    connect: async () => {
      const local = structuredClone(db);
      let applied = false;
      return {
        release: () => {},
        query: async (sql, values = []) => {
          if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
          let result: unknown = null;
          if (sql === "COMMIT") {
            Object.assign(db, structuredClone(local));
            if (applied && loseApply) {
              loseApply = false;
              throw Error("Synthetic lost COMMIT");
            }
          } else if (sql.includes("clearance_configuration_lock")) result = local.config;
          else if (sql.includes("clearance_configuration_save")) {
            if (values[3] !== local.config.generation) throw Error("CAS");
            local.config.state = JSON.parse(String(values[4]));
            result = ++local.config.generation;
          } else if (sql.includes("clearance_roster_journal")) {
            const op = values[3],
              body = JSON.parse(String(values[4]));
            if (op === "insert") {
              if (local.journal[body.handle]) throw Error("duplicate");
              local.journal[body.handle] = body;
              result = true;
            }
            if (op === "claim") {
              const old = local.journal[body.handle];
              result =
                !!old &&
                old.application === null &&
                JSON.stringify(old) === JSON.stringify(body.record);
              if (result) old.application = body.request;
            }
            if (op === "read") result = local.journal[body.handle] ?? null;
            if (op === "list")
              result = Object.values(local.journal)
                .filter(
                  (r) =>
                    r.actor === actor &&
                    r.sessionScope === sessionScope &&
                    (!body.after || r.handle > body.after) &&
                    !local.receipts[r.applicationId],
                )
                .sort((a, b) => a.handle.localeCompare(b.handle))
                .slice(0, body.limit);
          } else if (sql.includes("clearance_stage_roster_plan")) {
            const payload = JSON.parse(String(values[3])) as { plan: ImportPlan };
            const digest = createHash("sha256").update(String(values[3])).digest("hex");
            if (digest !== values[4]) throw Error("digest");
            const stage = {
              planId: randomUUID(),
              digest,
              expiresAt: "2099-01-01T00:00:00Z",
              plan: payload.plan,
            };
            local.stages[String(values[2])] = stage;
            result = {
              mode: "draft_only",
              planId: stage.planId,
              digest,
              expiresAt: stage.expiresAt,
            };
          } else if (sql.includes("clearance_recover_roster_plan")) {
            const stage = local.stages[String(values[2])];
            result = stage
              ? {
                  mode: "draft_only",
                  planId: stage.planId,
                  digest: stage.digest,
                  expiresAt: stage.expiresAt,
                  status: "stored",
                  automaticRetryAllowed: false,
                }
              : { status: "not_found", automaticRetryAllowed: false };
          } else if (sql.includes("clearance_apply_roster_plan")) {
            applyCalls++;
            const stage = Object.values(local.stages).find(
              (s) => s.planId === values[3] && s.digest === values[4],
            );
            if (
              !stage ||
              stage.plan.expectedRevision !== local.roster.revision ||
              local.receipts[String(values[2])]
            )
              throw Error("stale/replay");
            local.roster.identities.push(...stage.plan.identities);
            local.roster.memberships.push(...stage.plan.memberships);
            local.roster.revision++;
            result = {
              status: "applied",
              requestId: values[2],
              planId: values[3],
              digest: values[4],
              revision: local.roster.revision,
              insertedIdentities: stage.plan.identities.length,
              insertedMemberships: stage.plan.memberships.length,
              historicalReceipt: true,
            };
            local.receipts[String(values[2])] = result as RosterApplyReceipt;
            applied = true;
          } else if (sql.includes("clearance_recover_roster_import"))
            result = local.receipts[String(values[2])] ?? {
              status: "unknown",
              automaticRetryAllowed: false,
            };
          return { rows: [{ result: structuredClone(result) }] };
        },
      };
    },
  };
  return { db, pool, loseNextApply: () => (loseApply = true), applyCalls: () => applyCalls };
}
async function configured() {
  const f = database();
  const workflow = createConfigurationWorkflow({
    repository: createConfigurationSqlRepository(actor, session, f.pool),
    session,
    grants,
    review: async () => ({
      authorityReference: "Synthetic reviewed policy",
      reviewedStudentIds: ["DEMO-1", "DEMO-2"],
    }),
  });
  const staged = await workflow.stage(
    {
      templateId: "template",
      revision: 1,
      termId: "term",
      term: "Synthetic semester",
      applicableGroups: ["Synthetic group"],
      requirements: [
        {
          id: "dues",
          sourceId: "manual-dues",
          kind: "manual",
          label: "Paper dues verification",
          manualVerification: true,
          verificationGuidance: "Inspect synthetic paper receipt",
        },
      ],
      signoffRoles: ["FTE SSC", "dean"],
    },
    0,
  );
  const approval = await workflow.approve({
    ...scope,
    revision: 1,
    draftDigest: staged.digest,
    confirm: true,
  });
  const published = await workflow.publish({
    ...scope,
    revision: 1,
    approvedDigest: approval.digest,
    expectedActiveDigest: null,
    confirm: true,
  });
  const roster = () =>
    createRosterConfirmation({
      actor,
      readSession: session,
      pool: f.pool,
      sessionScope,
      journal: createRosterJournalStore(actor, sessionScope, session, f.pool),
      readSnapshot: async () => structuredClone(f.db.roster),
      preview: {
        readGrants: grants,
        readDirectory: async () => ({
          termId: "term",
          revision: String(f.db.roster.revision),
          references: structuredClone(f.db.roster.identities),
        }),
      },
    });
  const inputs = (): ApprovedOfficerInputs => ({
    configuration: { active: published.active, approval },
    roster: structuredClone(f.db.roster),
  });
  return { ...f, workflow, approval, published, roster, inputs };
}
async function importRoster(f: Awaited<ReturnType<typeof configured>>, lose = false) {
  const flow = f.roster();
  const view = await flow.prepare(
    {
      termId: "term",
      rows: [
        { studentId: "DEMO-1", name: "Synthetic one" },
        { studentId: "DEMO-2", name: "Synthetic two" },
      ],
      resolutions: [],
    },
    [1, 2].map((row) => ({
      row,
      studentId: `DEMO-${row}`,
      evidenceReference: `Synthetic card ${row}`,
    })),
  );
  if (lose) f.loseNextApply();
  const result = await flow.confirm(view.handle, { confirmedImport: true, reviewedExactIds: true });
  return { view, result };
}
describe("combined inactive configuration, roster and officer application", () => {
  it("retains unique migration versions across combined workflows", () => {
    const versions = readdirSync("supabase/migrations")
      .filter((f) => f.endsWith(".sql"))
      .map((f) => f.split("_")[0]);
    expect(new Set(versions).size).toBe(versions.length);
  });
  it("configures/reviews/publishes a snapshot, confirms roster, verifies paper evidence and signs/advances", async () => {
    const f = await configured();
    expect(f.db.config.state.audit.map((a) => a.action)).toEqual(["stage", "approve", "publish"]);
    const { result } = await importRoster(f);
    expect(result.state).toBe("applied");
    const officer = fixture(undefined, f.published.template);
    const app = await openApprovedOfficerApplication(scope, {
      ...officer.deps,
      readApprovedInputs: async () => f.inputs(),
    });
    const selected = filterClearanceQueue(app.initialCases, "DEMO-1", "all")[0];
    const request = manual(selected);
    expect(await app.onAdmit(request)).toBe(true);
    const verified = (await app.onVerifyManual(request)).item;
    expect(verified.evaluation.requirements[0].evidenceStatus).toBe("unknown");
    expect(await app.onInspectFence(selected.id)).toEqual({ status: "clear", observedVersion: 1 });
    const signing = { ...sign(verified), role: "FTE SSC" };
    await app.onAdmit(signing);
    const signed = acceptSignoffReceipt(verified, signing, await app.onSign(signing));
    expect(signed.evaluation.cleared).toBe(true);
    expect(app.initialCases[1].studentId).toBe("DEMO-2");
    expect(officer.records.get("two")!.version).toBe(0);
  });
  it("recreates roster and officer controllers after lost responses without replay or restored confirmation", async () => {
    const f = await configured();
    const { view, result } = await importRoster(f, true);
    expect(result.state).toBe("apply_unknown");
    const restarted = f.roster();
    expect(await restarted.recoverDurable(view.handle)).toMatchObject({
      status: "applied",
      confirmationAllowed: false,
      automaticRetryAllowed: false,
    });
    await expect(
      restarted.confirm(view.handle, { confirmedImport: true, reviewedExactIds: true }),
    ).rejects.toThrow();
    expect(f.applyCalls()).toBe(1);
    const o = fixture(undefined, f.published.template);
    const deps = { ...o.deps, readApprovedInputs: async () => f.inputs() };
    const app = await openApprovedOfficerApplication(scope, deps);
    const before = app.initialCases[0],
      request = manual(before);
    await app.onAdmit(request);
    o.loseResponse();
    await expect(app.onVerifyManual(request)).rejects.toThrow();
    const next = await openApprovedOfficerApplication(scope, deps);
    const recovered = await next.onRecover(request);
    expect(
      reconcileClearanceDeskOperation({ before, request }, recovered, await next.onRefresh("one"))
        .revision,
    ).toBe(1);
    expect(o.commits()).toBe(1);
  });
  it("rejects a roster membership removal after admission and never grants permissions from proposals", async () => {
    const f = await configured();
    await importRoster(f);
    const o = fixture(["read"], f.published.template);
    const app = await openApprovedOfficerApplication(scope, {
      ...o.deps,
      readApprovedInputs: async () => f.inputs(),
    });
    expect(app.initialCases[0].canVerifyManual).toBe(false);
    await expect(app.onAdmit(manual(app.initialCases[0]))).rejects.toThrow();
    const writer = fixture(undefined, f.published.template);
    const desk = await openApprovedOfficerApplication(scope, {
      ...writer.deps,
      readApprovedInputs: async () => f.inputs(),
    });
    const req = manual(desk.initialCases[0]);
    await desk.onAdmit(req);
    f.db.roster.memberships = [];
    await expect(desk.onVerifyManual(req)).rejects.toThrow();
    expect(writer.commits()).toBe(0);
  });
  it("does not substitute approved configuration for an unmatched operational template", async () => {
    const f = await configured();
    await importRoster(f);
    const o = fixture();
    const app = await openApprovedOfficerApplication(scope, {
      ...o.deps,
      readApprovedInputs: async () => f.inputs(),
    });
    expect(app.initialCases).toEqual([]);
    expect(app.unavailableCaseCount).toBe(2);
  });
});

it("atomic-approved transaction does not request a second pool slot", async () => {
  const f = await configured();
  await importRoster(f);
  const o = fixture(undefined, f.published.template);
  let held = false,
    reads = 0;
  const app = await openApprovedOfficerApplication(
    scope,
    {
      ...o.deps,
      readApprovedInputs: async () => {
        reads++;
        if (held) throw Error("nested pool checkout");
        return f.inputs();
      },
      transaction: async (work) => {
        held = true;
        try {
          return await o.deps.transaction(work);
        } finally {
          held = false;
        }
      },
    },
    { transactionFencesApprovedInputs: true },
  );
  const request = manual(app.initialCases[0]);
  await app.onAdmit(request);
  await app.onVerifyManual(request);
  expect(o.commits()).toBe(1);
  expect(reads).toBeGreaterThan(0);
});
