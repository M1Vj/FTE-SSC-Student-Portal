import { afterEach, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  'invalid uuid: "scrypt$synthetic$fake"',
  "scrypt$synthetic$fake\\tail",
  "scrypt$synthetic$fake\nnext line",
  'bearer synthetic-token "quoted"',
  'contact "person@example.test"',
])("keeps redacted strings parseable: %s", (detail) => {
  const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  logger.warn(detail, { detail, 'scrypt$synthetic$key"': detail, status: 400, retry: false });
  const line = String(write.mock.calls[0]?.[0]);
  expect(line.trim().split("\n")).toHaveLength(1);
  const value = JSON.parse(line);
  expect(value.status).toBe(400);
  expect(value.retry).toBe(false);
  expect(line).not.toMatch(/scrypt\$|synthetic-token|person@example\.test/);
});

it("preserves field overrides, redacted-key collisions and primitive types", () => {
  const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  logger.info("original", {
    event: "override",
    scrypt$first: "first",
    scrypt$second: "second",
    email: "short",
    empty: null,
    absent: undefined,
    count: 0,
  });
  expect(JSON.parse(String(write.mock.calls[0]?.[0]))).toMatchObject({
    event: "override",
    "[redacted]": "second",
    email: "[redacted]",
    empty: null,
    count: 0,
  });
  expect(JSON.parse(String(write.mock.calls[0]?.[0]))).not.toHaveProperty("absent");
});

it("retains level gating and best-effort sink failure", () => {
  vi.stubEnv("LOG_LEVEL", "error");
  const write = vi.spyOn(process.stderr, "write").mockImplementation(() => {
    throw new Error("sink unavailable");
  });
  logger.warn("silent");
  expect(write).not.toHaveBeenCalled();
  expect(() => logger.error("failure")).not.toThrow();
  expect(write).toHaveBeenCalledOnce();
});

it("keeps the actual REST failure diagnostic valid JSON", async () => {
  vi.stubEnv("SUPABASE_URL", "https://rest.invalid");
  vi.stubEnv("SUPABASE_ANON_KEY", "fake-public-key");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        {
          code: "22P02",
          message: 'invalid input syntax for type uuid: "scrypt$synthetic$fake"',
        },
        { status: 400 },
      ),
    ),
  );
  const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  await expect(createSupabaseServerClient()!.rest("records")).rejects.toThrow();
  expect(write).toHaveBeenCalled();
  for (const [line] of write.mock.calls) {
    expect(() => JSON.parse(String(line))).not.toThrow();
    expect(String(line)).not.toContain("scrypt$");
  }
});
