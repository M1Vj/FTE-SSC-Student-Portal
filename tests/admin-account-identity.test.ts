import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  envSession: true,
  envAccount: { username: "council-admin", email: "first@example.invalid" },
  officer: { id: "officer-one", email: "first@example.invalid", sections: ["dashboard"] },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth/require-admin", () => ({ hasAdminSession: async () => state.envSession }));
vi.mock("@/lib/auth/local-auth", () => ({ readAdminAccounts: () => [state.envAccount] }));
vi.mock("@/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => "disposable-session",
  resolveOfficerSession: async () => state.officer,
}));
import { getAdminAccess } from "../src/server/admin/permissions";

beforeEach(() => {
  state.envSession = true;
  state.envAccount = { username: "council-admin", email: "first@example.invalid" };
  state.officer = { id: "officer-one", email: "first@example.invalid", sections: ["dashboard"] };
});

it("keeps the environment account identity stable when its email changes", async () => {
  const first = await getAdminAccess();
  state.envAccount.email = "changed@example.invalid";
  const changed = await getAdminAccess();
  expect(first.accountId).toBe("env:council-admin");
  expect(changed.accountId).toBe(first.accountId);
});

it("keys officers by their immutable id and separates account realms", async () => {
  const env = await getAdminAccess();
  state.envSession = false;
  const first = await getAdminAccess();
  state.officer.email = "changed@example.invalid";
  expect((await getAdminAccess()).accountId).toBe(first.accountId);
  expect(first.accountId).toBe("officer:officer-one");
  expect(first.accountId).not.toBe(env.accountId);
  state.officer.id = "officer-two";
  expect((await getAdminAccess()).accountId).not.toBe(first.accountId);
});
