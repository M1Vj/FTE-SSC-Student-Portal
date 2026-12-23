import { scryptSync } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { verifyAccountSession, type AdminAccount } from "../src/lib/auth/local-auth";

const state = vi.hoisted(() => ({
  host: "board.example",
  origin: "https://board.example",
  resolve: vi.fn(),
  sets: [] as { name: string; value: string; options: Record<string, unknown> }[],
  recordSignIn: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: state.host, origin: state.origin }),
  cookies: async () => ({
    get: () => undefined,
    set: (name: string, value: string, options: Record<string, unknown>) =>
      state.sets.push({ name, value, options }),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/server/admin/primary-accounts", () => ({ resolvePrimaryAccounts: state.resolve }));
vi.mock("@/server/admin/admin-accounts", () => ({
  clearOfficerLoginFailures: vi.fn(),
  isOfficerLoginLocked: () => false,
  recordOfficerFailedLogin: vi.fn(),
  recordOfficerSignIn: state.recordSignIn,
  verifyOfficerCredentials: async () => ({ id: "synthetic-officer", sessionEpoch: 3 }),
}));

const password = "synthetic-login-password";
const salt = "b".repeat(32);
const hash = `scrypt$${salt}$${scryptSync(password, Buffer.from(salt, "hex"), 64).toString("hex")}`;
const account = (origin: string): AdminAccount => ({
  username: "primary-test",
  email: "primary@example.edu",
  passwordHash: hash,
  secret: "a".repeat(64),
  origin,
  sessionEpoch: "1",
  secure: origin.startsWith("https://"),
  universal: false,
});
function form(identifier = "primary-test") {
  const data = new FormData();
  data.set("username", identifier);
  data.set("password", password);
  return data;
}

beforeEach(() => {
  state.host = "board.example";
  state.origin = "https://board.example";
  state.sets.length = 0;
  state.resolve.mockReset().mockImplementation(async (origin: string) => [account(origin)]);
  state.recordSignIn.mockReset().mockResolvedValue(undefined);
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "a".repeat(64));
});
afterEach(() => vi.unstubAllEnvs());

it("Given valid primary credentials, Then issues a host-only origin-bound cookie and redirects", async () => {
  const { login } = await import("../app/(site)/(public)/access/actions");
  await expect(login("", form())).rejects.toThrow("redirect:/admin");
  const issued = state.sets.find((set) => set.value);
  expect(issued).toMatchObject({
    name: "__Host-fte-local-admin",
    options: { httpOnly: true, sameSite: "strict", secure: true, path: "/" },
  });
  expect(issued?.options).not.toHaveProperty("domain");
  expect(verifyAccountSession(issued?.value, [account(state.origin)])?.username).toBe(
    "primary-test",
  );
  expect(verifyAccountSession(issued?.value, [account("https://other.example")])).toBeNull();
});

it("Given foreign origin, Then rejects before primary lookup or cookie issuance", async () => {
  state.origin = "https://foreign.example";
  const { login } = await import("../app/(site)/(public)/access/actions");
  expect(await login("", form())).toBe("Sign-in is unavailable on this address.");
  expect(state.resolve).not.toHaveBeenCalled();
  expect(state.sets).toEqual([]);
});

it("Given no hosted accounts, Then refuses sign-in without env or officer fallback", async () => {
  state.resolve.mockResolvedValue([]);
  const { login } = await import("../app/(site)/(public)/access/actions");
  expect(await login("", form())).toBe("Sign-in is unavailable on this address.");
  expect(state.sets).toEqual([]);
});

it("Given officer credentials on loopback, Then preserves sign-in audit and selects the plain cookie", async () => {
  state.host = "localhost:3002";
  state.origin = "http://localhost:3002";
  const { login } = await import("../app/(site)/(public)/access/actions");
  await expect(login("", form("officer@example.edu"))).rejects.toThrow("redirect:/admin");
  expect(state.recordSignIn).toHaveBeenCalledWith("synthetic-officer");
  expect(state.sets.find((set) => set.value)).toMatchObject({
    name: "fte-local-admin",
    options: { secure: false, httpOnly: true, sameSite: "strict", path: "/" },
  });
});
