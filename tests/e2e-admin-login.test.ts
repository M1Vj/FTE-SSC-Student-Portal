import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminLogin, sandboxOrigin } from "./e2e/helpers/admin-login.mjs";

beforeEach(() => {
  vi.stubEnv("LOCAL_AUTH_TEST_USERNAME", "mock-admin");
  vi.stubEnv("LOCAL_AUTH_TEST_PASSWORD", "mock-password");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        service: "fte-ssc-board",
        supabaseConfigured: false,
        adminMode: "sandbox",
        adminWriteReason: "no_supabase",
        settingsSource: "fixture",
        e2eClearanceIsolated: true,
      }),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("admin login landing redirect", () => {
  const abort = new Error("page.waitForURL: net::ERR_ABORTED; maybe frame was detached?");

  function landingPage(firstError: Error, elapsed: number) {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    return {
      route: async () => {},
      addInitScript: async () => {},
      goto: async () => {},
      url: () => `${sandboxOrigin}/admin`,
      waitForURL: vi
        .fn<(match: (url: URL) => boolean, options: { timeout: number }) => Promise<void>>()
        .mockImplementationOnce(async () => {
          now = elapsed;
          throw firstError;
        }),
    };
  }

  it("retries the landing wait with the same predicate and the remaining time", async () => {
    const page = landingPage(abort, 7_000);
    page.waitForURL.mockResolvedValueOnce(undefined);

    await expect(adminLogin(page as never)).resolves.toBe(true);
    const predicate = page.waitForURL.mock.calls[0][0];
    expect(predicate(new URL(`${sandboxOrigin}/`))).toBe(true);
    expect(predicate(new URL(`${sandboxOrigin}/admin`))).toBe(true);
    expect(predicate(new URL(`${sandboxOrigin}/access`))).toBe(false);
    expect(predicate(new URL("https://example.invalid/admin"))).toBe(false);
    expect(page.waitForURL).toHaveBeenCalledTimes(2);
    expect(page.waitForURL).toHaveBeenNthCalledWith(2, predicate, { timeout: 13_000 });
  });

  it.each([
    { reason: "a different abort message", error: new Error("net::ERR_ABORTED"), elapsed: 0 },
    { reason: "an exhausted timeout", error: abort, elapsed: 20_000 },
  ])("propagates the first error after $reason", async ({ error, elapsed }) => {
    const page = landingPage(error, elapsed);

    await expect(adminLogin(page as never)).rejects.toBe(error);
    expect(page.waitForURL).toHaveBeenCalledTimes(1);
  });

  it("propagates a second abort", async () => {
    const page = landingPage(abort, 1);
    const secondAbort = new Error(abort.message);
    page.waitForURL.mockRejectedValueOnce(secondAbort);

    await expect(adminLogin(page as never)).rejects.toBe(secondAbort);
    expect(page.waitForURL).toHaveBeenCalledTimes(2);
  });
});

function failingPage(failureAt: "click" | "waitForURL", finalPath: string, originalError: Error) {
  let currentUrl = `${sandboxOrigin}/access`;
  let waits = 0;
  const fail = async () => {
    currentUrl = `${sandboxOrigin}${finalPath}`;
    throw originalError;
  };
  const form = {
    locator: () => ({ fill: async () => {} }),
    getByLabel: () => ({ fill: async () => {} }),
    getByRole: () => ({ click: failureAt === "click" ? fail : async () => {} }),
  };
  return {
    route: async () => {},
    addInitScript: async () => {},
    goto: async () => {},
    url: () => currentUrl,
    locator: () => form,
    waitForURL: async () => {
      if (waits++ === 0) {
        currentUrl = `${sandboxOrigin}/`;
        return;
      }
      await fail();
    },
  };
}

describe("admin login failure diagnostics", () => {
  for (const failureAt of ["click", "waitForURL"] as const) {
    it.each(["/access", "/"])(
      `preserves the ${failureAt} error as the cause on %s`,
      async (path) => {
        const originalError = new Error(`Synthetic ${failureAt} failure`);
        const page = failingPage(failureAt, path, originalError);

        const error: unknown = await adminLogin(page as never).catch((error: unknown) => error);
        expect(error).toBeInstanceOf(Error);
        if (!(error instanceof Error)) throw new Error("Expected an admin login failure");
        expect(error).not.toBe(originalError);
        expect(error.message).toMatch(/did not reach the Admin page/);
        expect(error.message).not.toMatch(/stale sandbox|stop that server|not accepted/i);
        expect(error.cause).toBe(originalError);
      },
    );

    it(`rethrows the original ${failureAt} error away from /access`, async () => {
      const originalError = new Error(`Synthetic ${failureAt} failure`);
      const page = failingPage(failureAt, "/sign-in-error", originalError);

      await expect(adminLogin(page as never)).rejects.toBe(originalError);
    });
  }
});
