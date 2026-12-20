import { defineConfig, devices } from "@playwright/test";

/**
 * LIVE lane Playwright config. Separate file (never the repo's default
 * config, which is pinned to the :3002 fixture sandbox).
 *
 * Run procedure (brief fallback: `next start` cannot sign in over http
 * loopback - local-auth rejects production http origins by design, so the
 * lane serves :3004 with `next dev` and NEXT_DIST_DIR=.next/live):
 *   1. set -a; source /tmp/fte-LIVE/live-dev.env; set +a  # test-only creds
 *   2. next dev -p 3004                                   # live adminMode
 *   3. npx playwright test --config=playwright.live.config.ts
 *
 * The global setup REFUSES any non-loopback Supabase host, so this config
 * can never target the hosted project. There is deliberately no webServer
 * block: the :3004 server is started explicitly by the lane.
 */
const baseURL = "http://localhost:3004";

export default defineConfig({
  testDir: "./tests/e2e-live",
  testIgnore: /(?:^|[/\\])seed-demo\.spec\.ts$/,
  outputDir: "/tmp/fte-LIVE/playwright-results",
  globalSetup: "./tests/e2e-live/live-global-setup.ts",
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL,
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    // Same browser route as tmp/orc-capture.mjs and the repo's own config:
    // real Chrome, always headless, so no window ever opens on the host.
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chrome" as const } },
    {
      name: "mobile",
      // iPhone 12 descriptor (touch + isMobile, so coarse-pointer CSS is
      // live) on the Chromium engine with the real Chrome binary, mirroring
      // the repo config's mobile projects. WebKit has no downloaded browser
      // in this environment.
      use: {
        ...devices["iPhone 12"],
        browserName: "chromium" as const,
        channel: "chrome" as const,
      },
    },
  ],
});
