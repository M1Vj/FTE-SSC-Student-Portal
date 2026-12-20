import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const chromium = base.projects?.find((project) => project.name === "chromium");
const server = base.webServer;
if (!chromium || !server || Array.isArray(server)) {
  throw new Error("Feedback requires the dedicated Chromium sandbox.");
}

export default defineConfig({
  ...base,
  testDir: "./tests/feedback-e2e",
  projects: [chromium],
  retries: 0,
  webServer: { ...server, reuseExistingServer: false },
});
