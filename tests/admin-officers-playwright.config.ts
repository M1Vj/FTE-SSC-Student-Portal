import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
import shared from "../playwright.config";

// OFF may only reuse the orchestrator's server, even if its health probe fails.
export default defineConfig({
  ...shared,
  testDir: resolve(process.cwd(), "tests/e2e"),
  globalSetup: resolve(process.cwd(), "tests/e2e/global-setup.ts"),
  globalTeardown: resolve(process.cwd(), "tests/e2e/global-teardown.ts"),
  webServer: undefined,
});
