import { scryptSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createAccountSession,
  IDLE_SECONDS,
  isValidAdminEmail,
  isAccountLoginLocked,
  recordFailedAccountLogin,
  recordAccountSessionActivity,
  readAdminAccounts,
  sessionCookieName,
  verifyAccountCredentials,
  verifyAccountSession,
} from "../src/lib/auth/local-auth";

const password = "disposable-password";
const salt = Buffer.alloc(16, 4);
const env = {
  LOCAL_ADMIN_USERNAME: "admin",
  LOCAL_ADMIN_EMAIL: " Admin@Example.edu ",
  LOCAL_ADMIN_PASSWORD_HASH: `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 64).toString("hex")}`,
  LOCAL_ADMIN_SESSION_SECRET: "a".repeat(64),
  LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
};

describe("email administrator sign-in", () => {
  it("validates configured email addresses and fails closed on malformed values", () => {
    expect(isValidAdminEmail(" Admin@Example.edu ")).toBe(true);
    expect(isValidAdminEmail("not-an-email")).toBe(false);
    expect(isValidAdminEmail(`${"a".repeat(250)}@x.edu`)).toBe(false);
    expect(readAdminAccounts({ ...env, LOCAL_ADMIN_EMAIL: "bad address" })).toEqual([]);
  });

  it("accepts normalized email and the legacy username with equal credential verification", async () => {
    const accounts = readAdminAccounts(env);
    expect(await verifyAccountCredentials(" ADMIN@example.EDU ", password, accounts)).toBe(
      accounts[0],
    );
    expect(await verifyAccountCredentials("admin", password, accounts)).toBe(accounts[0]);
    expect(await verifyAccountCredentials("ADMIN@example.edu", "wrong", accounts)).toBeNull();
    expect(await verifyAccountCredentials("unknown@example.edu", password, accounts)).toBeNull();
  });

  it("invalidates a copied session after logout revocation", async () => {
    const { revokeAccountSession } = await import("../src/lib/auth/local-auth");
    const accounts = readAdminAccounts(env);
    const token = createAccountSession(accounts[0]);
    expect(verifyAccountSession(token, accounts)).toBe(accounts[0]);
    expect(revokeAccountSession(token, accounts)).toBe(true);
    expect(verifyAccountSession(token, accounts)).toBeNull();
  });

  it("enforces idle and absolute expiration and supports a signing epoch", () => {
    const accounts = readAdminAccounts(env);
    const token = createAccountSession(accounts[0], 1000);
    expect(verifyAccountSession(token, accounts, 1000 + IDLE_SECONDS - 1)).toBe(accounts[0]);
    expect(verifyAccountSession(token, accounts, 1000 + IDLE_SECONDS)).toBeNull();
    expect(
      verifyAccountSession(
        token,
        readAdminAccounts({ ...env, LOCAL_ADMIN_SESSION_EPOCH: "2" }),
        1000,
      ),
    ).toBeNull();
    expect(readAdminAccounts({ ...env, LOCAL_ADMIN_SESSION_EPOCH: "bad" })).toEqual([]);
  });

  it("extends the idle window on authenticated activity without extending the absolute deadline", () => {
    const accounts = readAdminAccounts(env);
    const token = createAccountSession(accounts[0], 20_000);
    recordAccountSessionActivity(token, 21_000);
    expect(verifyAccountSession(token, accounts, 22_799)).toBe(accounts[0]);
    expect(verifyAccountSession(token, accounts, 22_800)).toBeNull();
    recordAccountSessionActivity(token, 21_000);
    expect(verifyAccountSession(token, accounts, 23_600)).toBeNull();
  });

  it("uses a host-only prefixed cookie on HTTPS", () => {
    const account = readAdminAccounts(env)[0];
    expect(sessionCookieName(account)).toBe("fte-local-admin");
    expect(sessionCookieName({ ...account, secure: true })).toBe("__Host-fte-local-admin");
  });

  it("locks a known account with escalating backoff without storing the submitted email", () => {
    const accounts = readAdminAccounts(env);
    const start = 10_000;
    for (let index = 0; index < 5; index += 1) {
      recordFailedAccountLogin("ADMIN@example.edu", accounts, start);
    }
    expect(isAccountLoginLocked("admin", accounts, start + 29_999)).toBe(true);
    recordFailedAccountLogin("admin", accounts, start + 10_000);
    expect(isAccountLoginLocked("admin", accounts, start + 30_000)).toBe(false);
    recordFailedAccountLogin("admin", accounts, start + 30_001);
    expect(isAccountLoginLocked("ADMIN@example.edu", accounts, start + 90_000)).toBe(true);
  });
});
