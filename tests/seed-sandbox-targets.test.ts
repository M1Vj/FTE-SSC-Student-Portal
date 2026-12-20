import { describe, expect, it } from "vitest";
import {
  isExpectedSeedRestRefusal,
  isExpectedSeedRpcRefusal,
  isExpectedSeedSqlRefusal,
  seedSandboxTargets,
  withSeedCleanup,
} from "../scripts/seed-sandbox-targets.mjs";

const dockerHost = "unix:///tmp/fixture.sock";
const container = "seed-fixture-this-run";
const local = { disposable: "1", dockerHost, container, restUrl: "http://127.0.0.1:3999" };

describe("seed sandbox target guard", () => {
  it("accepts numeric loopback origins and normalizes the trailing slash", () => {
    expect(seedSandboxTargets(local)).toEqual({ dockerHost, container, restOrigin: local.restUrl });
    expect(seedSandboxTargets({ ...local, restUrl: "http://[::1]:3999/" }).restOrigin).toBe(
      "http://[::1]:3999",
    );
  });

  it("keeps REST optional for the SQL-only lane", () => {
    expect(seedSandboxTargets({ ...local, restUrl: undefined }).restOrigin).toBeUndefined();
  });

  it("requires explicit disposable verification even on loopback", () => {
    expect(() => seedSandboxTargets({ ...local, disposable: undefined })).toThrow(
      /fresh, run-owned database/,
    );
  });

  it("requires a named socket and container without defaults", () => {
    expect(() => seedSandboxTargets({ ...local, dockerHost: undefined })).toThrow(/Unix socket/);
    expect(() => seedSandboxTargets({ ...local, container: undefined })).toThrow(
      /container by name/,
    );
    expect(() => seedSandboxTargets({ ...local, container: "-unsafe" })).toThrow(
      /container by name/,
    );
  });

  it.each(["tcp://127.0.0.1:2375", "ssh://example.invalid", "unix://example.invalid/x.sock"])(
    "refuses a network Docker target",
    (host) => {
      expect(() => seedSandboxTargets({ ...local, dockerHost: host })).toThrow(/Unix socket/);
    },
  );

  it.each([
    "https://127.0.0.1:3999",
    "http://localhost:3999",
    "http://127.0.0.1:3999/other",
    "http://127.0.0.1:3999?x=1",
    "http://127.0.0.1:3999@other.invalid",
    "http://127.0.0.1:99999",
    "http://127.0.0.1:0",
    "http://[::1]:0000/",
  ])("refuses non-exact REST origins", (restUrl) => {
    expect(() => seedSandboxTargets({ ...local, restUrl })).toThrow(/loopback/);
  });
});

describe("seed REST refusal evidence", () => {
  it.each([
    [401, { code: "42501" }],
    [403, { code: "42501" }],
    [404, { code: "PGRST205" }],
  ])("accepts a documented refusal at HTTP %s", (status, body) => {
    expect(isExpectedSeedRestRefusal(status, body)).toBe(true);
  });

  it.each([
    [200, { code: "42501" }],
    [200, []],
    [401, { code: "PGRST301" }],
    [401, { code: "PGRST303" }],
    [404, { code: "PGRST125" }],
    [404, { code: "PGRST202" }],
    [404, { code: "42P01" }],
    [403, { code: "PGRST205" }],
    [500, { code: "42501" }],
    [403, { message: "permission denied" }],
    [403, null],
  ])("rejects unrelated or malformed evidence at HTTP %s", (status, body) => {
    expect(isExpectedSeedRestRefusal(status, body)).toBe(false);
  });
});

describe("seed RPC permission refusal evidence", () => {
  it.each([
    [401, { code: "42501" }],
    [403, { code: "42501" }],
  ])("accepts structured PostgreSQL 42501 refusal at HTTP %s", (status, body) => {
    expect(isExpectedSeedRpcRefusal(status, body)).toBe(true);
  });

  it.each([
    [200, { code: "42501" }],
    [200, []],
    [401, { code: "PGRST301" }],
    [401, { code: "PGRST303" }],
    [404, { code: "PGRST202" }],
    [404, { code: "PGRST205" }],
    [404, { code: "42501" }],
    [403, { code: "PGRST202" }],
    [403, { code: "PGRST205" }],
    [500, { code: "42501" }],
    [403, { message: "permission denied" }],
    [403, Object.create({ code: "42501" })],
    [403, null],
    [403, []],
  ])("rejects missing-RPC, bad-auth, or malformed evidence at HTTP %s", (status, body) => {
    expect(isExpectedSeedRpcRefusal(status, body)).toBe(false);
  });
});

describe("seed SQL refusal evidence", () => {
  const expected = "seed-demo.sql expects the site_settings row";
  const guard = `psql:<stdin>:28: ERROR:  P0001: ${expected} from supabase/seed.sql`;
  const missing = 'psql:<stdin>:28: ERROR:  42P01: relation "site_settings" does not exist';

  it("accepts the primary guard error with a location line", () => {
    expect(
      isExpectedSeedSqlRefusal(
        3,
        `${guard}\r\nLOCATION: exec_stmt_raise, pl_exec.c:3905`,
        expected,
      ),
    ).toBe(true);
  });

  it.each([
    [1, guard],
    [3, missing],
    [3, guard.replace("ERROR", "NOTICE") + "\n" + missing],
    [3, missing + `\nCONTEXT: P0001: ${expected}`],
    [3, guard + "\n" + missing],
    [3, guard.replace("ERROR", "FATAL")],
    [3, `psql:<stdin>:28: ERROR:  P0001: unrelated exception`],
    [3, undefined],
  ])("rejects non-guard process evidence (%s)", (status, stderr) => {
    expect(isExpectedSeedSqlRefusal(status, stderr, expected)).toBe(false);
  });
});

describe("seed fixture cleanup", () => {
  it.each([
    { checkFails: false, cleanupFails: false },
    { checkFails: true, cleanupFails: false },
    { checkFails: false, cleanupFails: true },
    { checkFails: true, cleanupFails: true },
  ])("keeps the right failure: $checkFails / $cleanupFails", ({ checkFails, cleanupFails }) => {
    const original = new Error("original check failure");
    const cleanupError = new Error("simulated private process output");
    const calls: string[] = [];
    const warnings: string[] = [];

    const invoke = () =>
      withSeedCleanup(
        () => {
          calls.push("check");
          if (checkFails) throw original;
        },
        () => {
          calls.push("cleanup");
          if (cleanupFails) throw cleanupError;
        },
        (warning) => warnings.push(warning),
      );

    if (checkFails) {
      let caught: unknown;
      try {
        invoke();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBe(original);
    } else if (cleanupFails) {
      expect(invoke).toThrow(/^Disposable seed cleanup failed; discard this database\.$/);
    } else {
      expect(invoke).not.toThrow();
    }
    expect(calls).toEqual(["check", "cleanup"]);
    expect(warnings).toEqual(
      checkFails && cleanupFails
        ? ["Disposable seed cleanup also failed; discard this database."]
        : [],
    );
  });

  it("preserves the primary failure even if the warning sink throws", () => {
    const original = new Error("original check failure");
    let caught: unknown;
    try {
      withSeedCleanup(
        () => {
          throw original;
        },
        () => {
          throw new Error("cleanup failure");
        },
        () => {
          throw new Error("warning failure");
        },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(original);
  });
});
