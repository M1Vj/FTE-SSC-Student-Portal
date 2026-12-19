import { scryptSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  allowedOriginForAccount,
  allowedRequestOriginForAccount,
  createAccountSession,
  readAdminAccounts,
  readAuthConfig,
  verifyAccountCredentials,
  verifyAccountSession,
  verifySession,
  type AdminAccount,
} from "../src/lib/auth/local-auth";

const primaryPassword = "disposable-primary-password";
const universalPassword = "disposable-universal-password";

function hashFor(password: string, saltByte: number) {
  const salt = Buffer.alloc(16, saltByte);
  return `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 64).toString("hex")}`;
}

const env = {
  LOCAL_ADMIN_USERNAME: "admin",
  LOCAL_ADMIN_PASSWORD_HASH: hashFor(primaryPassword, 1),
  LOCAL_ADMIN_SESSION_SECRET: "a".repeat(64),
  LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
  LOCAL_ADMIN_UNIVERSAL_USERNAME: "local-admin",
  LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: hashFor(universalPassword, 2),
};

const accounts = readAdminAccounts(env);
const primary = accounts.find((account) => account.username === "admin")!;
const universal = accounts.find((account) => account.username === "local-admin")!;

describe("universal admin account", () => {
  it("keeps readAuthConfig byte-compatible and lists both accounts", () => {
    const legacy = readAuthConfig(env)!;
    expect(legacy).toEqual({
      username: "admin",
      passwordHash: env.LOCAL_ADMIN_PASSWORD_HASH,
      secret: "a".repeat(64),
      origin: "http://localhost:3002",
      secure: false,
    });
    expect(accounts).toHaveLength(2);
    expect(primary.universal).toBe(false);
    expect(primary.origin).toBe("http://localhost:3002");
    expect(universal).toMatchObject({ username: "local-admin", origin: null, secure: false });
    expect(universal.universal).toBe(true);
  });

  it("accepts the universal account on loopback origins with any port", () => {
    for (const [origin, host] of [
      ["http://localhost:3000", "localhost:3000"],
      ["http://localhost:3107", "localhost:3107"],
      ["http://localhost:3002", "localhost:3002"],
      ["https://localhost:3002", "localhost:3002"],
      ["http://127.0.0.1:3002", "127.0.0.1:3002"],
      ["https://127.0.0.1:3107", "127.0.0.1:3107"],
    ]) {
      expect(allowedOriginForAccount(origin, universal)).toBe(true);
      expect(allowedRequestOriginForAccount(universal, origin, host)).toBe(true);
    }
  });

  it("rejects the universal account on non-loopback origins", () => {
    for (const origin of [
      "http://evil.example:3000",
      "http://192.168.1.5:3000",
      "https://board.example.edu",
      "http://localhost.evil:3002",
      "http://localhost:3002/",
      "null",
      null,
    ]) {
      expect(allowedOriginForAccount(origin, universal)).toBe(false);
    }
    for (const [origin, host] of [
      ["http://evil.example:3000", "evil.example:3000"],
      ["http://192.168.1.5:3000", "192.168.1.5:3000"],
      ["https://board.example.edu", "board.example.edu"],
      ["http://localhost.evil:3002", "localhost.evil:3002"],
      ["http://localhost:3000", "localhost:3002"],
      ["http://localhost:3002/", "localhost:3002"],
      ["null", "localhost:3000"],
      [null, "localhost:3000"],
      ["http://localhost:3000", null],
    ]) {
      expect(allowedRequestOriginForAccount(universal, origin, host)).toBe(false);
    }
  });

  it("keeps the original account pinned to its configured origin", () => {
    expect(allowedRequestOriginForAccount(primary, "http://localhost:3002", "localhost:3002")).toBe(
      true,
    );
    expect(allowedRequestOriginForAccount(primary, "http://127.0.0.1:3002", "127.0.0.1:3002")).toBe(
      true,
    );
    for (const [origin, host] of [
      ["http://localhost:3000", "localhost:3000"],
      ["http://localhost:3107", "localhost:3107"],
      ["https://localhost:3002", "localhost:3002"],
    ]) {
      expect(allowedOriginForAccount(origin, primary)).toBe(false);
      expect(allowedRequestOriginForAccount(primary, origin, host)).toBe(false);
    }
  });

  it("verifies credentials against the matching username only", async () => {
    expect(await verifyAccountCredentials("admin", primaryPassword, accounts)).toBe(primary);
    expect(await verifyAccountCredentials("local-admin", universalPassword, accounts)).toBe(
      universal,
    );
    expect(await verifyAccountCredentials("admin", universalPassword, accounts)).toBeNull();
    expect(await verifyAccountCredentials("local-admin", primaryPassword, accounts)).toBeNull();
    expect(await verifyAccountCredentials("admin", "wrong", accounts)).toBeNull();
    expect(await verifyAccountCredentials("local-admin", "wrong", accounts)).toBeNull();
  });

  it("fails closed on unknown usernames without revealing them", async () => {
    expect(await verifyAccountCredentials("ghost", universalPassword, accounts)).toBeNull();
    expect(await verifyAccountCredentials("", universalPassword, accounts)).toBeNull();
    expect(await verifyAccountCredentials("local-admin", "", accounts)).toBeNull();
  });

  it("binds sessions per account and rejects cross-account use", () => {
    const primaryToken = createAccountSession(primary);
    const universalToken = createAccountSession(universal);
    expect(verifyAccountSession(primaryToken, accounts)).toBe(primary);
    expect(verifyAccountSession(universalToken, accounts)).toBe(universal);
    expect(verifyAccountSession(primaryToken, [universal])).toBeNull();
    expect(verifyAccountSession(universalToken, [primary])).toBeNull();
    expect(verifyAccountSession("not-a-session", accounts)).toBeNull();
    expect(verifyAccountSession(undefined, accounts)).toBeNull();
  });

  it("rejects sessions with unknown or tampered subjects", () => {
    const [payload, signature] = createAccountSession(universal).split(".");
    const tampered = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
        subject: "ghost",
      }),
    ).toString("base64url");
    expect(verifyAccountSession(`${tampered}.${signature}`, accounts)).toBeNull();
    expect(verifyAccountSession(`${payload}.guest`, accounts)).toBeNull();
  });

  it("keeps primary sessions verifiable by the legacy single-account check", () => {
    const legacy = readAuthConfig(env)!;
    expect(verifySession(createAccountSession(primary, 1000), legacy, 1000)).toBe(true);
  });

  it("fails closed on malformed universal configuration", () => {
    expect(readAdminAccounts({})).toEqual([]);
    const { LOCAL_ADMIN_UNIVERSAL_USERNAME, LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH, ...rest } = env;
    void LOCAL_ADMIN_UNIVERSAL_USERNAME;
    void LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH;
    expect(readAdminAccounts(rest)).toHaveLength(1);
    expect(
      readAdminAccounts({ ...env, LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: "invalid" }),
    ).toHaveLength(1);
    expect(readAdminAccounts({ ...env, LOCAL_ADMIN_UNIVERSAL_USERNAME: "admin" })).toHaveLength(1);
  });

  it("works standalone when only the universal account is configured", () => {
    const universalOnly: AdminAccount[] = readAdminAccounts({
      LOCAL_ADMIN_UNIVERSAL_USERNAME: "local-admin",
      LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: env.LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH,
      LOCAL_ADMIN_SESSION_SECRET: "a".repeat(64),
    });
    expect(universalOnly).toHaveLength(1);
    expect(universalOnly[0].universal).toBe(true);
  });
});
