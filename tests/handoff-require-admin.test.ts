import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  allowedOriginForAccount: vi.fn(),
  cookies: vi.fn(),
  headers: vi.fn(),
  readAdminAccounts: vi.fn(),
  redirect: vi.fn(),
  verifyAccountSession: vi.fn(),
  sessionCookie: "fte-local-admin",
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies, headers: mocks.headers }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: async () => mocks.readAdminAccounts(),
}));
vi.mock("../src/lib/auth/local-auth", () => ({
  allowedOriginForAccount: mocks.allowedOriginForAccount,
  readAdminAccounts: mocks.readAdminAccounts,
  reportUnavailableAdminConfig: vi.fn(),
  recordAccountSessionActivity: vi.fn(),
  SESSION_COOKIE: mocks.sessionCookie,
  sessionCookieName: () => mocks.sessionCookie,
  verifyAccountSession: mocks.verifyAccountSession,
}));

import { requireAdmin } from "../src/lib/auth/require-admin";

const account = {
  username: "admin",
  passwordHash: `scrypt$${"1".repeat(32)}$${"2".repeat(128)}`,
  secret: "a".repeat(64),
  origin: "http://localhost:3002",
  secure: false,
  universal: false,
};
const accounts = [account];

type EnforcementCase = {
  environment: "development" | "production";
  enforceEnvironment: "false" | "true";
  enforceHeader: "false" | "true";
};

const enforcementCases: EnforcementCase[] = ["development", "production"].flatMap((environment) =>
  (["false", "true"] as const).flatMap((enforceEnvironment) =>
    (["false", "true"] as const).map((enforceHeader) => ({
      environment: environment as EnforcementCase["environment"],
      enforceEnvironment,
      enforceHeader,
    })),
  ),
);

let sessionCookie: string | undefined;

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("ENFORCE_LOCAL_ADMIN", "false");
  sessionCookie = undefined;

  mocks.allowedOriginForAccount.mockReturnValue(true);
  mocks.cookies.mockImplementation(async () => ({
    get: (name: string) =>
      name === mocks.sessionCookie && sessionCookie !== undefined
        ? { name, value: sessionCookie }
        : undefined,
  }));
  mocks.headers.mockResolvedValue(
    new Headers({ host: "localhost:3002", "x-fte-auth-enforce": "false" }),
  );
  mocks.readAdminAccounts.mockReturnValue(accounts);
  mocks.redirect.mockImplementation((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  });
  mocks.verifyAccountSession.mockReturnValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("requireAdmin", () => {
  it("redirects anonymous development requests when both enforcement toggles are off", async () => {
    sessionCookie = undefined;

    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT:/access");
    expect(mocks.redirect).toHaveBeenCalledWith("/access");
  });

  it("redirects when authentication configuration is absent", async () => {
    mocks.readAdminAccounts.mockReturnValue([]);

    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT:/access");
    expect(mocks.verifyAccountSession).not.toHaveBeenCalled();
  });

  it.each(enforcementCases)(
    "redirects with an invalid or tampered cookie in $environment (env=$enforceEnvironment, header=$enforceHeader)",
    async ({ environment, enforceEnvironment, enforceHeader }) => {
      vi.stubEnv("NODE_ENV", environment);
      vi.stubEnv("ENFORCE_LOCAL_ADMIN", enforceEnvironment);
      sessionCookie = "tampered-session";
      mocks.headers.mockResolvedValue(
        new Headers({
          host: environment === "production" ? "board.example" : "localhost:3002",
          "x-fte-auth-enforce": enforceHeader,
        }),
      );

      await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT:/access");
      expect(mocks.verifyAccountSession).toHaveBeenCalledWith(sessionCookie, accounts);
      expect(mocks.redirect).toHaveBeenCalledWith("/access");
    },
  );

  it.each(enforcementCases)(
    "allows a valid session in $environment (env=$enforceEnvironment, header=$enforceHeader)",
    async ({ environment, enforceEnvironment, enforceHeader }) => {
      vi.stubEnv("NODE_ENV", environment);
      vi.stubEnv("ENFORCE_LOCAL_ADMIN", enforceEnvironment);
      sessionCookie = "valid-session";
      mocks.headers.mockResolvedValue(
        new Headers({
          host: environment === "production" ? "board.example" : "localhost:3002",
          "x-fte-auth-enforce": enforceHeader,
        }),
      );
      mocks.verifyAccountSession.mockReturnValue(account);

      await expect(requireAdmin()).resolves.toBeUndefined();
      expect(mocks.verifyAccountSession).toHaveBeenCalledWith(sessionCookie, accounts);
      expect(mocks.redirect).not.toHaveBeenCalled();
    },
  );
});
