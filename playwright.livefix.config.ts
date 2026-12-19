import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e-live",
  testMatch: /livefix\.spec\.ts$/,
  outputDir: "/tmp/fte-LIVEFIX/visual-results",
  workers: 1,
  timeout: 120_000,
  use: {
    headless: true,
    baseURL: process.env.LIVEFIX_BASE_URL ?? "http://localhost:3011",
    trace: "retain-on-failure",
  },
  projects: [{ name: "livefix", use: { browserName: "chromium", channel: "chrome" } }],
});
