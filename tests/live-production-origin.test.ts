import { afterEach, describe, expect, it, vi } from "vitest";
import { scryptSync } from "node:crypto";
import {
  allowedRequestOriginForAccount,
  createAccountSession,
  readAdminAccounts,
  readAuthConfig,
  SECURE_SESSION_COOKIE,
  sessionCookieName,
  verifyAccountCredentials,
  verifyAccountSession,
} from "../src/lib/auth/local-auth";

const password = "Synthetic-local-production-proof";
const salt = "ab".repeat(16);
const env = {
  NODE_ENV: "production",
  NEXT_PUBLIC_SITE_URL: "https://board.example.invalid",
  LOCAL_ADMIN_ORIGIN: "https://board.example.invalid",
  LOCAL_ADMIN_USERNAME: "live-test",
  LOCAL_ADMIN_PASSWORD_HASH: `scrypt$${salt}$${scryptSync(password, Buffer.from(salt, "hex"), 64).toString("hex")}`,
  LOCAL_ADMIN_SESSION_SECRET: "cd".repeat(32),
};
afterEach(() => vi.unstubAllEnvs());
describe("production admin HTTPS origin contract", () => {
  it("accepts configured HTTPS credentials, verifies the session and uses the secure host cookie", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const accounts = readAdminAccounts(env);
    const account = await verifyAccountCredentials(env.LOCAL_ADMIN_USERNAME, password, accounts);
    expect(account).not.toBeNull();
    expect(
      allowedRequestOriginForAccount(account!, env.LOCAL_ADMIN_ORIGIN, "board.example.invalid"),
    ).toBe(true);
    expect(verifyAccountSession(createAccountSession(account!), accounts)?.username).toBe(
      env.LOCAL_ADMIN_USERNAME,
    );
    expect(sessionCookieName(account!)).toBe(SECURE_SESSION_COOKIE);
  });
  it("rejects production HTTP, HTTPS loopback, different hosts and missing origin", () => {
    vi.stubEnv("NODE_ENV", "production");
    const account = readAdminAccounts(env)[0];
    for (const origin of [
      "http://board.example.invalid",
      "http://localhost:3004",
      "https://localhost:3004",
    ]) {
      expect(
        readAuthConfig({ ...env, LOCAL_ADMIN_ORIGIN: origin, NEXT_PUBLIC_SITE_URL: origin }),
      ).toBeNull();
    }
    expect(
      allowedRequestOriginForAccount(account, env.LOCAL_ADMIN_ORIGIN, "evil.example.invalid"),
    ).toBe(false);
    expect(allowedRequestOriginForAccount(account, null, "board.example.invalid")).toBe(false);
  });
});
