import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));
import { createRosterApplyTransport } from "../src/server/clearance/roster-apply";
const request = {
  termId: "synthetic",
  requestId: "r1",
  planId: "00000000-0000-0000-0000-000000000001",
  digest: "a".repeat(64),
};
function setup(
  fail = "",
  result: unknown = {
    status: "applied",
    ...request,
    revision: 1,
    insertedIdentities: 1,
    insertedMemberships: 1,
    historicalReceipt: true,
  },
) {
  const query = vi.fn(async (sql: string, _values?: readonly unknown[]) => {
    void _values;
    if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
    if (fail && sql.startsWith(fail)) throw new Error("secret");
    return { rows: sql.includes(" AS result") ? [{ result }] : [] };
  });
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  const readSession = vi.fn(
    async () =>
      ({ subject: "officer:1", officerEpoch: 1 }) as {
        subject: string;
        officerEpoch: number;
      } | null,
  );
  return {
    query,
    release,
    connect,
    readSession,
    api: createRosterApplyTransport("officer:1", readSession, { connect }),
  };
}
describe("inactive roster apply transaction adapter", () => {
  it("binds exact request/session and returns only historical receipt", async () => {
    const f = setup();
    expect(await f.api.apply(request)).toEqual({
      status: "applied",
      requestId: "r1",
      planId: request.planId,
      digest: request.digest,
      revision: 1,
      insertedIdentities: 1,
      insertedMemberships: 1,
      historicalReceipt: true,
    });
    expect(f.query.mock.calls[1][0]).toBe("SET LOCAL ROLE fte_clearance_operator");
    expect(f.query.mock.calls.find(([sql]) => sql.includes(" AS result"))?.[1]).toEqual([
      "officer:1",
      "synthetic",
      "r1",
      request.planId,
      request.digest,
    ]);
    expect(f.readSession).toHaveBeenCalledTimes(2);
  });
  it.each(["BEGIN", "SET LOCAL ROLE", "SELECT set_config", "SELECT public.", "COMMIT"])(
    "fails %s without replay",
    async (fail) => {
      const f = setup(fail);
      await expect(f.api.apply(request)).rejects.toMatchObject({ status: 503 });
      expect(f.connect).toHaveBeenCalledTimes(1);
      if (fail === "BEGIN" || fail === "COMMIT") expect(f.release).toHaveBeenCalledWith(true);
    },
  );
  it("rejects unknown on apply but returns fenced unknown on read-only recovery", async () => {
    const f = setup("", { status: "unknown", automaticRetryAllowed: false });
    await expect(f.api.apply(request)).rejects.toThrow();
    expect(await f.api.recover(request)).toEqual({
      status: "unknown",
      automaticRetryAllowed: false,
    });
    expect(f.query.mock.calls.some((c) => c[0].includes("clearance_recover_roster_import"))).toBe(
      true,
    );
  });
  it.each([
    [],
    {
      status: "applied",
      ...request,
      revision: 1,
      insertedIdentities: -1,
      insertedMemberships: 1,
      historicalReceipt: true,
    },
    {
      status: "applied",
      ...request,
      requestId: "other",
      revision: 1,
      insertedIdentities: 1,
      insertedMemberships: 1,
      historicalReceipt: true,
    },
  ])("rejects malformed or wrong receipt", async (result) => {
    const f = setup("", result);
    await expect(f.api.apply(request)).rejects.toThrow();
    expect(f.query.mock.calls.map((c) => c[0])).not.toContain("COMMIT");
  });
  it("refuses wrong request or logged out session before checkout", async () => {
    const f = setup();
    await expect(f.api.apply({ ...request, digest: "bad" })).rejects.toThrow();
    expect(f.connect).not.toHaveBeenCalled();
    f.readSession.mockResolvedValue(null);
    await expect(f.api.apply(request)).rejects.toMatchObject({ status: 401 });
    expect(f.connect).not.toHaveBeenCalled();
  });
  it("rolls back revoked epoch before commit", async () => {
    const f = setup();
    f.readSession
      .mockResolvedValueOnce({ subject: "officer:1", officerEpoch: 1 })
      .mockResolvedValueOnce({ subject: "officer:1", officerEpoch: 2 });
    await expect(f.api.apply(request)).rejects.toThrow();
    expect(f.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
  });
});
describe("inactive atomic roster migration static guards, not PostgreSQL execution", () => {
  const sql = readFileSync("supabase/migrations/20261110000002_roster_atomic_apply.sql", "utf8");
  it("has separate inactive import grants and private tables", () => {
    expect(sql).toContain("active boolean not null default false");
    expect(sql.match(/enable row level security/g)).toHaveLength(6);
    expect(sql).not.toMatch(/grant\s+execute/i);
    expect(sql).not.toMatch(/insert into public.clearance_roster_import_grants/i);
  });
  it("serializes all writes with revision lock and rejects stale plans", () => {
    expect(sql).toContain("where singleton for update");
    expect(sql).toContain("plan->'expectedRevision'<>to_jsonb(version)");
    expect(sql).toContain("version>=9007199254740991");
  });
  it("recomputes exact actions and validates preconditions", () => {
    expect(sql).toContain("expected->'identity' is distinct from");
    expect(sql).toContain("expected->'member' is distinct from to_jsonb(member)");
    expect(sql).toContain("plan->'identities' is distinct from new_ids");
    expect(sql).toContain("plan->'memberships' is distinct from new_members");
  });
  it("writes identities memberships receipt audit in one function and never deletes", () => {
    expect(sql).toContain("insert into public.clearance_roster_import_audit");
    expect(sql).toContain("insert into public.clearance_roster_import_receipts");
    expect(sql).not.toMatch(/delete from|update public.clearance_roster_identities/i);
    expect(sql).toContain("plan_id uuid not null unique");
  });
  it("historical receipt lookup precedes expiry and no receipt is fenced unknown", () => {
    expect(sql.indexOf("select * into receipt")).toBeLessThan(
      sql.indexOf("draft.expires_at<=now()"),
    );
    expect(sql).toContain("'status','unknown','automaticRetryAllowed',false");
  });
  it("uses NULL-safe recovery matching and requires source digest", () => {
    expect(sql).toContain("receipt.plan_id is distinct from p_plan");
    expect(sql).toContain("receipt.payload_digest is distinct from p_digest");
    expect(sql).toContain("plan->>'sourceDigest' is null");
    expect(sql).toContain("normalize(name,NFKC)");
    expect(sql).toContain("if id !~ '^[A-Za-z0-9][A-Za-z0-9-]{0,39}$'");
  });
});
