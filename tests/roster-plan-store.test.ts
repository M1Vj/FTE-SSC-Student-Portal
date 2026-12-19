import { createHash } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));
import { previewScopedRoster } from "../src/server/clearance/roster-preview";
import { preparePlan } from "../src/server/clearance/roster-import-plan";
import { createRosterPlanStore } from "../src/server/clearance/roster-plan-store";
async function setup(fail = "") {
  const actor = "officer:1";
  const termId = "synthetic-term";
  const rows = [{ studentId: "S-1", name: "Synthetic One" }];
  const preview = await previewScopedRoster(
    { termId, rows, resolutions: [] },
    {
      authenticatedSubject: async () => actor,
      readGrants: async () =>
        ["read", "configure"].map((action) => ({
          subject: actor,
          termId,
          action,
          role: null,
          active: true,
        })),
      readDirectory: async () => ({ termId, revision: "1", references: [] }),
    },
  );
  const plan = preparePlan(
    actor,
    termId,
    preview.sourceDigest,
    rows,
    [{ row: 1, studentId: "S-1", evidenceReference: "Synthetic inspection" }],
    { revision: 1, identities: [], memberships: [] },
  );
  const query = vi.fn(async (sql: string, _values?: readonly unknown[]) => {
    if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
    if (sql.startsWith(fail) && fail) throw new Error("secret SQL");
    return {
      rows: sql.includes(" AS result")
        ? [
            {
              result: sql.includes("recover_roster")
                ? { status: "not_found", automaticRetryAllowed: false }
                : {
                    mode: "draft_only",
                    planId: "00000000-0000-0000-0000-000000000001",
                    digest: createHash("sha256")
                      .update(_values![3] as string)
                      .digest("hex"),
                    expiresAt: "2099-01-01T00:00:00Z",
                  },
            },
          ]
        : [],
    };
  });
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  const readSession = vi.fn(
    async () =>
      ({ subject: actor, officerEpoch: 1 }) as { subject: string; officerEpoch: number } | null,
  );
  return {
    actor,
    termId,
    preview,
    plan,
    query,
    release,
    connect,
    readSession,
    api: createRosterPlanStore(actor, readSession, { connect }),
  };
}
describe("inactive durable roster draft adapter", () => {
  it("stores only issued plan and source audit using bound session and fixed SQL", async () => {
    const f = await setup();
    await f.api.stage("r1", f.plan, f.preview);
    const call = f.query.mock.calls.find((c) => c[0].includes("clearance_stage_roster_plan"))!;
    expect(call[1]?.slice(0, 3)).toEqual([f.actor, f.termId, "r1"]);
    const payload = JSON.parse(call[1]![3] as string);
    expect(payload.mode).toBe("draft_only");
    expect(payload.sourceAudit.originalRows[0].input.studentId).toBe("S-1");
    expect(f.query.mock.calls[1][0]).toBe("SET LOCAL ROLE fte_clearance_operator");
    expect(f.query.mock.calls.at(-1)![0]).toBe("COMMIT");
    expect(f.readSession).toHaveBeenCalledTimes(2);
  });
  it("refuses cloned/forged preview or plan before connection", async () => {
    for (const target of ["preview", "plan"]) {
      const f = await setup();
      await expect(
        f.api.stage(
          "r1",
          target === "plan" ? structuredClone(f.plan) : f.plan,
          target === "preview" ? structuredClone(f.preview) : f.preview,
        ),
      ).rejects.toThrow();
      expect(f.connect).not.toHaveBeenCalled();
    }
  });
  it("refuses mutated issued preview and mismatched retained rows", async () => {
    const f = await setup();
    f.preview.reviewed[0].input.name = "Changed";
    await expect(f.api.stage("r1", f.plan, f.preview)).rejects.toThrow();
    expect(f.connect).not.toHaveBeenCalled();
  });
  it("does not acquire connection for logged out session", async () => {
    const f = await setup();
    f.readSession.mockResolvedValue(null);
    await expect(f.api.stage("r1", f.plan, f.preview)).rejects.toMatchObject({ status: 401 });
    expect(f.connect).not.toHaveBeenCalled();
  });
  it.each(["SET LOCAL ROLE", "SELECT set_config", "SELECT public.", "COMMIT"])(
    "rolls back %s failure without replay",
    async (fail) => {
      const f = await setup(fail);
      await expect(f.api.stage("r1", f.plan, f.preview)).rejects.toMatchObject({ status: 503 });
      expect(f.query.mock.calls.at(-1)![0]).toBe("ROLLBACK");
      expect(f.connect).toHaveBeenCalledTimes(1);
    },
  );
  it("discards uncertain begin and failed rollback", async () => {
    const f = await setup("BEGIN");
    await expect(f.api.stage("r1", f.plan, f.preview)).rejects.toThrow();
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("checks session epoch before commit and rolls back revocation", async () => {
    const f = await setup();
    f.readSession
      .mockResolvedValueOnce({ subject: f.actor, officerEpoch: 1 })
      .mockResolvedValueOnce({ subject: f.actor, officerEpoch: 2 });
    await expect(f.api.stage("r1", f.plan, f.preview)).rejects.toThrow();
    expect(f.query.mock.calls.map((c) => c[0])).not.toContain("COMMIT");
  });
  it("recovers original request without any stage invocation", async () => {
    const f = await setup();
    await f.api.recover(f.termId, "r1");
    expect(f.query.mock.calls.some((c) => c[0].includes("clearance_recover_roster_plan"))).toBe(
      true,
    );
    expect(f.query.mock.calls.some((c) => c[0].includes("clearance_stage_roster_plan"))).toBe(
      false,
    );
  });
});
describe("strict draft receipt regressions", () => {
  it("discards connection after uncertain COMMIT even when rollback succeeds", async () => {
    const f = await setup("COMMIT");
    await expect(f.api.stage("r1", f.plan, f.preview)).rejects.toMatchObject({ status: 503 });
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("rejects array result and unsafe recovery status", async () => {
    for (const result of [[], { status: "imported", automaticRetryAllowed: true }]) {
      const f = await setup();
      f.query.mockImplementation(
        async (sql) => ({ rows: sql.includes(" AS result") ? [{ result }] : [] }) as never,
      );
      await expect(f.api.recover(f.termId, "r1")).rejects.toMatchObject({ status: 503 });
      expect(f.query.mock.calls.map((c) => c[0])).not.toContain("COMMIT");
    }
  });
});

describe("inactive draft migration source guards (not actual PostgreSQL execution)", () => {
  const sql = readFileSync("supabase/migrations/20261110000001_roster_plan_storage.sql", "utf8");
  it("protects plan and audit with RLS and no public grants", () => {
    expect(sql.match(/enable row level security/g)).toHaveLength(2);
    expect(sql).not.toMatch(/grant\s+execute/i);
    expect(sql).toContain("from public,anon,authenticated,service_role");
  });
  it("contains unique idempotency, exact payload conflict and atomic audit insert", () => {
    expect(sql).toContain("unique(actor,term_id,request_id)");
    expect(sql).toContain("on conflict(actor,term_id,request_id) do nothing");
    expect(sql).toContain("saved.payload_text<>p_payload");
    expect(sql).toContain("insert into public.clearance_roster_plan_audit");
  });
  it("does not import or alter student records, and expires drafts", () => {
    expect(sql).not.toMatch(/insert into public\.(students|attendance|payments|clearance_cases)/);
    expect(sql).toContain("interval '24 hours'");
    expect(sql).toContain("automaticRetryAllowed',false");
  });
  it("binds actor, epoch and read/configure grants with row locks", () => {
    expect(sql).toContain("claims->>'sub' is distinct from p_actor");
    expect(sql).toContain("a.session_epoch::text for share");
    expect(sql).toContain("action='configure'");
    expect(sql).toContain("action='read'");
  });
});
