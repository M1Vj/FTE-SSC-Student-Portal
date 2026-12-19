import { scryptSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  allowedOrigin,
  allowedRequestOrigin,
  consumeLoginAttempt,
  consumeWriteAttempt,
  createSession,
  getLoginAttemptLimit,
  WRITE_ATTEMPTS_PER_WINDOW,
  readAuthConfig,
  verifyCredentials,
  verifySession,
} from "../src/lib/auth/local-auth";

const password = "disposable-test-password";
const salt = Buffer.alloc(16, 1);
const hash = scryptSync(password, salt, 64).toString("hex");
const env = {
  LOCAL_ADMIN_USERNAME: "admin",
  LOCAL_ADMIN_PASSWORD_HASH: `scrypt$${salt.toString("hex")}$${hash}`,
  LOCAL_ADMIN_SESSION_SECRET: "a".repeat(64),
  LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
};
const config = readAuthConfig(env)!;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("local administrator security", () => {
  it("fails closed on missing and malformed configuration", () => {
    expect(readAuthConfig({})).toBeNull();
    expect(readAuthConfig({ ...env, LOCAL_ADMIN_PASSWORD_HASH: "invalid" })).toBeNull();
    expect(readAuthConfig({ ...env, LOCAL_ADMIN_ORIGIN: "http://example.com:3002" })).toBeNull();
    expect(readAuthConfig({ ...env, LOCAL_ADMIN_SESSION_SECRET: "short" })).toBeNull();
  });

  it("accepts only the configured protocol and loopback port aliases", () => {
    expect(allowedOrigin("http://localhost:3002", config)).toBe(true);
    expect(allowedOrigin("http://127.0.0.1:3002", config)).toBe(true);
    for (const origin of [
      null,
      "null",
      "http://localhost:3000",
      "https://localhost:3002",
      "http://localhost.evil:3002",
    ]) {
      expect(allowedOrigin(origin, config)).toBe(false);
    }
    expect(readAuthConfig({ ...env, LOCAL_ADMIN_ORIGIN: "https://localhost:3002" })?.secure).toBe(
      true,
    );
  });

  it("requires matching canonical origin and host pairs for either loopback alias", () => {
    expect(allowedRequestOrigin(config, "http://localhost:3002", "localhost:3002")).toBe(true);
    expect(allowedRequestOrigin(config, "http://127.0.0.1:3002", "127.0.0.1:3002")).toBe(true);
    for (const [origin, host] of [
      ["http://localhost:3002", "127.0.0.1:3002"],
      ["http://127.0.0.1:3002", "localhost:3002"],
      ["http://localhost:3002", "localhost:3000"],
      ["https://localhost:3002", "localhost:3002"],
      ["http://localhost:3002/", "localhost:3002"],
      ["http://localhost:3002", "localhost:3002/"],
      ["http://localhost:3002", "localhost:3002,evil.example"],
      ["null", "localhost:3002"],
      [null, "localhost:3002"],
      ["http://localhost:3002", null],
    ]) {
      expect(allowedRequestOrigin(config, origin, host)).toBe(false);
    }
    const secureConfig = readAuthConfig({ ...env, LOCAL_ADMIN_ORIGIN: "https://localhost:3002" })!;
    expect(allowedRequestOrigin(secureConfig, "https://localhost:3002", "localhost:3002")).toBe(
      true,
    );
    expect(allowedRequestOrigin(secureConfig, "http://localhost:3002", "localhost:3002")).toBe(
      false,
    );
  });

  it("verifies the salted hash and rejects wrong or oversized credentials", async () => {
    expect(await verifyCredentials("admin", password, config)).toBe(true);
    expect(await verifyCredentials("other", password, config)).toBe(false);
    expect(await verifyCredentials("admin", "wrong", config)).toBe(false);
    expect(await verifyCredentials("admin", "x".repeat(257), config)).toBe(false);
  });

  it("rejects absent, tampered, expired and rotated sessions", () => {
    const token = createSession(config, 1000);
    expect(verifySession(token, config, 1000)).toBe(true);
    expect(verifySession(token, config, 4599)).toBe(true);
    expect(verifySession(token, config, 4600)).toBe(false);
    expect(verifySession(token, config, 999)).toBe(false);
    expect(verifySession(`${token}0`, config, 1000)).toBe(false);
    expect(verifySession(undefined, config)).toBe(false);
    expect(verifySession("x".repeat(1025), config)).toBe(false);
    expect(verifySession(token, { ...config, username: "other" }, 1000)).toBe(false);
    expect(verifySession(token, { ...config, secret: "b".repeat(64) }, 1000)).toBe(false);
  });

  it("bounds attempts without retaining attacker-controlled identifiers", () => {
    for (let count = 0; count < 5; count += 1) expect(consumeLoginAttempt(120000)).toBe(true);
    expect(consumeLoginAttempt(120000)).toBe(false);
    expect(consumeLoginAttempt(180000)).toBe(true);
  });

  it("keeps the login budget at five in production even when the e2e override is set", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");

    expect(getLoginAttemptLimit()).toBe(5);
  });

  it("ignores the e2e override when Supabase is configured, including a forged sandbox label", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");
    vi.stubEnv("LOCAL_ADMIN_MODE", "sandbox");
    vi.stubEnv("SUPABASE_URL", "https://board.example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-test-key");

    expect(getLoginAttemptLimit()).toBe(5);
  });

  it.each(["", "5", "1001", "6.5", "Infinity", "not-a-number"])(
    "ignores invalid e2e login limit %s",
    (limit) => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", limit);
      vi.stubEnv("SUPABASE_URL", "");
      vi.stubEnv("SUPABASE_ANON_KEY", "");

      expect(getLoginAttemptLimit()).toBe(5);
    },
  );

  it("honors a valid e2e login limit in the Supabase-free sandbox", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

    expect(getLoginAttemptLimit()).toBe(200);
    const key = `sandbox-e2e-${Date.now()}`;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      expect(consumeLoginAttempt(5_000_000, key)).toBe(true);
    }
    expect(consumeLoginAttempt(5_000_000, key)).toBe(false);
  });
});

describe("namespaced write throttle", () => {
  it("allows the write budget per namespace then rate-limits", () => {
    const namespace = "throttle-matrix-site-settings";
    for (let attempt = 0; attempt < WRITE_ATTEMPTS_PER_WINDOW; attempt += 1) {
      expect(consumeWriteAttempt(namespace)).toBe(true);
    }
    expect(consumeWriteAttempt(namespace)).toBe(false);
  });

  it("isolates namespaces from each other", () => {
    const full = "throttle-isolation-full";
    const fresh = "throttle-isolation-fresh";
    for (let attempt = 0; attempt < WRITE_ATTEMPTS_PER_WINDOW; attempt += 1) {
      expect(consumeWriteAttempt(full)).toBe(true);
    }
    expect(consumeWriteAttempt(full)).toBe(false);
    expect(consumeWriteAttempt(fresh)).toBe(true);
  });

  it("resets a namespace after the window passes", () => {
    const namespace = "throttle-window-reset";
    const start = 1_000_000;
    for (let attempt = 0; attempt < WRITE_ATTEMPTS_PER_WINDOW; attempt += 1) {
      expect(consumeWriteAttempt(namespace, start)).toBe(true);
    }
    expect(consumeWriteAttempt(namespace, start)).toBe(false);
    expect(consumeWriteAttempt(namespace, start + 61_000)).toBe(true);
  });
});
