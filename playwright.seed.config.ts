import { tmpdir } from "node:os";
import { defineConfig } from "@playwright/test";

/**
 * Local seed verification Playwright config for supabase/assert-seed-demo.sql
 * and supabase/seed-demo.sql. Separate from the repo default config (pinned to
 * the :3002 fixture sandbox) and playwright.live.config.ts (whose global setup
 * requires a local :3004 server in live admin mode). These scenarios drive the
 * local Postgres container and a local PostgREST process only; they open no
 * browser, so no window can appear on the host.
 *
 * Run procedure:
 *   1. colima start fte-ssc --cpu 4 --memory 8 --disk 60
 *   2. supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,\
 *        postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
 *   3. supabase db reset --local          # 111 migrations + supabase/seed.sql
 *   4. psql -f supabase/seed-demo.sql     # twice; the spec re-applies it itself
 *   5. npx playwright test --config=playwright.seed.config.ts
 *
 * The REST matrix needs SEED_REST_URL plus SEED_ANON_JWT and skips without
 * them.
 */
export default defineConfig({
  testDir: "./tests/e2e-live",
  // Restrict to the seed verification spec so the shared testDir does not sweep
  // in other e2e-live specs that require a live :3004 server.
  testMatch: /seed-demo\.spec\.ts$/,
  outputDir: `${tmpdir()}/fte-SEED/playwright-results`,
  workers: 1,
  timeout: 120_000,
  use: { headless: true, trace: "retain-on-failure", screenshot: "only-on-failure", video: "off" },
  projects: [{ name: "seed", use: { browserName: "chromium" } }],
});
