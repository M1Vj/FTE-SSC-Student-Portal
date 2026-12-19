import { expect, test } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { authStatePath } from "./live-global-setup";

/**
 * LIVE lane: sign in against :3004 (live adminMode) and render every admin
 * route. The server MUST be the brief's dev-server fallback (`next dev -p
 * 3004`): local-admin sign-in over http loopback is rejected by design under
 * `next start` (src/lib/auth/local-auth.ts:111-114,259-261), and the primary
 * env account accepts :3004 only as a dev exact-origin match. The REST layer
 * must be reachable for this gate: every route answers 200 under its own
 * URL and renders without an error state. Retry does not count as a pass.
 */

const ROUTES: ReadonlyArray<{ path: string; marker: RegExp }> = [
  { path: "/admin", marker: /dashboard|overview|getting started/i },
  { path: "/admin/finances", marker: /finances|expenses|ledger/i },
  { path: "/admin/records", marker: /records|documents/i },
  { path: "/admin/projects", marker: /projects/i },
  { path: "/admin/meetings", marker: /meetings/i },
  { path: "/admin/messages", marker: /messages|inbox/i },
  { path: "/admin/officers", marker: /officers|team/i },
  { path: "/admin/settings", marker: /settings/i },
  { path: "/admin/ui-kit", marker: /ui kit|component/i },
];

function credentials(): { username: string; password: string } {
  const username = process.env.LOCAL_ADMIN_USERNAME;
  // Plaintext lives in LIVE_LANE_PASSWORD (spec-only; the server uses the hash).
  const password = process.env.LIVE_LANE_PASSWORD;
  if (!username || !password)
    throw new Error("Live spec needs LOCAL_ADMIN_USERNAME/LIVE_LANE_PASSWORD.");
  return { username, password };
}

test.describe.serial("live admin smoke", () => {
  test("sign in works in live mode and every admin route renders", async ({ page }) => {
    const { username, password } = credentials();
    // Same selectors as tests/e2e/helpers/admin-login.mjs (proven on the sandbox).
    await page.goto("/access");
    await page.locator('main form input[autocomplete="username"]').fill(username);
    await page
      .locator(
        'main form:has(input[autocomplete="username"]) input[autocomplete="current-password"]',
      )
      .fill(password);
    // Keyboard path: the critical sign-in action must work without a mouse.
    const signedIn = page.waitForURL("/admin", { timeout: 15_000 });
    await page.getByRole("button", { name: "Sign in", exact: true }).focus();
    await page.keyboard.press("Enter");
    await signedIn;
  });

  // Everything below reuses the ONE session minted by the global setup, so a
  // full matrix run costs a single sign-in instead of one per test.
  test.describe("authed routes (shared session)", () => {
    test.use({ storageState: authStatePath() });

    test("every admin route renders under its own URL", async ({ page }) => {
      test.setTimeout(120_000);
      const outcomes: string[] = [];
      for (const { path, marker } of ROUTES) {
        const response = await page.goto(path, { waitUntil: "networkidle" });
        expect.soft(response?.status(), `${path} answers 200`).toBe(200);
        // Auth check: an expired session bounces to /access. Fail loudly
        // instead of asserting against the login page.
        expect.soft(page.url(), `${path} keeps its URL (no auth bounce)`).toContain(path);
        const body = page.locator("body");
        await expect(body, `${path} has a body`).toBeVisible();
        const text = ((await body.innerText()) ?? "").replace(/\s+/g, " ").trim();
        expect.soft(text.length, `${path} is not blank`).toBeGreaterThan(0);
        const lowered = text.toLowerCase();
        const hasMarker = marker.test(text);
        const errorState =
          lowered.includes("something went wrong") ||
          lowered.includes("couldn't load") ||
          lowered.includes("could not load") ||
          lowered.includes("try again") ||
          lowered.includes("retry");
        expect
          .soft(
            hasMarker && !errorState,
            `${path}: expected content with zero error states (got ${text.length} chars)`,
          )
          .toBe(true);
        outcomes.push(`${path}: ${text.length} chars${hasMarker ? "" : " (shared error state)"}`);
      }
      console.log(`LIVE-SMOKE\n${outcomes.join("\n")}`);
    });

    test("funds balance reconciles against its displayed components", async ({ page }) => {
      // Guards the data-trust identity the board shows: available must equal
      // Starting Balance minus Expenditure minus Semestral Budget. Reads DOM text
      // (final values), not screenshots, so animated counters cannot skew it.
      await page.goto("/funds", { waitUntil: "domcontentloaded" });
      const balance = page.locator(".balance-figure");
      await expect(balance).toBeVisible();
      if ((await balance.innerText()).includes("*")) {
        const funds = page.locator("#funds");
        for (const label of [
          "Available balance",
          "Starting Balance",
          "Expenditure",
          "Semestral Budget",
        ]) {
          await expect(funds.locator(`[data-metric="${label}"]`)).toContainText(/₱[^\n]*\*/);
        }
        await expect(balance).not.toHaveAttribute("data-counter");
        const percentages = await funds
          .locator("[data-metric]")
          .evaluateAll((metrics) =>
            Object.fromEntries(
              metrics.map((metric) => [
                metric.getAttribute("data-metric"),
                Number(metric.getAttribute("data-percent")),
              ]),
            ),
          );
        expect(Object.values(percentages).every(Number.isFinite)).toBe(true);
        expect(percentages["Starting Balance"]).toBe(100);
        expect(
          percentages["Available balance"] +
            percentages.Expenditure +
            percentages["Semestral Budget"],
        ).toBeCloseTo(100, 0);
        return;
      }
      // The headline figures count up after hydration: poll until the
      // available balance is STABLE across consecutive reads (settled
      // animation), instead of asserting a mid-flight value.
      const readAvailable = async (): Promise<number | null> => {
        const text = ((await page.locator("body").innerText()) ?? "").replace(/\s+/g, " ");
        const match = text.match(/available balance[^₱\d]*₱?([\d,]+\.\d{2})/i);
        return match ? Number(match[1].replace(/,/g, "")) : null;
      };
      let available: number | null = null;
      await expect.poll(readAvailable, { timeout: 15_000 }).not.toBeNull();
      for (let i = 0; i < 10; i += 1) {
        const first = await readAvailable();
        await page.waitForTimeout(500);
        const second = await readAvailable();
        if (first !== null && first === second) {
          available = first;
          break;
        }
      }
      expect(available, "available balance settles after the count-up").not.toBeNull();
      const text = ((await page.locator("body").innerText()) ?? "").replace(/\s+/g, " ");
      const amount = (label: RegExp): number | null => {
        const match = text.match(new RegExp(`${label.source}[^\\d]*([\\d,]+\\.\\d{2})`, "i"));
        return match ? Number(match[1].replace(/,/g, "")) : null;
      };
      const source = amount(/Starting Balance/i);
      const published = amount(/Expenditure/i);
      const committed = amount(/Semestral Budget/i);
      expect({ available, source, published, committed }, "all four figures render").toEqual({
        available: expect.any(Number),
        source: expect.any(Number),
        published: expect.any(Number),
        committed: expect.any(Number),
      });
      const expected = (source ?? 0) - (published ?? 0) - (committed ?? 0);
      expect(
        available ?? Number.NaN,
        `available ${available} reconciles (${source}-${published}-${committed})`,
      ).toBeCloseTo(expected, 2);
    });

    test("axe: no violations on funds and the admin shell at 1440", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const path of ["/funds", "/admin"]) {
        await page.goto(path, { waitUntil: "domcontentloaded" });
        await page.locator("main").first().waitFor({ timeout: 15_000 });
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        // Known defect LIVE-2 (report-v3-LIVE.md, out of fence): /funds has one
        // color-contrast violation on `.section-head > p` (1.01 ratio, public
        // page is pixel-locked so this lane cannot fix it). Pinned here so the
        // test still fails on ANY other violation.
        const remaining = results.violations.filter(
          (violation) =>
            !(
              violation.id === "color-contrast" &&
              violation.nodes.every((node) =>
                node.target.some((target) => target.includes(".section-head")),
              )
            ),
        );
        expect(remaining, `${path} axe violations besides known LIVE-2`).toEqual([]);
      }
    });
  });
});
