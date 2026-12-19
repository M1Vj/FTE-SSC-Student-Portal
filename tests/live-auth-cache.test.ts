import {
  chmodSync,
  linkSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import liveGlobalSetup from "./e2e-live/live-global-setup";
import { withTemporaryDirectory } from "./fixtures/temporary-directory";

const ambientParents = vi.hoisted(() => new Set<string>());

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    lstatSync: new Proxy(fs.lstatSync, {
      apply(target, receiver, args) {
        if (!ambientParents.has(args[0])) return Reflect.apply(target, receiver, args);
        const entry = fs.lstatSync(args[0]);
        entry.uid = 0;
        entry.mode &= ~0o022;
        return entry;
      },
    }),
  };
});

async function withCacheFixture(work: (directory: string) => Promise<void>) {
  await withTemporaryDirectory(async (temporary) => {
    const directory = realpathSync(temporary);
    // Normalize only the host-provided ancestry. The fixture itself and
    // everything inside it use real ownership, modes, links and file I/O.
    for (let parent = dirname(directory); ; parent = dirname(parent)) {
      ambientParents.add(parent);
      if (parent === dirname(parent)) break;
    }
    await work(directory);
  });
}

vi.mock("@playwright/test", () => ({ chromium: { launch: vi.fn() } }));

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "http://localhost:54321");
  vi.stubEnv("LIVE_SQL_ONLY", "false");
  vi.stubEnv("LOCAL_ADMIN_USERNAME", "fixture");
  vi.stubEnv("LIVE_LANE_PASSWORD", "fixture");
  vi.stubGlobal("fetch", async () =>
    Response.json({
      service: "fte-ssc-board",
      adminMode: "live",
      supabaseConfigured: true,
      supabaseLocal: true,
    }),
  );
});

afterEach(() => {
  ambientParents.clear();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("saves a private session and reuses it without signing in again", async () => {
  await withCacheFixture(async (directory) => {
    const cache = join(directory, "cache");
    const statePath = join(cache, "state.json");
    vi.stubEnv("LIVE_AUTH_STATE", statePath);
    const state = { cookies: [{ name: "session", value: "fixture" }], origins: [] };
    const storageState = vi.fn(async () => state);
    const page = {
      context: () => ({ storageState }),
      goto: vi.fn(),
      locator: () => ({ fill: vi.fn() }),
      getByRole: () => ({ focus: vi.fn() }),
      keyboard: { press: vi.fn() },
      waitForURL: vi.fn(async () => {}),
      url: () => "http://localhost:3004/admin",
    };
    const newContext = vi.fn(async () => ({ newPage: async () => page, close: vi.fn() }));
    vi.mocked(chromium.launch).mockResolvedValue({ newContext, close: vi.fn() } as never);

    await liveGlobalSetup();
    expect(statSync(cache).mode & 0o777).toBe(0o700);
    expect(statSync(statePath).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(statePath, "utf8"))).toEqual(state);

    await liveGlobalSetup();
    expect(newContext.mock.calls).toEqual([[], [{ storageState: statePath }]]);
    expect(storageState).toHaveBeenCalledExactlyOnceWith();
  });
});

test.each(["directory", "symbolic link", "hard link", "public file"])(
  "refuses an unsafe cache %s before launching the browser",
  async (kind) => {
    await withCacheFixture(async (directory) => {
      const cache = join(directory, "cache");
      const statePath = join(cache, "state.json");
      const fixture = join(directory, "fixture.json");
      vi.stubEnv("LIVE_AUTH_STATE", statePath);
      mkdirSync(cache, { mode: 0o700 });
      writeFileSync(fixture, "fixture", { mode: 0o600 });

      if (kind === "directory") chmodSync(cache, 0o777);
      else if (kind === "symbolic link") symlinkSync(fixture, statePath);
      else if (kind === "hard link") linkSync(fixture, statePath);
      else {
        writeFileSync(statePath, "fixture");
        chmodSync(statePath, 0o644);
      }

      const message =
        kind === "directory"
          ? `LIVE setup refused: untrusted auth cache directory "${cache}".`
          : `LIVE setup refused: auth cache "${statePath}" must be a runner-owned 0600 file with one link.`;
      await expect(liveGlobalSetup()).rejects.toThrow(new Error(message));
      expect(chromium.launch).not.toHaveBeenCalled();
      expect(readFileSync(fixture, "utf8")).toBe("fixture");
    });
  },
);

test("refuses an untrusted cache ancestor even when its child is private", async () => {
  await withCacheFixture(async (directory) => {
    const ancestor = join(directory, "controller-workspace");
    const cache = join(ancestor, "cache");
    const statePath = join(cache, "state.json");
    mkdirSync(ancestor, { mode: 0o700 });
    chmodSync(ancestor, 0o770);
    mkdirSync(cache, { mode: 0o700 });
    vi.stubEnv("LIVE_AUTH_STATE", statePath);

    await expect(liveGlobalSetup()).rejects.toThrow(
      new Error(`LIVE setup refused: untrusted auth cache directory "${ancestor}".`),
    );
    expect(chromium.launch).not.toHaveBeenCalled();
    expect(readdirSync(cache)).toEqual([]);
  });
});
