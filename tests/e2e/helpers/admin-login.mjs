import { loginPacingIntervalFromHealth, reserveLoginAttempt } from "./login-pacing.mjs";

export const sandboxOrigin = "http://localhost:3002";
const pacedPages = new WeakSet();

export async function installLoginPacing(page, { intervalMs = 13_000 } = {}) {
  if (pacedPages.has(page)) return;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.origin === sandboxOrigin &&
      request.method() === "POST" &&
      ["/", "/access"].includes(url.pathname)
    ) {
      await reserveLoginAttempt(process.env.LOCAL_AUTH_TEST_RATE_STATE, { intervalMs });
    }
    await route.fallback();
  });
  pacedPages.add(page);
}

export async function readVerifiedSandboxHealth(base = sandboxOrigin) {
  if (base !== sandboxOrigin) throw new Error("Browser tests require localhost:3002.");
  const response = await fetch(`${base}/api/health`, {
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const health = await response.json();
  if (
    !response.ok ||
    health?.service !== "fte-ssc-board" ||
    health.supabaseConfigured !== false ||
    health.adminMode !== "sandbox" ||
    health.adminWriteReason !== "no_supabase" ||
    health.settingsSource !== "fixture" ||
    health.e2eClearanceIsolated !== true
  ) {
    throw new Error(
      "Browser tests require a verified Supabase-free fixture sandbox with clearance isolation.",
    );
  }
  return health;
}

export async function assertSandbox(base = sandboxOrigin) {
  await readVerifiedSandboxHealth(base);
}

export async function adminLogin(page, base = sandboxOrigin, { tours = false } = {}) {
  const health = await readVerifiedSandboxHealth(base);
  await installLoginPacing(page, { intervalMs: loginPacingIntervalFromHealth(health) });
  const username = process.env.LOCAL_AUTH_TEST_USERNAME;
  const password = process.env.LOCAL_AUTH_TEST_PASSWORD;
  if (!username || !password) throw new Error("Disposable browser-test credentials are missing.");
  await page.addInitScript((enabled) => {
    if (localStorage.getItem("fte-admin-tours-off") === null)
      localStorage.setItem("fte-admin-tours-off", enabled ? "0" : "1");
  }, tours);
  await page.goto(`${base}/access`);
  const isLandingUrl = (url) =>
    url.origin === base && (url.pathname === "/" || url.pathname.startsWith("/admin"));
  const landingTimeout = 20_000;
  const deadline = performance.now() + landingTimeout;
  try {
    await page.waitForURL(isLandingUrl, { timeout: landingTimeout });
  } catch (error) {
    // Hydration can redirect /access while Playwright is waiting for the navigation.
    if (
      !(error instanceof Error) ||
      !error.message.includes("net::ERR_ABORTED; maybe frame was detached?")
    ) {
      throw error;
    }
    const remaining = Math.floor(deadline - performance.now());
    if (remaining < 1) throw error;
    await page.waitForURL(isLandingUrl, { timeout: remaining });
  }
  if (new URL(page.url()).pathname.startsWith("/admin")) return true;
  const form = page.locator("dialog[open] form");
  await form.locator('input[autocomplete="username"]').fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  try {
    await form.getByRole("button", { name: "Sign in", exact: true }).click({ timeout: 20_000 });
    await page.waitForURL((url) => url.origin === base && url.pathname.startsWith("/admin"), {
      timeout: 20_000,
      waitUntil: "domcontentloaded",
    });
  } catch (error) {
    if (["/", "/access"].includes(new URL(page.url()).pathname)) {
      throw new Error("Admin sign-in did not reach the Admin page. See the original error.", {
        cause: error,
      });
    }
    throw error;
  }
  return true;
}
