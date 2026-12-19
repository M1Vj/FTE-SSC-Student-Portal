import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  openOfficerApplication,
  type OfficerApplicationDependencies,
} from "../src/server/clearance/officer-application";
import { newClearanceRecord, type ClearanceRecord } from "../src/domain/clearance-commands";
import { loadMappedClearanceEvidence } from "../src/server/clearance/evidence-loader";
import type { ClearanceGrant } from "../src/server/clearance/access";
import type { ExistingClearanceSession } from "../src/server/clearance/session-rpc-binding";
import type { ConfiguredClearanceTemplate } from "../src/server/clearance/source-plan";
import {
  filterClearanceQueue,
  acceptSignoffReceipt,
  acceptManualVerificationReceipt,
  type ClearanceCase,
  type ManualVerificationRequest,
  type SignoffRequest,
} from "../src/domain/clearance-workspace";
import { reconcileClearanceDeskOperation } from "../src/domain/clearance-desk-recovery";
import { readFileSync } from "node:fs";

const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Synthetic semester",
  templateLabel: "Synthetic clearance",
  role: "finance",
};
const template: ConfiguredClearanceTemplate = {
  id: "template",
  revision: 1,
  termId: "term",
  signoffRoles: ["finance", "dean"],
  requirements: [{ id: "dues", label: "Off-system dues", kind: "manual", sourceId: "manual-dues" }],
};
const actor = "officer:synthetic";
const now = "2026-11-09T00:00:00Z";
const token = "a".repeat(64);
function fixture(actions: ClearanceGrant["action"][] = ["read", "verify_manual", "sign"]) {
  let session: ExistingClearanceSession | null = { subject: actor, officerEpoch: 1 };
  let grants: ClearanceGrant[] = actions.map((action) => ({
    subject: actor,
    termId: "term",
    action,
    role: action === "sign" ? "finance" : null,
    active: true,
  }));
  const records = new Map<string, ClearanceRecord>(
    ["one", "two"].map((id, i) => [id, newClearanceRecord(template, `DEMO-${i + 1}`)]),
  );
  const fences = new Map<string, { requestId: string; digest: string; version: number }>();
  let lost = false,
    committed = 0;
  const deps: OfficerApplicationDependencies = {
    readSession: async () => session,
    listCaseIds: async () => ["one", "two"],
    readStudent: async (id) => ({
      studentId: records.get(id)!.scope.studentId,
      name: `Synthetic ${id}`,
      program: "Demo",
      year: "1",
    }),
    now: () => now,
    assertMutationRequest: vi.fn(async () => {}),
    snapshot: {
      tokens: async (id) => ({
        evidenceToken: token,
        transactionToken: String(records.get(id)!.version).padStart(64, "0"),
      }),
      case: async (id) =>
        records.has(id) ? structuredClone({ record: records.get(id)!, template }) : null,
      grants: async () => structuredClone(grants),
    },
    sources: { payment: vi.fn(async () => null), attendance: vi.fn(async () => null) },
    fence: vi.fn(async (request) => {
      const record = records.get(request.p_case)!;
      if (request.operation === "inspect")
        return {
          caseId: request.p_case,
          observedVersion: record.version,
          automaticRetryAllowed: false,
          ...(fences.has(request.p_case)
            ? {
                status: "pending",
                requestId: fences.get(request.p_case)!.requestId,
                recoveryStatus: "not_found",
              }
            : { status: "clear" }),
        };
      if (fences.has(request.p_case) || record.version !== request.p_expected_version) return null;
      fences.set(request.p_case, {
        requestId: request.p_request,
        digest: request.p_digest,
        version: request.p_expected_version,
      });
      return {
        caseId: request.p_case,
        requestId: request.p_request,
        status: "admitted",
        automaticRetryAllowed: false,
      };
    }),
    recovery: vi.fn(async (request) => {
      const record = records.get(request.p_case)!;
      const entry = record.audit.find(
        (entry) =>
          entry.requestId === request.p_request && entry.commandDigest === request.p_digest,
      );
      return {
        caseId: request.p_case,
        actor: request.p_actor,
        requestId: request.p_request,
        commandDigest: request.p_digest,
        observedVersion: record.version,
        status: entry ? "committed" : "not_found",
        ...(entry ? { version: entry.version } : {}),
      };
    }),
    transaction: async (work) =>
      work({
        readCase: async (id) => {
          const record = structuredClone(records.get(id)!);
          return {
            record,
            template,
            evidence: (
              await loadMappedClearanceEvidence(
                record,
                template,
                token,
                deps.sources,
                Date.parse(now),
              )
            ).evidence,
            sourceRevision: String(record.version).padStart(64, "0"),
          };
        },
        readGrants: async () => structuredClone(grants),
        commit: async (value) => {
          const fence = fences.get(value.caseId);
          const entry = value.record.audit.at(-1)!;
          if (
            !fence ||
            fence.digest !== entry.commandDigest ||
            fence.requestId !== entry.requestId ||
            records.get(value.caseId)!.version !== value.expectedVersion
          )
            throw Error("Atomic fence mismatch");
          records.set(value.caseId, structuredClone(value.record));
          fences.delete(value.caseId);
          committed++;
          if (lost) throw Error("Synthetic lost commit response");
          return { caseId: value.caseId, version: value.record.version };
        },
      }),
  };
  return {
    deps,
    records,
    fences,
    setSession: (value: ExistingClearanceSession | null) => (session = value),
    setGrants: (value: ClearanceGrant[]) => (grants = value),
    loseResponse: () => (lost = true),
    commits: () => committed,
  };
}
function manual(item: ClearanceCase): ManualVerificationRequest {
  return {
    caseId: item.id,
    action: "verify_manual",
    requirementId: "dues",
    reason: "Checked paper record",
    evidenceDescription: "Synthetic paper receipt inspected",
    expectedVersion: item.revision,
    expectedEvaluationToken: item.evaluation.evaluationToken,
    requestId: `manual-${item.id}-${item.revision}`,
  };
}
function sign(item: ClearanceCase): SignoffRequest {
  return {
    caseId: item.id,
    role: "finance",
    expectedRevision: item.revision,
    evaluationToken: item.evaluation.evaluationToken,
    requestId: `sign-${item.id}-${item.revision}`,
  };
}

describe("inactive officer application composition", () => {
  it("searches/selects exact student, verifies off-system, saves office signoff, then accepts next student", async () => {
    const f = fixture();
    const app = await openOfficerApplication(scope, f.deps);
    const chosen = filterClearanceQueue(app.initialCases, "DEMO-1", "all")[0];
    expect(chosen.id).toBe("one");
    expect(await app.onInspectFence(chosen.id)).toEqual({ status: "clear", observedVersion: 0 });
    const verify = manual(chosen);
    expect(await app.onAdmit(verify)).toBe(true);
    const verified = acceptManualVerificationReceipt(
      chosen,
      verify,
      await app.onVerifyManual(verify),
    );
    expect(verified.evaluation.requirements[0].status).toBe("manually_verified");
    expect(verified.evaluation.requirements[0].evidenceStatus).toBe("unknown");
    expect(verified.evaluation.cleared).toBe(false);
    expect(await app.onInspectFence(chosen.id)).toEqual({ status: "clear", observedVersion: 1 });
    const request = sign(verified);
    expect(await app.onAdmit(request)).toBe(true);
    const signed = acceptSignoffReceipt(verified, request, await app.onSign(request));
    expect(signed.evaluation.missingSignoffRoles).toEqual(["dean"]);
    const next = app.initialCases[app.initialCases.findIndex((i) => i.id === signed.id) + 1];
    expect(next.id).toBe("two");
    expect(f.records.get("two")!.version).toBe(0);
    expect(f.commits()).toBe(2);
  });
  it("read-only officers can inspect but cannot admit manual or signing changes", async () => {
    const f = fixture(["read"]);
    const app = await openOfficerApplication(scope, f.deps);
    expect(app.initialCases[0]).toMatchObject({ authorizedRole: null, canVerifyManual: false });
    await expect(app.onAdmit(manual(app.initialCases[0]))).rejects.toMatchObject({ status: 403 });
    expect(f.fences.size).toBe(0);
    expect(f.commits()).toBe(0);
  });
  it("manual-only grant never implies office signoff", async () => {
    const f = fixture(["read", "verify_manual"]);
    const app = await openOfficerApplication({ ...scope, role: null }, f.deps);
    const request = manual(app.initialCases[0]);
    await app.onAdmit(request);
    const result = await app.onVerifyManual(request);
    expect(result.item.authorizedRole).toBeNull();
    await expect(app.onAdmit(sign(result.item))).rejects.toMatchObject({ status: 403 });
  });
  it("requires exact office grant and cannot replace it by request role", async () => {
    const f = fixture();
    const app = await openOfficerApplication(scope, f.deps);
    await expect(app.onAdmit({ ...sign(app.initialCases[0]), role: "dean" })).rejects.toMatchObject(
      { status: 403 },
    );
    expect(f.fences.size).toBe(0);
  });
  it("lost response recovers original commit read-only without replay, skip or duplicate", async () => {
    const f = fixture();
    const app = await openOfficerApplication(scope, f.deps);
    const before = app.initialCases[0],
      request = manual(before);
    await app.onAdmit(request);
    f.loseResponse();
    await expect(app.onVerifyManual(request)).rejects.toThrow("lost commit response");
    expect(f.commits()).toBe(1);
    const result = await app.onRecover(request);
    expect(result.status).toBe("committed");
    const fresh = reconcileClearanceDeskOperation(
      { before, request },
      result,
      await app.onRefresh(before.id),
    );
    expect(fresh.id).toBe("one");
    expect(fresh.revision).toBe(1);
    await expect(app.onVerifyManual(request)).rejects.toMatchObject({ status: 403 });
    expect(f.commits()).toBe(1);
  });
  it("not-found keeps unresolved reservation blocked across new application instances", async () => {
    const f = fixture();
    const app = await openOfficerApplication(scope, f.deps);
    const before = app.initialCases[0],
      request = manual(before);
    await app.onAdmit(request);
    const reopened = await openOfficerApplication(scope, f.deps);
    expect((await reopened.onInspectFence("one")).status).toBe("pending");
    const result = await reopened.onRecover(request);
    expect(result.status).toBe("not_found");
    expect(() => reconcileClearanceDeskOperation({ before, request }, result, before)).toThrow();
    expect(await reopened.onAdmit({ ...request, requestId: "replacement" })).toBe(false);
    await expect(reopened.onVerifyManual(request)).rejects.toMatchObject({ status: 403 });
    expect(f.commits()).toBe(0);
  });
  it("cannot dispatch a command without admission", async () => {
    const f = fixture(),
      app = await openOfficerApplication(scope, f.deps);
    await expect(app.onVerifyManual(manual(app.initialCases[0]))).rejects.toMatchObject({
      status: 403,
    });
  });
  it("revoked grants after admission prevent dispatch", async () => {
    const f = fixture(),
      app = await openOfficerApplication(scope, f.deps),
      request = manual(app.initialCases[0]);
    await app.onAdmit(request);
    f.setGrants([]);
    await expect(app.onVerifyManual(request)).rejects.toMatchObject({ status: 403 });
    expect(f.commits()).toBe(0);
  });
  it("changed session epoch blocks refresh/recovery/mutation and changes remount key", async () => {
    const f = fixture(),
      app = await openOfficerApplication(scope, f.deps);
    f.setSession({ subject: actor, officerEpoch: 2 });
    await expect(app.onRefresh("one")).rejects.toMatchObject({ status: 401 });
    await expect(app.onRecover(manual(app.initialCases[0]))).rejects.toMatchObject({ status: 401 });
    expect((await openOfficerApplication(scope, f.deps)).sessionKey).not.toBe(app.sessionKey);
  });
  it("does not release a projection if session changes during reads", async () => {
    const f = fixture();
    f.deps.readStudent = async () => {
      f.setSession(null);
      return { studentId: "DEMO-1", name: "Synthetic", program: "Demo", year: "1" };
    };
    await expect(openOfficerApplication(scope, f.deps)).rejects.toMatchObject({ status: 401 });
  });
  it("rejects wrong term/template, unknown case and mismatched student identity", async () => {
    const f = fixture();
    await expect(
      openOfficerApplication({ ...scope, termId: "other" }, f.deps),
    ).rejects.toMatchObject({ status: 403 });
    const app = await openOfficerApplication(scope, f.deps);
    await expect(app.onRefresh("unlisted")).rejects.toMatchObject({ status: 403 });
    f.deps.readStudent = async () => ({
      studentId: "OTHER",
      name: "Synthetic",
      program: "Demo",
      year: "1",
    });
    await expect(app.onRefresh("one")).rejects.toMatchObject({ status: 503 });
  });
  it("session loss inside transactional reads prevents commit", async () => {
    const f = fixture(),
      original = f.deps.transaction;
    f.deps.transaction = async (work) =>
      original((tx) =>
        work({
          ...tx,
          readGrants: async (...args) => {
            const rows = await tx.readGrants(...args);
            f.setSession(null);
            return rows;
          },
        }),
      );
    const app = await openOfficerApplication(scope, f.deps),
      request = manual(app.initialCases[0]);
    await app.onAdmit(request);
    await expect(app.onVerifyManual(request)).rejects.toMatchObject({ status: 401 });
    expect(f.commits()).toBe(0);
  });
  it("one unavailable profile leaves a clearly partial healthy queue", async () => {
    const f = fixture(),
      original = f.deps.readStudent;
    f.deps.readStudent = async (...args) => {
      if (args[0] === "one") throw Error("Unavailable profile");
      return original(...args);
    };
    const app = await openOfficerApplication(scope, f.deps);
    expect(app.unavailableCaseCount).toBe(1);
    expect(app.initialCases.map((i) => i.id)).toEqual(["two"]);
  });
  it("rejects unsupported actions rather than converting their meaning", async () => {
    const f = fixture(),
      app = await openOfficerApplication(scope, f.deps);
    const request = {
      ...manual(app.initialCases[0]),
      action: "remove_manual_verification",
    } as unknown as ManualVerificationRequest;
    await expect(app.onAdmit(request)).rejects.toMatchObject({ status: 403 });
    expect(f.fences.size).toBe(0);
    await expect(
      app.onSign(manual(app.initialCases[0]) as unknown as SignoffRequest),
    ).rejects.toMatchObject({ status: 403 });
    expect(f.commits()).toBe(0);
  });
  it("production route remains setup-only; view composes existing recovery desk", () => {
    const route = readFileSync("app/(admin)/admin/clearance/page.tsx", "utf8");
    expect(route).not.toContain("openOfficerApplication");
    expect(route).toContain("getAdminAccess");
    expect(
      readFileSync("src/components/admin/clearance/officer-application.tsx", "utf8"),
    ).toContain("<ClearanceRecoveryDesk");
  });
});

describe("private clearance print snapshot", () => {
  it("uses canonical identity, configured roles and current status without any mutation", async () => {
    const f = fixture(),
      before = structuredClone([...f.records]);
    const app = await openOfficerApplication(scope, f.deps, { loadInitialCases: false });
    const data = await app.onPrint("one");
    expect(data).toMatchObject({
      caseId: "one",
      revision: 0,
      termLabel: scope.termLabel,
      student: { name: "Synthetic one", id: "DEMO-1" },
      finances: { collectiblesCents: null, balanceCents: null, finesCents: null },
      signoffRoles: ["finance", "dean"],
      review: { status: "needs_review" },
    });
    expect([...f.records]).toEqual(before);
    expect(f.commits()).toBe(0);
    expect(f.fences.size).toBe(0);
    expect(f.deps.assertMutationRequest).not.toHaveBeenCalled();
    expect(
      (f.deps.fence as ReturnType<typeof vi.fn>).mock.calls.every(
        ([r]) => r.operation === "inspect",
      ),
    ).toBe(true);
  });
  it("rejects cases outside the authorized bounded page", async () => {
    const f = fixture(),
      app = await openOfficerApplication(scope, f.deps, { loadInitialCases: false });
    await expect(app.onPrint("foreign")).rejects.toMatchObject({ status: 403 });
    expect(f.deps.fence).not.toHaveBeenCalled();
  });
  it("does not print through a pending or unknown save", async () => {
    const f = fixture();
    f.fences.set("one", { requestId: "pending", digest: "a".repeat(64), version: 0 });
    const app = await openOfficerApplication(scope, f.deps, { loadInitialCases: false });
    await expect(app.onPrint("one")).rejects.toMatchObject({ status: 503 });
    expect(f.commits()).toBe(0);
  });
  it.each(["source", "identity", "version", "session", "grant"])(
    "rejects %s changes while assembling the slip",
    async (change) => {
      const f = fixture();
      const original = f.deps.readStudent;
      let changed = false;
      const tokens = f.deps.snapshot.tokens;
      f.deps.snapshot.tokens = async (id, subject) => ({
        ...(await tokens(id, subject)),
        ...(changed ? { transactionToken: "f".repeat(64) } : {}),
      });
      f.deps.readStudent = async (id, actor) => {
        const student = await original(id, actor);
        if (change === "version") f.records.get(id)!.version++;
        else if (change === "session") f.setSession(null);
        else if (change === "grant") f.setGrants([]);
        changed = true;
        return student;
      };
      const app = await openOfficerApplication(scope, f.deps, { loadInitialCases: false });
      await expect(app.onPrint("one")).rejects.toThrow();
      expect(f.commits()).toBe(0);
    },
  );
  it("requires a fresh read grant and rejects wrong student identity", async () => {
    const f = fixture(),
      app = await openOfficerApplication(scope, f.deps, { loadInitialCases: false });
    f.setGrants([]);
    await expect(app.onPrint("one")).rejects.toMatchObject({ status: 403 });
    const other = fixture();
    other.deps.readStudent = async () => ({
      studentId: "WRONG",
      name: "Wrong",
      program: "",
      year: "",
    });
    const otherApp = await openOfficerApplication(scope, other.deps, { loadInitialCases: false });
    await expect(otherApp.onPrint("one")).rejects.toThrow();
  });
});
