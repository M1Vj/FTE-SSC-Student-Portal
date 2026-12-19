import { defineConfig, devices } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Native PDF/extension coverage needs the full browser, including in headless CI.
const browserChannel = { channel: process.env.CI ? ("chromium" as const) : ("chrome" as const) };
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
if (baseURL !== "http://localhost:3002") {
  throw new Error("Playwright may only target the isolated admin sandbox on localhost:3002.");
}
process.env.LOCAL_AUTH_TEST_USERNAME ??= "e2e-admin";
process.env.LOCAL_AUTH_TEST_PASSWORD ??= randomBytes(24).toString("base64url");
process.env.LOCAL_AUTH_TEST_EMAIL ??= "e2e-admin@example.invalid";
process.env.LOCAL_AUTH_TEST_RATE_STATE ??= join(tmpdir(), `fte-e2e-login-${randomUUID()}.json`);
const narrowViewports = [
  { name: "mobile-320", width: 320 },
  { name: "mobile-393", width: 393 },
].map(({ name, width }) => ({
  name,
  use: { browserName: "chromium" as const, viewport: { width, height: 800 }, ...browserChannel },
}));

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  workers: 1,
  // Retry transient hosted-runner failures twice; persistent failures still fail CI.
  // Bound transient CI retries to two; deterministic failures remain failures.
  retries: process.env.CI ? 2 : 0,
  timeout: 30_000,
  use: { baseURL, headless: true, trace: "off", screenshot: "off", video: "off" },
  webServer: {
    command: "node scripts/run-e2e-sandbox.mjs",
    url: `${baseURL}/api/health`,
    // Locally, every run reuses the shared sandbox instead of owning (and later killing) it.
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], ...browserChannel } },
    {
      name: "mobile",
      use: { ...devices["iPhone 12"], browserName: "chromium", ...browserChannel },
    },
    ...narrowViewports,
  ],
});
