import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const directories: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true })));
});

it("paces native form submissions even without a Next action header", async () => {
  const { installLoginPacing } = await import("./e2e/helpers/admin-login.mjs");
  const directory = await mkdtemp(join(tmpdir(), "fte-pacing-test-"));
  directories.push(directory);
  const path = join(directory, "budget.json");
  await writeFile(path, JSON.stringify({ lastAttempt: 0 }));
  vi.stubEnv("LOCAL_AUTH_TEST_RATE_STATE", path);
  let handler!: (route: unknown) => Promise<void>;
  const page = {
    route: async (_pattern: string, callback: typeof handler) => {
      handler = callback;
    },
  };
  await installLoginPacing(page as never);
  const fallback = vi.fn();
  await handler({
    request: () => ({
      url: () => "http://localhost:3002/access",
      method: () => "POST",
      headers: () => ({}),
    }),
    fallback,
  });
  expect(JSON.parse(await readFile(path, "utf8")).lastAttempt).toBeGreaterThan(0);
  expect(fallback).toHaveBeenCalledOnce();
});

it("paces concurrent attempts and carries the budget across worker restarts", async () => {
  const { reserveLoginAttempt } = await import("./e2e/helpers/login-pacing.mjs");
  const directory = await mkdtemp(join(tmpdir(), "fte-pacing-test-"));
  directories.push(directory);
  const path = join(directory, "budget.json");
  await writeFile(path, JSON.stringify({ lastAttempt: 0 }));
  let clock = 100_000;
  const waits: number[] = [];
  const timing = {
    now: () => clock,
    sleep: async (delay: number) => {
      waits.push(delay);
      clock += delay;
    },
  };
  await Promise.all([reserveLoginAttempt(path, timing), reserveLoginAttempt(path, timing)]);
  expect(waits).toEqual([13_000]);
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ lastAttempt: 113_000 });
  clock += 1_000;
  await reserveLoginAttempt(path, timing);
  expect(waits).toEqual([13_000, 12_000]);
});

it("refuses missing or malformed pacing state instead of skipping the budget", async () => {
  const { reserveLoginAttempt } = await import("./e2e/helpers/login-pacing.mjs");
  const directory = await mkdtemp(join(tmpdir(), "fte-pacing-test-"));
  directories.push(directory);
  const path = join(directory, "budget.json");
  await expect(reserveLoginAttempt(path)).rejects.toThrow();
  await writeFile(path, JSON.stringify({ lastAttempt: "invalid" }));
  await expect(reserveLoginAttempt(path)).rejects.toThrow("Invalid browser login pacing state");
});
