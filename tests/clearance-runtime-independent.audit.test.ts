import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { Client } from "pg";
import { clearancePoolConfig } from "../src/server/clearance/postgres-pool";
const url = "postgresql://clearance.project:synthetic@db.example.test:6543/postgres";
afterEach(() => vi.unstubAllEnvs());
it("independent: actual driver retains verified TLS despite ambient SSL mode", () => {
  vi.stubEnv("PGSSLMODE", "no-verify");
  const client = new Client(clearancePoolConfig(url)) as unknown as {
    connectionParameters: Record<string, unknown>;
  };
  expect(client.connectionParameters.ssl).toEqual({ rejectUnauthorized: true });
});
it("independent: actual driver must not inherit ambient PGOPTIONS", () => {
  vi.stubEnv("PGOPTIONS", "-c statement_timeout=0 -c search_path=attacker");
  const client = new Client(clearancePoolConfig(url)) as unknown as {
    connectionParameters: Record<string, unknown>;
  };
  expect(client.connectionParameters.options).not.toContain("attacker");
  expect(client.connectionParameters.options).not.toContain("statement_timeout=0");
});
it("independent: URL cannot replace certificate verification", () => {
  for (const suffix of [
    "?sslmode=no-verify",
    "?sslrootcert=bad",
    "?sslcert=bad",
    "?sslkey=bad",
    "?options=bad",
    "#fragment",
  ])
    expect(() => clearancePoolConfig(url + suffix)).toThrow();
});
it("independent: actual driver uses explicit connection instead of ambient credentials", () => {
  vi.stubEnv("PGUSER", "postgres");
  vi.stubEnv("PGPASSWORD", "wrong");
  vi.stubEnv("PGHOST", "wrong.example");
  vi.stubEnv("PGDATABASE", "wrong");
  vi.stubEnv("PGPORT", "1234");
  const client = new Client(clearancePoolConfig(url)) as unknown as {
    connectionParameters: Record<string, unknown>;
  };
  expect(client.connectionParameters.user).toBe("clearance.project");
  expect(client.connectionParameters.host).toBe("db.example.test");
  expect(client.connectionParameters.database).toBe("postgres");
  expect(client.connectionParameters.port).toBe(6543);
});
