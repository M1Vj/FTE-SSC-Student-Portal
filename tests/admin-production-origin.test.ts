import { afterEach, describe, expect, it, vi } from "vitest";
import {
  allowedOrigin,
  allowedOriginForAccount,
  allowedRequestOriginForAccount,
  readAdminAccounts,
  readAuthConfig,
  type AdminAccount,
} from "../src/lib/auth/local-auth";

const credentials = {
  LOCAL_ADMIN_USERNAME: "test-admin",
  LOCAL_ADMIN_PASSWORD_HASH: `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`,
  LOCAL_ADMIN_SESSION_SECRET: "c".repeat(64),
};
const universal: AdminAccount = {
  username: "test-admin",
  passwordHash: credentials.LOCAL_ADMIN_PASSWORD_HASH,
  secret: credentials.LOCAL_ADMIN_SESSION_SECRET,
  origin: null,
  secure: false,
  universal: true,
};

afterEach(() => vi.unstubAllEnvs());

describe("production admin origins", () => {
  it.each(["http://localhost:3002", "https://localhost:3002", "http://board.example.invalid"])(
    "refuses unsafe production origin %s even when it is canonical",
    (origin) => {
      expect(
        readAuthConfig({
          ...credentials,
          NODE_ENV: "production",
          LOCAL_ADMIN_ORIGIN: origin,
          NEXT_PUBLIC_SITE_URL: origin,
        }),
      ).toBeNull();
    },
  );

  it("accepts a pinned HTTPS production site", () => {
    expect(
      readAuthConfig({
        ...credentials,
        NODE_ENV: "production",
        LOCAL_ADMIN_ORIGIN: "https://board.example.invalid",
        NEXT_PUBLIC_SITE_URL: "https://board.example.invalid",
      })?.secure,
    ).toBe(true);
  });

  it.each([
    "[::1]",
    "[::]",
    "[::ffff:7f00:1]",
    "[::ffff:0:0]",
    "127.0.0.2",
    "0.0.0.0",
    "localhost.",
    "app.localhost",
  ])("rejects local production hostname %s", (hostname) => {
    const origin = `https://${hostname}:3002`;
    expect(
      readAuthConfig({
        ...credentials,
        NODE_ENV: "production",
        LOCAL_ADMIN_ORIGIN: origin,
        NEXT_PUBLIC_SITE_URL: origin,
      }),
    ).toBeNull();
    vi.stubEnv("NODE_ENV", "production");
    expect(allowedOrigin(origin, { ...universal, origin })).toBe(false);
  });

  it("rejects mismatched canonical sites and request hosts", () => {
    vi.stubEnv("NODE_ENV", "production");
    const origin = "https://board.example.invalid";
    expect(
      readAuthConfig({
        ...credentials,
        NODE_ENV: "production",
        LOCAL_ADMIN_ORIGIN: origin,
        NEXT_PUBLIC_SITE_URL: "https://other.example.invalid",
      }),
    ).toBeNull();
    const [account] = readAdminAccounts({
      ...credentials,
      NODE_ENV: "production",
      LOCAL_ADMIN_ORIGIN: origin,
      NEXT_PUBLIC_SITE_URL: origin,
    });
    expect(account).toBeDefined();
    expect(allowedRequestOriginForAccount(account!, origin, "board.example.invalid")).toBe(true);
    expect(allowedRequestOriginForAccount(account!, origin, "other.example.invalid")).toBe(false);
    expect(
      allowedRequestOriginForAccount(
        account!,
        "http://board.example.invalid",
        "board.example.invalid",
      ),
    ).toBe(false);
  });

  it("does not configure an any-port loopback account in production", () => {
    expect(
      readAdminAccounts({
        NODE_ENV: "production",
        LOCAL_ADMIN_UNIVERSAL_USERNAME: "test-admin",
        LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: credentials.LOCAL_ADMIN_PASSWORD_HASH,
        LOCAL_ADMIN_SESSION_SECRET: credentials.LOCAL_ADMIN_SESSION_SECRET,
      }),
    ).toEqual([]);
  });

  it("rejects loopback requests from already-constructed accounts in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(allowedOriginForAccount("http://localhost:3002", universal)).toBe(false);
    expect(
      allowedRequestOriginForAccount(universal, "http://localhost:3002", "localhost:3002"),
    ).toBe(false);
    expect(
      allowedOrigin("http://localhost:3002", { ...universal, origin: "http://localhost:3002" }),
    ).toBe(false);
  });
});
