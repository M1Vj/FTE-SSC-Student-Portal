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
 *   1. Create a new isolated local PostgreSQL container for this run (for example,
 *      a run-owned container named after `fte-ssc-student-portal`).
 *   2. Before resetting, migrating or seeding, verify the fresh container is
 *      run-owned and contains no real data. For complete SEED, independently
 *      verify that local PostgREST uses that exact SQL database, and set
 *      SEED_REST_URL to its numeric loopback origin, SEED_ANON_JWT to its
 *      local anonymous test token, and SEED_SERVICE_ROLE_JWT to its local
 *      service_role test token. Do not use a shared or connected database.
 *      This suite truncates.
 *   3. Apply the complete candidate migration inventory in
 *      `supabase/migrations/` (in filename order), `supabase/seed.sql`, and the
 *      intended fictional seed (`supabase/seed-demo.sql`) to that instance.
 *   4. Set DOCKER_HOST to its explicit local Unix socket (e.g. under
 *      `os.homedir()` such as `unix://<home>/.colima/fte-ssc/docker.sock`) and
 *      LIVE_PG_CONTAINER to its exact container name. Set FTE_SEED_DISPOSABLE=1
 *      only after step 2.
 *      Run: npx playwright test --config=playwright.seed.config.ts
 *
 * Input shape is checked at import. It does not establish exclusive ownership,
 * effective anonymous access, same-database pairing, or safety of earlier setup.
 * For an explicit SQL-only diagnostic only, set FTE_SEED_SQL_ONLY=1 and unset
 * both REST inputs. Its REST cases are skipped and cannot count as acceptance.
 */
export default defineConfig({
  testDir: "./tests/e2e-live",
  // Restrict to the seed verification spec so the shared testDir does not sweep
  // in other e2e-live specs that require a live :3004 server.
  testMatch: /(?:^|[/\\])seed-demo\.spec\.ts$/,
  outputDir: `${tmpdir()}/fte-SEED/playwright-results`,
  workers: 1,
  timeout: 120_000,
  use: { headless: true, trace: "retain-on-failure", screenshot: "only-on-failure", video: "off" },
  projects: [{ name: "seed", use: { browserName: "chromium" } }],
});
