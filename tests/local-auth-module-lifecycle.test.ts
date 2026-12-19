import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminAccount } from "../src/lib/auth/local-auth";

vi.mock("server-only", () => ({}));

const account: AdminAccount = {
  username: "module-lifecycle-admin",
  passwordHash: `scrypt$${"b".repeat(32)}$${"c".repeat(128)}`,
  secret: "a".repeat(64),
  origin: "http://localhost:3002",
  secure: false,
  universal: false,
};
const issued = 10_000;

async function loadModuleCopies() {
  vi.resetModules();
  const first = await import("../src/lib/auth/local-auth");
  vi.resetModules();
  const second = await import("../src/lib/auth/local-auth");
  expect(second.createAccountSession).not.toBe(first.createAccountSession);
  return [first, second] as const;
}

afterEach(() => {
  vi.resetModules();
});

describe("local administrator session module lifecycle", () => {
  it.each([0, 1])(
    "Given two module copies, When copy %i revokes a session, Then every copy rejects it",
    async (revokingCopy) => {
      const copies = await loadModuleCopies();
      const token = copies[0].createAccountSession(account, issued);
      for (const copy of copies) {
        expect(copy.verifyAccountSession(token, [account], issued)).toBe(account);
      }

      expect(copies[revokingCopy].revokeAccountSession(token, [account], issued)).toBe(true);
      for (const copy of copies) {
        expect(copy.verifyAccountSession(token, [account], issued)).toBeNull();
      }
      vi.resetModules();
      const reloaded = await import("../src/lib/auth/local-auth");
      expect(reloaded.verifyAccountSession(token, [account], issued)).toBeNull();
    },
  );

  it("Given recorded activity, When another module verifies it, Then the same idle deadline applies", async () => {
    const [first, second] = await loadModuleCopies();
    const token = first.createAccountSession(account, issued);
    const lastSeen = issued + 600;
    first.recordAccountSessionActivity(token, lastSeen);

    vi.resetModules();
    const reloaded = await import("../src/lib/auth/local-auth");
    for (const copy of [first, second, reloaded]) {
      expect(copy.verifyAccountSession(token, [account], issued + first.IDLE_SECONDS)).toBe(
        account,
      );
      expect(copy.verifyAccountSession(token, [account], lastSeen + first.IDLE_SECONDS - 1)).toBe(
        account,
      );
      expect(copy.verifyAccountSession(token, [account], lastSeen + first.IDLE_SECONDS)).toBeNull();
    }
  });

  it("Given activity from multiple copies, When absolute expiry arrives, Then every copy rejects it", async () => {
    const [first, second] = await loadModuleCopies();
    const token = first.createAccountSession(account, issued);
    first.recordAccountSessionActivity(token, issued + first.IDLE_SECONDS - 1);
    expect(second.verifyAccountSession(token, [account], issued + first.SESSION_SECONDS - 2)).toBe(
      account,
    );
    second.recordAccountSessionActivity(token, issued + first.SESSION_SECONDS - 2);

    vi.resetModules();
    const reloaded = await import("../src/lib/auth/local-auth");
    for (const copy of [first, second, reloaded]) {
      expect(copy.verifyAccountSession(token, [account], issued + first.SESSION_SECONDS - 1)).toBe(
        account,
      );
      expect(
        copy.verifyAccountSession(token, [account], issued + first.SESSION_SECONDS),
      ).toBeNull();
    }
  });
});
