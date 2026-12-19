import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createConfigurationSqlRepository } from "../src/server/clearance/configuration-sql-repository";
import { readFileSync } from "node:fs";
function fixture(failure = "") {
  const query = vi.fn(async (sql: string, _values?: readonly unknown[]) => {
    void _values;
    if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
    if (sql === failure) throw new Error("synthetic failure");
    return {
      rows: sql.includes("configuration_lock")
        ? [
            {
              result: {
                generation: 0,
                state: { versions: [], approvals: [], active: null, audit: [] },
              },
            },
          ]
        : sql.includes("configuration_save")
          ? [{ result: 1 }]
          : [],
    };
  });
  const release = vi.fn();
  let epoch = 1;
  return {
    query,
    release,
    revoke() {
      epoch++;
    },
    repo: createConfigurationSqlRepository(
      "officer:synthetic",
      async () => ({ subject: "officer:synthetic", officerEpoch: epoch }),
      { connect: async () => ({ query, release }) },
    ),
  };
}
const scope = { templateId: "synthetic-template", termId: "synthetic-term" };
describe("inactive configuration SQL adapter", () => {
  it("binds scope and session and commits read without save", async () => {
    const f = fixture();
    expect(await f.repo.transaction(scope, async (s) => s.active)).toBeNull();
    expect(f.query.mock.calls.find(([q]) => q.includes("configuration_lock"))?.[1]).toEqual([
      "officer:synthetic",
      "synthetic-term",
      "synthetic-template",
    ]);
    expect(f.query.mock.calls.some(([q]) => q.includes("configuration_save"))).toBe(false);
    expect(f.query.mock.calls.at(-1)?.[0]).toBe("COMMIT");
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("saves changed state inside transaction", async () => {
    const f = fixture();
    await f.repo.transaction(scope, async (s) => {
      s.versions.push({
        revision: 1,
        digest: "a".repeat(64),
        actor: "officer:synthetic",
        draft: {} as never,
      });
      s.audit.push({
        action: "stage",
        actor: "officer:synthetic",
        revision: 1,
        digest: "a".repeat(64),
      });
    });
    expect(f.query.mock.calls.some(([q]) => q.includes("configuration_save"))).toBe(true);
  });
  it("rolls back callback failure", async () => {
    const f = fixture();
    await expect(
      f.repo.transaction(scope, async () => {
        throw new Error("bad");
      }),
    ).rejects.toThrow("bad");
    expect(f.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("rolls back changed session before save", async () => {
    const f = fixture();
    await expect(
      f.repo.transaction(scope, async () => {
        f.revoke();
      }),
    ).rejects.toThrow("Sign in");
    expect(f.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
  });
  it("never retries or assumes rollback after uncertain commit", async () => {
    const f = fixture("COMMIT");
    await expect(f.repo.transaction(scope, async () => 1)).rejects.toThrow("outcome unknown");
    expect(f.query.mock.calls.filter(([q]) => q === "COMMIT")).toHaveLength(1);
    expect(f.query.mock.calls.some(([q]) => q === "ROLLBACK")).toBe(false);
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("migration is inactive, immutable and scope locked", () => {
    const sql = readFileSync(
      "supabase/migrations/20261110000003_clearance_configuration_versions.sql",
      "utf8",
    );
    expect(sql).toContain("for update");
    expect(sql).toContain("before update or delete");
    expect(sql).toContain("before truncate");
    expect(sql).toContain("clearance_assert_roster_plan_access");
    expect(sql).toContain("Exactly one audit event required");
    expect(sql).not.toMatch(/grant\s+execute/i);
    expect(sql).toContain("from public,anon,authenticated,service_role");
  });
});
