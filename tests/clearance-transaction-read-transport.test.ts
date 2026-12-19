import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createTransactionClearanceReads } from "../src/server/clearance/transaction-read-transport";
import type { ExistingClearanceSession } from "../src/server/clearance/session-rpc-binding";
const subject = "officer:synthetic";
const request = {
  p_case: "case",
  p_actor: subject,
  p_term: "term",
  p_requirement: "requirement",
  p_source: "source",
};
function setup(fail = "", rollbackFails = false) {
  const result = { ok: true };
  const query = vi.fn(async (sql: string, _values?: readonly unknown[]) => {
    void _values;
    if ((fail && sql.startsWith(fail)) || (rollbackFails && sql === "ROLLBACK"))
      throw new Error("private connection data");
    return { rows: sql.includes(" AS result") ? [{ result }] : [] };
  });
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  const readSession = vi.fn<() => Promise<ExistingClearanceSession | null>>(async () => ({
    subject,
    officerEpoch: 2,
  }));
  return {
    api: createTransactionClearanceReads(subject, readSession, { connect }),
    query,
    release,
    connect,
    readSession,
    result,
  };
}
describe("inactive session-bound SQL reads", () => {
  it("uses read-only transaction, reduced role, local claims and parameterized source call", async () => {
    const f = setup();
    expect(await f.api.source(request)).toEqual({ ok: true });
    expect(f.query.mock.calls.map((c) => c[0])).toEqual([
      "BEGIN READ ONLY",
      "SET LOCAL ROLE authenticated",
      "SET LOCAL statement_timeout = '5s'",
      "SET LOCAL lock_timeout = '1s'",
      "SELECT set_config('request.jwt.claims', $1, true)",
      "SELECT public.clearance_read_scoped_source($1::uuid,$2::text,$3::text,$4::text,$5::uuid) AS result",
      "COMMIT",
    ]);
    expect(JSON.parse(f.query.mock.calls[4][1]![0] as string)).toEqual({
      role: "authenticated",
      sub: subject,
      clearance_subject: subject,
      clearance_session_epoch: "2",
    });
    expect(f.query.mock.calls[5][1]).toEqual(["case", subject, "term", "requirement", "source"]);
    expect(f.readSession).toHaveBeenCalledTimes(2);
    expect(f.release).toHaveBeenCalledWith(false);
  });
  it("recovers only through fixed read-only RPC", async () => {
    const f = setup();
    await f.api.recovery({
      p_case: "case",
      p_actor: subject,
      p_request: "original",
      p_digest: "a".repeat(64),
      p_expected_version: 3,
    });
    expect(f.query.mock.calls[5][0]).toContain("public.clearance_recover_request(");
    expect(f.query.mock.calls[5][1]).toEqual(["case", subject, "original", "a".repeat(64), 3]);
  });
  it.each([
    "SET LOCAL ROLE",
    "SET LOCAL statement_timeout",
    "SET LOCAL lock_timeout",
    "SELECT set_config",
    "SELECT public.",
    "COMMIT",
  ])("rolls back %s failure, never retries", async (fail) => {
    const f = setup(fail);
    await expect(f.api.source(request)).rejects.toMatchObject({ status: 503 });
    expect(f.query.mock.calls.at(-1)![0]).toBe("ROLLBACK");
    expect(f.release).toHaveBeenCalledWith(false);
    expect(f.connect).toHaveBeenCalledTimes(1);
  });
  it("destroys a connection after failed rollback", async () => {
    const f = setup("SELECT public.", true);
    await expect(f.api.source(request)).rejects.toMatchObject({ status: 503 });
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("destroys a connection after uncertain BEGIN", async () => {
    const f = setup("BEGIN");
    await expect(f.api.source(request)).rejects.toMatchObject({ status: 503 });
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("does not acquire connection for invalid session or actor", async () => {
    const f = setup();
    f.readSession.mockResolvedValue(null);
    await expect(f.api.source(request)).rejects.toMatchObject({ status: 401 });
    expect(f.connect).not.toHaveBeenCalled();
    await expect(f.api.source({ ...request, p_actor: "officer:other" })).rejects.toMatchObject({
      status: 403,
    });
    expect(f.connect).not.toHaveBeenCalled();
  });
  it("does not release source after session revoked", async () => {
    const f = setup();
    f.readSession.mockResolvedValueOnce({ subject, officerEpoch: 2 }).mockResolvedValueOnce(null);
    await expect(f.api.source(request)).rejects.toMatchObject({ status: 401 });
    expect(f.release).toHaveBeenCalledWith(false);
  });
  it("copies result before connection reuse", async () => {
    const f = setup();
    f.release.mockImplementation(() => {
      f.result.ok = false;
    });
    expect(await f.api.source(request)).toEqual({ ok: true });
  });
  it("does not expose connection or release errors", async () => {
    const f = setup();
    f.connect.mockRejectedValue(new Error("credential"));
    await expect(f.api.source(request)).rejects.toMatchObject({ status: 503 });
    const g = setup();
    g.release.mockImplementation(() => {
      throw new Error("credential");
    });
    await expect(g.api.source(request)).rejects.toMatchObject({ status: 503 });
  });
  it("treats absent result as unavailable", async () => {
    const f = setup();
    f.query.mockResolvedValue({ rows: [] });
    await expect(f.api.source(request)).rejects.toMatchObject({ status: 503 });
    expect(f.query.mock.calls.at(-1)![0]).toBe("ROLLBACK");
  });
});
