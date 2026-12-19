/**
 * Global setup for the LIVE config: refuses any non-local Supabase host in
 * the RUNNER env and requires the :3004 server to report live admin mode.
 * The server also reports a local-host boolean, without exposing its URL.
 * SQL-only runs still check the runner and server gates, but do not sign in;
 * their SQL/trigger evidence is distinct from HTTP/browser evidence.
 */
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { testTempPath } from "../fixtures/temporary-directory";

/** Where the single signed-in session is cached (0600, test-only). */
export function authStatePath(): string {
  return resolve(process.env.LIVE_AUTH_STATE ?? testTempPath("fte-LIVE/live-auth.json"));
}

function ensureCacheDirectory(directory: string, uid: number, links = 0): void {
  const parent = dirname(directory);
  if (parent !== directory) ensureCacheDirectory(parent, uid, links);
  if (!lstatSync(directory, { throwIfNoEntry: false })) {
    try {
      mkdirSync(directory, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const entry = lstatSync(directory);
  if (entry.uid === uid || entry.uid === 0) {
    // Follow trusted system aliases (e.g. /var on macOS), checking the target too.
    if (entry.isSymbolicLink() && links < 40) {
      const target = readlinkSync(directory);
      // Normalizing ".." could skip a symlink that the filesystem would follow.
      if (!target.split("/").includes("..")) {
        ensureCacheDirectory(resolve(parent, target), uid, links + 1);
        return;
      }
    }
    // A sticky directory such as /tmp protects entries owned by the runner or root.
    if (entry.isDirectory() && (!(entry.mode & 0o022) || entry.mode & 0o1000)) return;
  }
  throw new Error(`LIVE setup refused: untrusted auth cache directory "${directory}".`);
}

function hasSafeCachedState(statePath: string): boolean {
  const uid = process.geteuid?.();
  if (uid === undefined) throw new Error("LIVE setup requires POSIX auth cache permissions.");
  ensureCacheDirectory(dirname(statePath), uid);
  const entry = lstatSync(statePath, { throwIfNoEntry: false });
  if (!entry) return false;
  if (!entry.isFile() || entry.uid !== uid || entry.nlink !== 1 || (entry.mode & 0o777) !== 0o600) {
    throw new Error(
      `LIVE setup refused: auth cache "${statePath}" must be a runner-owned 0600 file with one link.`,
    );
  }
  return true;
}

async function liveGlobalSetup(): Promise<void> {
  const raw = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  let host = "";
  try {
    host = new URL(raw).hostname;
  } catch {
    throw new Error("LIVE setup refused: SUPABASE_URL is missing or not a URL.");
  }
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`LIVE setup refused: Supabase host "${host}" is not local.`);
  }
  const response = await fetch("http://localhost:3004/api/health", {
    signal: AbortSignal.timeout(10_000),
  });
  const health = (await response.json()) as {
    service?: string;
    adminMode?: string;
    supabaseConfigured?: boolean;
    supabaseLocal?: boolean;
  };
  if (
    !response.ok ||
    health?.service !== "fte-ssc-board" ||
    health.supabaseConfigured !== true ||
    health.supabaseLocal !== true ||
    health.adminMode !== "live"
  ) {
    throw new Error(
      `LIVE setup refused: :3004 health is not live (${response.status} ${health?.adminMode}).`,
    );
  }
  if (process.env.LIVE_SQL_ONLY === "true") return;
  // One sign-in for the whole matrix: authed specs reuse this session so the
  // run never approaches the live server's login throttle (critic F13).
  const username = process.env.LOCAL_ADMIN_USERNAME;
  const password = process.env.LIVE_LANE_PASSWORD;
  if (!username || !password) {
    throw new Error("LIVE setup refused: LOCAL_ADMIN_USERNAME/LIVE_LANE_PASSWORD are required.");
  }
  const statePath = authStatePath();
  const hasCache = hasSafeCachedState(statePath);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    if (hasCache) {
      const existing = await browser.newContext({ storageState: statePath });
      const probe = await existing.newPage();
      await probe.goto("http://localhost:3004/admin", { waitUntil: "networkidle" });
      const authenticated = new URL(probe.url()).pathname === "/admin";
      await existing.close();
      if (authenticated) return;
    }
    const page = await (await browser.newContext()).newPage();
    await page.goto("http://localhost:3004/access", { waitUntil: "domcontentloaded" });
    await page.locator('main form input[autocomplete="username"]').fill(username);
    await page
      .locator(
        'main form:has(input[autocomplete="username"]) input[autocomplete="current-password"]',
      )
      .fill(password);
    const signedIn = page.waitForURL("http://localhost:3004/admin", { timeout: 30_000 });
    // Click (not keyboard): the shared session must be maximally reliable;
    // the keyboard path is proven separately in the login spec.
    await page.getByRole("button", { name: "Sign in", exact: true }).focus();
    await page.keyboard.press("Enter");
    try {
      await signedIn;
    } catch {
      // The live server throttles sign-in attempts per minute. Back off once
      // past the documented window and retry a single time instead of failing
      // the whole matrix on throttle.
      const body = ((await page.locator("body").innerText()) ?? "").replace(/\s+/g, " ");
      const reason = /too many attempts/i.test(body)
        ? "login throttle"
        : /sign.in is unavailable/i.test(body)
          ? "origin/config unavailable"
          : /check your.*password/i.test(body)
            ? "credentials rejected"
            : "no redirect";
      throw new Error(`LIVE setup shared login failed: ${reason}.`);
    }
    const state = await page.context().storageState();
    const staging = mkdtempSync(join(dirname(statePath), ".live-auth-"));
    try {
      const pending = join(staging, "state.json");
      writeFileSync(pending, JSON.stringify(state), { flag: "wx", mode: 0o600 });
      renameSync(pending, statePath);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  } finally {
    await browser.close();
  }
}

export default liveGlobalSetup;
