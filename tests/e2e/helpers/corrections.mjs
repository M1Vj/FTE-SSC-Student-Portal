import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readVerifiedSandboxHealth, sandboxOrigin } from "./admin-login.mjs";

// The corrections flag is one global sandbox setting shared by every lane's e2e run.
// Holders are reference-counted across processes: the first holder records the original
// value and enables corrections, and only the last holder restores it.
const coordDir =
  process.env.FTE_CORRECTIONS_COORD_DIR ?? join(tmpdir(), "fte-orc/corrections-coord");
const holdersDir = `${coordDir}/holders`;
const mutexDir = `${coordDir}/mutex`;
const previousFile = `${coordDir}/previous`;
const MUTEX_STALE_MS = 120_000;

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function withMutex(fn) {
  await mkdir(coordDir, { recursive: true });
  const started = Date.now();
  for (;;) {
    try {
      await mkdir(mutexDir);
      await writeFile(`${mutexDir}/owner`, JSON.stringify({ pid: process.pid, at: Date.now() }));
      break;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      let owner = null;
      owner = await readFile(`${mutexDir}/owner`, "utf8")
        .then((text) => JSON.parse(text))
        .catch(() => null);
      const stale =
        (owner && (!pidAlive(owner.pid) || Date.now() - owner.at > MUTEX_STALE_MS)) ||
        (!owner && Date.now() - started > 5_000);
      if (stale) {
        await rm(mutexDir, { recursive: true, force: true });
        continue;
      }
      if (Date.now() - started > 10 * 60_000)
        throw new Error("Timed out waiting for the corrections coordination lock.");
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  try {
    return await fn();
  } finally {
    await rm(mutexDir, { recursive: true, force: true });
  }
}

async function liveHolders() {
  await mkdir(holdersDir, { recursive: true });
  const names = await readdir(holdersDir);
  const live = [];
  for (const name of names) {
    const pid = Number(name.split("-")[0]);
    if (Number.isInteger(pid) && pidAlive(pid)) live.push(name);
    else await rm(`${holdersDir}/${name}`, { force: true });
  }
  return live;
}

const settingsUrl = `${sandboxOrigin}/admin/settings`;
const controlSelector = '[data-testid="infra-corrections-test-control"]';

export function assertCorrectionsSandboxHealth(health) {
  if (
    !health ||
    health.service !== "fte-ssc-board" ||
    health.supabaseConfigured !== false ||
    health.adminMode !== "sandbox" ||
    health.adminWriteReason !== "no_supabase" ||
    health.settingsSource !== "fixture" ||
    !Number.isInteger(health.e2eLoginLimit) ||
    health.e2eLoginLimit < 5 ||
    health.e2eLoginLimit > 1000
  ) {
    throw new Error("Corrections helper requires the verified development e2e sandbox.");
  }
  return health;
}

async function readCorrectionsSetting(page) {
  const control = page
    .getByRole("main", { name: "Settings", exact: true })
    .locator(controlSelector);
  await control.waitFor({ state: "attached", timeout: 15_000 });
  const value = await control.getAttribute("data-allow-corrections");
  if (value !== "true" && value !== "false") {
    throw new Error("The authenticated settings page did not expose the corrections test control.");
  }
  return { control, value };
}

async function setCorrectionsSetting(page, target) {
  const targetValue = String(target);
  const { control, value } = await readCorrectionsSetting(page);
  if (value === targetValue) return;

  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.request().method() === "POST" &&
        new URL(candidate.url()).pathname === "/admin/settings",
      { timeout: 15_000 },
    ),
    control.evaluate((form, nextValue) => {
      const field = form.querySelector('input[name="allowCorrections"]');
      if (!(form instanceof HTMLFormElement) || !(field instanceof HTMLInputElement)) {
        throw new Error("The corrections test form is incomplete.");
      }
      field.value = nextValue;
      form.requestSubmit();
    }, targetValue),
  ]);
  if (!response.ok()) throw new Error("The guarded corrections settings action failed.");

  await page.waitForFunction(
    ({ selector, expected }) =>
      Array.from(document.querySelectorAll(selector)).some((control) => {
        const main = control.closest("main");
        return (
          main &&
          main.getClientRects().length > 0 &&
          control.getAttribute("data-allow-corrections") === expected
        );
      }),
    { selector: controlSelector, expected: targetValue },
    { timeout: 15_000 },
  );
}

export async function withCorrections(page, fn) {
  if (typeof fn !== "function") throw new TypeError("withCorrections requires a callback.");
  const originalUrl = page.url();
  const parsedUrl = new URL(originalUrl);
  if (parsedUrl.origin !== sandboxOrigin || !parsedUrl.pathname.startsWith("/admin")) {
    throw new Error("withCorrections requires an authenticated admin page in the sandbox.");
  }

  const health = await readVerifiedSandboxHealth(sandboxOrigin);
  assertCorrectionsSandboxHealth(health);
  const holder = `${process.pid}-${randomUUID()}`;
  let entered = false;
  try {
    await withMutex(async () => {
      const others = await liveHolders();
      await page.goto(settingsUrl);
      const current = (await readCorrectionsSetting(page)).value;
      if (others.length === 0) await writeFile(previousFile, current);
      if (current !== "true") await setCorrectionsSetting(page, true);
      await writeFile(`${holdersDir}/${holder}`, String(Date.now()));
      entered = true;
    });
    await page.goto(originalUrl);
    return await fn();
  } finally {
    try {
      if (entered) {
        await withMutex(async () => {
          await rm(`${holdersDir}/${holder}`, { force: true });
          const remaining = await liveHolders();
          if (remaining.length > 0) return;
          const previous = await readFile(previousFile, "utf8")
            .then((text) => text.trim())
            .catch(() => null);
          if (previous === "true" || previous === "false") {
            await page.goto(settingsUrl);
            const current = (await readCorrectionsSetting(page)).value;
            if (current !== previous) await setCorrectionsSetting(page, previous === "true");
          }
          await rm(previousFile, { force: true });
        });
      }
    } finally {
      await page.goto(originalUrl);
    }
  }
}
