import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocked = vi.hoisted(() => ({
  query: vi.fn(async () => ({ rows: [{ ok: true }] })),
  release: vi.fn(),
  on: vi.fn(),
  end: vi.fn(),
}));
vi.mock("pg", () => ({
  Pool: class {
    on = mocked.on;
    end = mocked.end;
    connect = async () => ({ query: mocked.query, release: mocked.release });
  },
}));
import {
  clearancePoolConfig,
  createClearancePostgresPool,
} from "../src/server/clearance/postgres-pool";
const url = "postgresql://clearance.project:synthetic@db.example.test:6543/postgres";
it("requires verified TLS, explicit config and bounded exclusive pool", () => {
  const c = clearancePoolConfig(url);
  expect(c.ssl).toEqual({ rejectUnauthorized: true });
  expect(c.max).toBe(1);
  expect(c.options).toBe("-c search_path=pg_catalog,public");
  expect(c.connectionTimeoutMillis).toBe(5000);
});
it("rejects driver override URLs and privileged default identities", () => {
  for (const x of [
    url + "?sslmode=no-verify",
    url + "?options=bad",
    url.replace("clearance.project", "postgres.project"),
    url.replace("postgresql:", "http:"),
    url.replace(":synthetic", ""),
  ])
    expect(() => clearancePoolConfig(x)).toThrow();
});
it("uses exclusively checked out client, parameterized unnamed query, one-shot release", async () => {
  const pool = createClearancePostgresPool(url);
  const c = await pool.connect();
  await c.query("SELECT $1", [7]);
  expect(mocked.query).toHaveBeenCalledWith("SELECT $1", [7]);
  c.release(true);
  c.release(false);
  expect(mocked.release).toHaveBeenCalledTimes(1);
  expect(mocked.release).toHaveBeenCalledWith(true);
  await expect(c.query("SELECT 1")).rejects.toThrow();
  await pool.close();
  expect(mocked.end).toHaveBeenCalled();
});
