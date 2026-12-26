import { expect, test, type Locator, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { prepareAdmin } from "./helpers/admin";
import { expectEqualHeights, expectSameLeft } from "./helpers/geometry";
import { withCorrections } from "./helpers/corrections.mjs";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

test.use({ trace: "off", screenshot: "off", video: "off" });
// Each test owns its fixtures and session. Keep failures independent so one
// diagnostic cannot suppress the remaining responsive and accessibility gates.

const manualTourPages = new WeakSet<Page>();

async function signIn(page: Page, tours = false) {
  page.setDefaultTimeout(15_000);
  page.setDefaultNavigationTimeout(20_000);
  if (!tours) await prepareAdmin(page);
  const loginHelper = (await import("./helpers/admin-login.mjs")) as {
    adminLogin(page: Page, base: string, options?: { tours?: boolean }): Promise<boolean>;
  };
  expect(await loginHelper.adminLogin(page, "http://localhost:3002", { tours })).toBe(true);
  await page.locator(".admin-shell").waitFor();
  if (tours) manualTourPages.add(page);
}

async function openDashboard(page: Page) {
  await page.goto("/admin");
  await page.locator(".admin-shell").waitFor();
  // Suspense can stage an incoming dashboard in a hidden streamed segment.
  const grid = page.locator(".dash-grid:visible");
  await expect(grid).toHaveCount(1);
  await grid.waitFor();
  await expect(grid.locator(":scope > div")).toHaveCount(4);
  // Empty cards correctly render a quiet status instead of a list scroller.
  // Wait for every rendered scroller without requiring fixture meetings.
  await expect(grid.locator('.dash-scroll:not([data-scroll-region-ready="true"])')).toHaveCount(0);
  await expect(grid.locator('.dash-scroll[data-scroll-region-ready="true"]')).toHaveCount(
    await grid.locator(".dash-scroll").count(),
  );
  const meetings = grid.locator(".dash-meetings");
  await expect(meetings.locator(".dash-scroll, .dash-quiet")).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".dash-grid")).toHaveCount(1);
  if (manualTourPages.has(page)) {
    manualTourPages.delete(page);
    await page.waitForTimeout(1500);
    await expect(page.locator(".adm-tour")).toHaveCount(0);
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
  }
}

type DeepLinkReloadSignals = {
  section: string;
  urlKeyMatches: boolean;
  matchingRowLinkVisible: boolean;
  dialogOpen: boolean;
};

async function readDeepLinkReloadSignals(
  page: Page,
  destinationPath: string,
  keyParam: "id" | "receipt",
  expectedKey: string,
): Promise<DeepLinkReloadSignals> {
  return page.evaluate(
    ({ expectedPath, param, expectedValue }) => {
      const current = new URL(window.location.href);
      const urlKeyMatches =
        current.pathname === expectedPath && current.searchParams.get(param) === expectedValue;
      const links = Array.from(
        document.querySelectorAll<HTMLAnchorElement>("#admin-content a[href]"),
      );
      const matchingRowLinkVisible = links.some((anchor) => {
        try {
          const parsed = new URL(anchor.href, window.location.origin);
          if (
            parsed.pathname !== expectedPath ||
            parsed.searchParams.get(param) !== expectedValue
          ) {
            return false;
          }
          const rect = anchor.getBoundingClientRect();
          const style = getComputedStyle(anchor);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== "none" &&
            style.visibility !== "hidden"
          );
        } catch {
          return false;
        }
      });
      const dialogOpen = document.querySelector("dialog[open]") !== null;
      return {
        section: current.pathname,
        urlKeyMatches,
        matchingRowLinkVisible,
        dialogOpen,
      };
    },
    { expectedPath: destinationPath, param: keyParam, expectedValue: expectedKey },
  );
}

async function deleteDrillRecord(page: Page, title: string): Promise<void> {
  await page.goto(`/admin/records?q=${encodeURIComponent(title)}`);
  const search = page.getByRole("searchbox", {
    name: "Search records",
    exact: true,
  });
  await expect(search).toHaveValue(title);
  const recordLink = page.getByRole("link", {
    name: `Open details for ${title}`,
    exact: true,
  });
  if ((await recordLink.count()) === 0) return;
  await recordLink.click();
  const detail = page.getByRole("dialog", { name: /record details/i });
  if (await detail.getByText("Waiting for review", { exact: true }).count()) {
    await detail.getByRole("button", { name: /^(Back to draft|Move back to draft)$/ }).click();
    await expect(detail.getByText("Draft", { exact: true })).toBeVisible();
  }
  await detail.getByRole("button", { name: "Delete", exact: true }).click();
  const confirm = page.getByRole("dialog", {
    name: `Move “${title}” to Trash?`,
    exact: true,
  });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(title);
  await confirm.getByLabel(/^Reason/).fill("Dashboard drill cleanup after verification.");
  await confirm.getByRole("button", { name: "Move to Trash", exact: true }).click();
  // A rejected write is a failure with a kept reason, not grounds to replay
  // an unknown-completion mutation. The server response and closed dialog
  // establish success; no blind second Delete click hides the first failure.
  try {
    await expect(confirm).toBeHidden({ timeout: 15_000 });
  } catch (error) {
    const rejection = await confirm
      .locator(".adm-field-error, .adm-field__error, [role=alert]")
      .allTextContents();
    throw new Error(
      `Owned delete did not complete: ${rejection.join("; ") || "no rendered rejection"}`,
      { cause: error },
    );
  }
  await page.reload();
  await expect(search).toHaveValue(title);
  await expect(recordLink).toHaveCount(0);
}

async function createDrillRecord(page: Page, title: string) {
  await page.goto("/admin/records");
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  const add = page.getByRole("dialog", { name: /add record/i });
  await add.locator("#record-title").fill(title);
  // Type and document date are required: an empty select blocks the save
  // and the dialog never closes.
  await add.locator("#record-type").selectOption({ label: "Minutes" });
  await add.locator("#record-docDate").fill("2026-09-29");
  await add.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(add).toBeHidden();
}

const lateCssActivityTitles = new WeakMap<Page, string>();

test.afterEach(async ({ page }) => {
  const title = lateCssActivityTitles.get(page);
  if (!title) return;
  await withCorrections(page, () => deleteDrillRecord(page, title));
});

// Replay the legacy Admin sheets after the kit to catch an order-dependent regression.
async function loadLegacyAdminCssLast(page: Page) {
  for (const name of [
    "reference-admin",
    "admin-contrast-overrides",
    "admin-foundation",
    "admin-ui",
  ]) {
    const css = await readFile(new URL(`../../styles/${name}.css`, import.meta.url), "utf8");
    await page.addStyleTag({ content: css });
  }
}

for (const [width, height] of [
  [1400, 830],
  [1280, 720],
] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`Dashboard survives late legacy CSS at ${width}×${height} in ${theme}`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await signIn(page);
      await page.evaluate((mode) => {
        localStorage.setItem("fte-admin-rail", "collapsed");
        localStorage.setItem("fte-ssc-theme", mode);
      }, theme);
      // A fresh sandbox legitimately has no activity. Create one disposable,
      // identifiable draft through the same audited Records flow used below.
      const title = `zz-DASH-${randomBytes(8).toString("hex")} late CSS`;
      lateCssActivityTitles.set(page, title);
      await createDrillRecord(page, title);
      await openDashboard(page);
      const grid = page.locator(".dash-grid:visible");
      const activityRow = grid.locator(".dash-activity-list > li").filter({ hasText: title });
      await expect(activityRow, "the owned draft appears in Recent activity").toHaveCount(1);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const shell = page.locator(".admin-shell");
      await expect(shell).toHaveClass(/is-rail-collapsed/);
      await loadLegacyAdminCssLast(page);
      // Only hide the development badge; it can obscure the genuine rail pointer target.
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });

      const expectDashboardWidth = async () => {
        await expect
          .poll(() =>
            grid.evaluate((el) => {
              const frame = el.closest<HTMLElement>(".admin-content");
              if (!frame) throw new Error("Dashboard is outside the admin content frame");
              const style = getComputedStyle(frame);
              const available =
                frame.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
              return Math.abs(el.getBoundingClientRect().width - available);
            }),
          )
          .toBeLessThanOrEqual(2);
        const geometry = await grid.evaluate((el) => {
          const header = el.querySelector(".dash-meetings .adm-surface__header");
          const title = header?.querySelector("h2")?.getBoundingClientRect();
          const action = header?.querySelector("a")?.getBoundingClientRect();
          const card = el.querySelector(".dash-meetings")?.getBoundingClientRect();
          const activity = el.querySelector(".dash-activity")?.getBoundingClientRect();
          if (!title || !action || !card || !activity) {
            throw new Error("Missing dashboard geometry fixture");
          }
          const gridBox = el.getBoundingClientRect();
          return {
            overlap: title.right - action.left,
            meetingOverflow: action.right - card.right,
            activityOverflow: Math.max(
              gridBox.left - activity.left,
              activity.right - gridBox.right,
            ),
          };
        });
        expect(geometry.overlap).toBeLessThanOrEqual(2);
        expect(geometry.meetingOverflow).toBeLessThanOrEqual(2);
        expect(geometry.activityOverflow).toBeLessThanOrEqual(2);
      };

      await expectDashboardWidth();
      const rail = shell.locator(".admin-sidebar");
      const expectRail = async (width: number) => {
        await expect
          .poll(() =>
            rail.evaluate((el) => {
              const shell = el.closest(".admin-shell");
              if (!shell) throw new Error("Sidebar is outside the admin shell");
              return {
                rail: Math.round(el.getBoundingClientRect().width),
                track: parseFloat(getComputedStyle(shell).gridTemplateColumns),
              };
            }),
          )
          .toEqual({ rail: width, track: width });
      };
      const toggle = shell.locator(".admin-rail-toggle");
      await expectRail(72);
      await expect(toggle).toHaveAccessibleName("Expand sidebar");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      const lastNavLink = rail.locator("nav a:visible").last();
      await lastNavLink.focus();
      await page.keyboard.press("Tab");
      await expect(toggle).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(toggle).toHaveAccessibleName("Collapse sidebar");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expectRail(240);
      await expect(toggle).toBeFocused();
      await toggle.press("Space");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expectRail(72);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expectRail(240);
      await expectDashboardWidth();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expectRail(72);

      const account = page.getByRole("button", { name: /^Account menu/ });
      const accountMenu = page.getByRole("menu", { name: "Account", exact: true });
      await expect(account).toBeEnabled();
      for (const input of ["Enter", "pointer"] as const) {
        if (input === "Enter") await account.press("Enter");
        else await account.click();
        await expect(account).toHaveAttribute("aria-expanded", "true");
        await expect(accountMenu).toBeInViewport({ ratio: 1 });
        await expect(accountMenu.getByRole("menuitem").first()).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(accountMenu).toBeHidden();
        await expect(account).toBeFocused();
      }

      await expect(activityRow).toBeVisible();
      await activityRow.scrollIntoViewIfNeeded();
      await expect(activityRow).toBeInViewport({ ratio: 1 });
    });
  }
}

test("Dashboard survives late legacy CSS with a compact tablet rail", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 800, height: 900 });
  await signIn(page);
  await openDashboard(page);
  await loadLegacyAdminCssLast(page);
  await expect
    .poll(() =>
      page.locator(".admin-sidebar").evaluate((el) => Math.round(el.getBoundingClientRect().width)),
    )
    .toBe(72);
  await expect(page.locator(".admin-rail-toggle")).toBeHidden();
});

test("Dashboard survives late legacy CSS on mobile More and Menu", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 393, height: 852 });
  await signIn(page);
  await openDashboard(page);
  await loadLegacyAdminCssLast(page);
  await expect(page.locator(".admin-rail-toggle")).toBeHidden();
  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  const more = page.locator(".admin-tabbar").getByRole("button", { name: "More", exact: true });
  await more.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();

  await page.locator("html").evaluate((root) => {
    root.style.zoom = "2";
  });
  const menu = page.locator(".admin-topbar").getByRole("button", { name: "Menu", exact: true });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.press("Enter");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(menu).toBeFocused();
});

test("Given either theme, when Dashboard opens, then its title uses admin ink and its crest is frameless", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((mode) => {
      localStorage.setItem("fte-ssc-theme", mode);
      document.documentElement.dataset.theme = mode;
    }, theme);
    await openDashboard(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const heading = page.locator(".admin-topbar-title h1");
    const expected = await heading.evaluate((element) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--adm-ink)";
      element.append(probe);
      try {
        return getComputedStyle(probe).color;
      } finally {
        probe.remove();
      }
    });
    await expect(heading, `Dashboard title in ${theme} mode`).toHaveCSS("color", expected);
    for (const width of [1440, 768]) {
      await page.setViewportSize({ width, height: 900 });
      const crest = page.locator(".brand-mark-badge");
      await crest.hover();
      const appearance = await crest.evaluate((element) => {
        const frame = getComputedStyle(element);
        const mark = getComputedStyle(element.querySelector("svg")!);
        return {
          background: frame.backgroundColor,
          image: frame.backgroundImage,
          border: frame.borderTopWidth,
          radius: frame.borderTopLeftRadius,
          shadow: frame.boxShadow,
          markSize: [mark.width, mark.height],
        };
      });
      expect.soft(appearance, `Admin crest at ${width}px in ${theme} mode`).toEqual({
        background: "rgba(0, 0, 0, 0)",
        image: "none",
        border: "0px",
        radius: "0px",
        shadow: "none",
        markSize: ["28px", "28px"],
      });
    }
  }
});

test.describe("dashboard showpiece", () => {
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ baseURL: "http://localhost:3002" });
    try {
      const page = await context.newPage();
      await signIn(page);
      await page.goto("/admin/settings");
      const headline = page.getByRole("textbox", { name: "Big headline", exact: true });
      const original = await headline.inputValue();
      try {
        await headline.fill(`${original} dashboard test`);
        await page.getByRole("button", { name: "Save changes", exact: true }).click();
        await expect(page.locator(".admin-kit-toast--success").last()).toBeVisible();
        await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
      } finally {
        await headline.fill(original);
        await page.getByRole("button", { name: "Save changes", exact: true }).click();
        await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
      }
    } finally {
      await context.close();
    }
  });

  test("phone shell keeps Dashboard readable and the last activity reachable", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 320, height: 844 });
    await openDashboard(page);
    const title = page.locator("#admin-page-title");
    await expect(title).toHaveText("Dashboard");
    const clipped = await title.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect.soft(clipped, "Dashboard heading must remain readable at 320px").toBeLessThanOrEqual(1);
    if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) {
      const help = page.getByRole("button", { name: /^Account menu/ });
      const reachable = await help.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        return [-21, 21].flatMap((x) =>
          [-21, 21].map(
            (y) =>
              document.elementFromPoint(center.x + x, center.y + y)?.closest("button") === element,
          ),
        );
      });
      expect
        .soft(reachable, "Account menu's 44px coarse-pointer area must accept input")
        .toEqual([true, true, true, true]);
    }
    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
    );
    const clearance = await page.evaluate(() => {
      const activity = document.querySelector(".dash-activity")!.getBoundingClientRect();
      const bar = [...document.querySelectorAll(".admin-tabbar, .admin-mobile-nav")]
        .find((element) => element.getBoundingClientRect().height > 0)!
        .getBoundingClientRect();
      return bar.top - activity.bottom;
    });
    expect(
      clearance,
      "the fixed phone bar must leave the final activity visible",
    ).toBeGreaterThanOrEqual(15);
  });

  test("paired dashboard headings keep their centers at 834px", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 834, height: 1000 });
    await openDashboard(page);
    if (process.env.DASH_HEADER_PROOF === "before") {
      await page.locator(".dash-grid .adm-surface__header-start").evaluateAll((elements) => {
        for (const element of elements) (element as HTMLElement).style.minHeight = "0";
      });
    }
    const centers = await page
      .locator(".dash-spending .adm-surface__header h2, .dash-activity .adm-surface__header h2")
      .evaluateAll((elements) =>
        elements.map((element) => {
          const box = element.getBoundingClientRect();
          return box.top + box.height / 2;
        }),
      );
    expect(centers).toHaveLength(2);
    expect(Math.abs(centers[0]! - centers[1]!)).toBeLessThanOrEqual(3);
  });

  test("Next meetings keeps its header action on the same row at 320px", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 320, height: 844 });
    await openDashboard(page);
    const centers = await page.locator(".dash-meetings .adm-surface__header").evaluate((header) => {
      const title = header.querySelector("h2")!.getBoundingClientRect();
      const action = header.querySelector("a")!.getBoundingClientRect();
      return { title: title.top + title.height / 2, action: action.top + action.height / 2 };
    });
    expect(Math.abs(centers.title - centers.action)).toBeLessThanOrEqual(3);
  });

  test("To do keeps atomic rows at the top of a tall card", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDashboard(page);
    await page.locator(".dash-todo > .adm-surface").evaluate((element) => {
      (element as HTMLElement).style.minHeight = "360px";
    });
    const rhythm = await page.locator(".dash-todo-list").evaluate((list) => {
      const rows = Array.from(list.children).map((row) => row.getBoundingClientRect());
      const box = list.getBoundingClientRect();
      return {
        heights: rows.map((row) => row.height),
        top: rows[0]!.top - box.top,
        bottom: box.bottom - rows.at(-1)!.bottom,
      };
    });
    expect(rhythm.heights.length).toBeGreaterThan(0);
    for (const height of rhythm.heights) expect(height).toBeLessThanOrEqual(64);
    expect(rhythm.top).toBeLessThanOrEqual(1);
    expect(rhythm.bottom).toBeGreaterThan(rhythm.top);
  });

  test("greeting keeps the academic year together at 320px", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 320, height: 844 });
    await openDashboard(page);
    const year = await page.locator(".dash-greeting__date").evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const match = node.textContent?.match(/\d{4}[–-]\d{2,4}/);
        if (!match || match.index === undefined) continue;
        const first = document.createRange();
        first.setStart(node, match.index);
        first.setEnd(node, match.index + 1);
        const last = document.createRange();
        last.setStart(node, match.index + match[0].length - 1);
        last.setEnd(node, match.index + match[0].length);
        return {
          text: match[0],
          first: first.getBoundingClientRect().top,
          last: last.getBoundingClientRect().top,
        };
      }
      throw new Error("Expected the current academic year in the greeting");
    });
    expect(Math.abs(year.first - year.last), year.text).toBeLessThanOrEqual(1);
  });

  test("ART grid keeps 24px gaps on phones", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 320, height: 844 });
    await openDashboard(page);
    await expect(page.locator(".dash-grid")).toHaveCSS("gap", "24px");
    await expect(page.locator(".dash")).toHaveCSS("gap", "24px");
  });

  test("ART balance uses the specified 20px by 28px figure", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await openDashboard(page);
    await expect(page.locator(".dash-balance__amount")).toHaveCSS("font-size", "20px");
    await expect(page.locator(".dash-balance__amount")).toHaveCSS("line-height", "28px");
  });

  test("ART To do rows use the shared 120ms hover idiom", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await openDashboard(page);
    const row = page.locator(".dash-todo-row").first();
    await expect(row).toHaveCSS("transition-duration", "0.12s");
    const expected = await row.evaluate((element) => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--adm-primary-softer)";
      element.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    });
    await row.hover();
    await expect(row).toHaveCSS("background-color", expected);
  });

  test("phone activity releases its cap even with long content", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 320, height: 844 });
    await openDashboard(page);
    const region = page.locator(".dash-activity .dash-scroll");
    // Browser-only fixture stresses wrapping without writing shared sandbox data.
    const original = await region.innerHTML();
    try {
      await region
        .locator(".dash-activity-text")
        .first()
        .evaluate((element) => {
          element.textContent = "Long activity title with spaces ".repeat(100);
        });
      await expect(region).toHaveCSS("max-height", "none");
      await expect
        .poll(() => region.evaluate((element) => element.scrollHeight - element.clientHeight))
        .toBeLessThanOrEqual(1);
      await expect(region).not.toHaveAttribute("tabindex", "0");
    } finally {
      await region.evaluate((element, markup) => {
        element.innerHTML = markup;
      }, original);
    }
  });

  test("every overflowing dashboard list scrolls from its keyboard stop", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDashboard(page);
    const regions = page.locator(".dash-grid .dash-scroll");
    expect(await regions.count()).toBeGreaterThan(0);
    for (const region of await regions.all()) {
      const original = await region.innerHTML();
      try {
        await region.locator("ul").evaluate((list) => {
          const first = list.firstElementChild!;
          for (let index = 0; index < 24; index += 1) list.append(first.cloneNode(true));
        });
        await expect(region).toHaveAttribute("tabindex", "0");
        await expect(region).toHaveAttribute("role", "region");
        expect(await region.getAttribute("aria-label")).toBeTruthy();
        await region.focus();
        await expect(region).toBeFocused();
        await page.keyboard.press("PageDown");
        await expect.poll(() => region.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      } finally {
        await region.evaluate((element, markup) => {
          element.innerHTML = markup;
          element.scrollTop = 0;
        }, original);
      }
    }
  });

  test("greeting, single title, no legacy blocks, and equal row heights", async ({ page }) => {
    test.setTimeout(120_000);
    const projectWidth = page.viewportSize()!.width;
    await signIn(page);
    expect(page.viewportSize()!.width, "sign-in preserves the project's viewport").toBe(
      projectWidth,
    );
    await openDashboard(page);

    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(page.locator(".dash-greeting__line")).toContainText(
      /Good (morning|afternoon|evening)/,
    );
    await expect(page.locator(".dash-greeting__date")).toContainText(/·/);

    await expect(page.locator(".admin-kit-stat-strip")).toHaveCount(0);
    await expect(page.getByText("Needs your attention", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Getting started", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Upcoming meetings", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Recent changes", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Spending by category", { exact: true })).toHaveCount(0);

    await expect(page.getByRole("heading", { name: "To do" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Next meetings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Spending this term" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();

    const todo = page.locator(".dash-todo");
    const meetings = page.locator(".dash-meetings");
    const spending = page.locator(".dash-spending");
    const activity = page.locator(".dash-activity");
    const desktop = (page.viewportSize()?.width ?? 0) >= 768;
    if (desktop) {
      await expectEqualHeights([todo, meetings]);
      await expectEqualHeights([spending, activity]);
    }

    // Greeting paragraph sits exactly one grid gap above the grid (24px desktop).
    const gap = await page.evaluate(() => {
      const greet = document.querySelector(".dash-greeting")?.getBoundingClientRect();
      const grid = document.querySelector(".dash-grid")?.getBoundingClientRect();
      return grid!.top - (greet!.top + greet!.height);
    });
    expect(Math.abs(gap - 24)).toBeLessThanOrEqual(2);

    // Paired headers share one center line: Spending vs Recent activity titles.
    const centers = await page.evaluate(() => {
      const at = (label: string) => {
        const el = document.querySelector(`section[aria-label="${label}"] h2`);
        const box = el?.getBoundingClientRect();
        return box ? box.top + box.height / 2 : Number.NaN;
      };
      return {
        spending: at("Spending this term"),
        activity: at("Recent activity"),
      };
    });
    if (desktop) expect(Math.abs(centers.spending - centers.activity)).toBeLessThanOrEqual(3);

    // Spending balance figure renders as two rows: 12px label, 20px amount.
    const figure = await page.evaluate(() => {
      const label = document.querySelector(".dash-balance__label");
      const amount = document.querySelector(".dash-balance__amount");
      const labelStyle = label ? getComputedStyle(label) : null;
      const amountStyle = amount ? getComputedStyle(amount) : null;
      return {
        labelSize: labelStyle?.fontSize,
        amountSize: amountStyle?.fontSize,
        labelTop: label?.getBoundingClientRect().top,
        amountTop: amount?.getBoundingClientRect().top,
      };
    });
    expect(figure.labelSize).toBe("12px");
    // ART §5 specifies a 20/28 tabular balance figure.
    expect(figure.amountSize).toBe("20px");
    expect(figure.amountTop!).toBeGreaterThan(figure.labelTop!);

    const todoRows = page.locator(".dash-todo-list > li");
    expect(await todoRows.count()).toBeGreaterThan(0);
    expect(await todoRows.count()).toBeLessThanOrEqual(6);

    const barBoxes = await page
      .locator(".dash-spend-track")
      .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().left));
    for (const left of barBoxes.slice(1)) {
      expect(Math.abs(left - barBoxes[0]!)).toBeLessThanOrEqual(1);
    }

    const fills = await page
      .locator(".dash-spend-fill")
      .evaluateAll((elements) => elements.map((element) => (element as HTMLElement).style.width));
    expect(fills.length).toBeGreaterThan(0);
    expect(fills[0]).not.toBe("");
  });

  /**
   * Owns one activity drill: it creates, transitions and inspects its own
   * record, and it never asserts an absolute row count, because the audit log
   * is append-only and shared with every other lane.
   */
  /**
   * Reads the status-transition and mis-reported-update counts the feed
   * attributes to one owned title. Grouped rows carry a ×N marker, so each
   * marker is added in rather than counted once. The marker parse demands a
   * non-digit after the digits, so a sentence that starts with a number can
   * never fuse with the marker and inflate the count.
   */
  async function ownedActivityCounts(
    dialog: Locator,
    title: string,
  ): Promise<{ instances: number; wrong: number }> {
    return dialog
      .locator("tbody tr:visible, .adm-scroll-list:visible > li")
      .evaluateAll((rows, needle) => {
        let instances = 0;
        let wrong = 0;
        for (const row of rows) {
          const text = row.textContent ?? "";
          if (!text.includes(needle)) continue;
          if (!/\bchanged the status of\b/.test(text)) continue;
          const repeat = text.match(/×(\d+)(?!\d)/);
          instances += repeat ? Number(repeat[1]) : 1;
        }
        for (const row of rows) {
          const text = row.textContent ?? "";
          if (!text.includes(needle)) continue;
          if (/\bupdated\b/.test(text)) wrong += 1;
        }
        return { instances, wrong };
      }, title);
  }

  /**
   * Opens the full-activity dialog, reads it, and closes it again.
   */
  async function readActivityDialog(
    page: Page,
    title: string,
  ): Promise<{ instances: number; wrong: number }> {
    await openDashboard(page);
    await page.getByRole("button", { name: "View all", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Recent activity" });
    await expect(dialog).toBeVisible();
    // The dialog enters with a fade, and the kit's scroll-list styles carry
    // the dialog body. Waiting for the opener to settle keeps the read honest.
    await expect(dialog).toHaveCSS("opacity", "1");
    const counts = await ownedActivityCounts(dialog, title);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    return counts;
  }

  async function runActivityDrill(page: Page, options: { title: string }): Promise<void> {
    const { title } = options;
    // Controlled dataset: create one draft record, then six real status
    // transitions. Cleanup runs from the calling finally block, so a failure
    // half-way through still leaves the sandbox tidy.
    await page.goto("/admin/records");
    await page.locator(".admin-shell").waitFor();
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    const addDialog = page.getByRole("dialog", { name: "Add record" });
    await expect(addDialog).toBeVisible();
    await addDialog.locator("#record-title").fill(title);
    await addDialog.locator("#record-type").selectOption({ label: "Minutes" });
    await addDialog.locator("#record-docDate").fill("2026-09-29");
    await addDialog.getByRole("button", { name: "Save record", exact: true }).click();
    await expect(addDialog).toBeHidden({ timeout: 60_000 });
    // The audit log is append-only and shared with every other lane, and this
    // spec runs once per project, so an absolute count would also match a
    // previous run of the same drill. Read the owned baseline before the six
    // transitions and assert the DELTA afterwards: exactly six new owned
    // transitions, no more and no fewer. Taken while the record detail is
    // still closed, so this navigation cannot disturb it.
    const baseline = await readActivityDialog(page, title);
    expect(baseline.instances, "a fresh title must not inherit a reused locator's audit").toBe(0);
    await page.goto(`/admin/records?q=${encodeURIComponent(title)}`);
    const recordLink = page.getByRole("link", {
      name: `Open details for ${title}`,
      exact: true,
    });
    await expect(recordLink).toBeVisible({ timeout: 60_000 });
    await recordLink.click();
    const detail = page.locator("dialog[open]", {
      has: page.getByRole("heading", { name: "Record details" }),
    });
    await expect(detail.getByRole("button", { name: "Edit details", exact: true })).toBeVisible();
    // Six status transitions on the drill record: Send for review and Move back
    // to draft need no reason, each writes one audit entry for the same entity,
    // and the record ends as Draft again. Buttons in the URL-driven detail
    // dialog survive HMR churn; every click is verified by the status text, so
    // a wiped dialog just retries the step.
    const ACTION_TIMEOUT = 20_000;
    const transitions = [
      { button: "Send for review", status: "Waiting for review" },
      // REC lane renders the Draft transition as "Back to draft"
      // (underlying label "Move back to draft"); accept either.
      { button: /^(Back to draft|Move back to draft)$/, status: "Draft" },
    ] as const;
    for (let index = 1; index <= 6; index += 1) {
      const step = transitions[(index - 1) % 2]!;
      await detail
        .getByRole("button", {
          name: step.button,
          ...(typeof step.button === "string" ? { exact: true } : {}),
        })
        .click({ timeout: ACTION_TIMEOUT });
      await expect(detail.getByText(step.status, { exact: true })).toBeVisible({
        timeout: 60_000,
      });
    }

    await openDashboard(page);

    // Collapsing proof: our create plus six status transitions land in the feed
    // grouped under our unique title; consecutive ones collapse with a ×N marker.
    // A fresh dialog reads the synchronous audited writes. Event-time titles
    // prevent reused sandbox locators from attributing previous runs to us.
    const probeDelta = async () => {
      await page.getByRole("button", { name: "View all" }).click();
      const probe = page.getByRole("dialog", { name: "Recent activity" });
      await probe.waitFor({ state: "visible", timeout: 30_000 });
      await expect(probe).toHaveCSS("opacity", "1");
      const counts = await ownedActivityCounts(probe, title);
      await page.keyboard.press("Escape");
      await probe.waitFor({ state: "hidden", timeout: 30_000 });
      return counts.instances - baseline.instances;
    };
    // A successful status response follows its synchronous audited write.
    // The fresh dashboard read must contain all six; polling for minutes hid
    // missing actions and unrelated navigation failures.
    expect(await probeDelta()).toBe(6);
    await page.getByRole("button", { name: "View all" }).click();
    const dialog = page.getByRole("dialog", { name: "Recent activity" });
    await expect(dialog).toBeVisible();
    const dialogRows = dialog.locator("tbody tr:visible, .adm-scroll-list:visible > li");
    expect(await dialogRows.count()).toBeLessThanOrEqual(50);
    expect(await dialogRows.count()).toBeGreaterThan(0);
    const updateEdits = await dialogRows.evaluateAll((rows, needle) => {
      let collapsed = 0;
      let instances = 0;
      let created = false;
      let wrong = 0;
      let ours = "";
      for (const row of rows) {
        const text = row.textContent ?? "";
        if (!text.includes(needle)) continue;
        ours += `${text}\n`;
        if (/\badded\b/.test(text)) created = true;
        // #1: a drill write is never reported as an update.
        if (/\bupdated\b/.test(text)) wrong += 1;
        const repeat = text.match(/×(\d+)(?!\d)/);
        if (/\bchanged the status of\b/.test(text)) {
          collapsed += 1;
          instances += repeat ? Number(repeat[1]) : 1;
        }
      }
      return { collapsed, instances, created, wrong, ours };
    }, title);
    expect(updateEdits.created, `drill rows:\n${updateEdits.ours}`).toBe(true);
    // The six transitions this run performed, measured against the baseline
    // taken before them. A lost write fails low; a double write fails high.
    // The marker parse rejects a digit run fused with a following number, so
    // the sr-only grouped-count sentence can never inflate the count.
    expect(updateEdits.instances - baseline.instances, `drill rows:\n${updateEdits.ours}`).toBe(6);
    // #1 deltas too: a drill write is never reported as an update, measured
    // across our own window only, so foreign sandbox rows cannot fail us.
    expect(updateEdits.wrong - baseline.wrong, `drill rows:\n${updateEdits.ours}`).toBe(0);
    expect(updateEdits.collapsed).toBeGreaterThanOrEqual(1);
    const dialogText = await dialog.innerText();
    expect(dialogText).toContain(title);
    const ourRowsText = updateEdits.ours;
    expect(ourRowsText).toContain(title);
    // #1: only OUR rows are checked. Other lanes' shared-sandbox rows carry
    // their own actor formats, and a blanket assertion here would fail for
    // reasons that are not this lane's behaviour.
    expect(ourRowsText).not.toMatch(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // The preview contains only four grouped rows. Another E2E slot can place
    // foreign actions between ours, so it need not hold all six transitions.
    // The full-window count above proves that no owned transition was lost.
    const feedEdits = await page
      .locator(".dash-activity-list > li")
      .evaluateAll((items, needle) => {
        let instances = 0;
        let wrong = 0;
        let ours = "";
        for (const item of items) {
          const text = item.textContent ?? "";
          if (!text.includes(needle)) continue;
          ours += `${text}\n`;
          if (/\bupdated\b/.test(text)) wrong += 1;
          const repeat = text.match(/×(\d+)(?!\d)/);
          if (/\bchanged the status of\b/.test(text)) instances += repeat ? Number(repeat[1]) : 1;
        }
        return { instances, wrong, ours };
      }, title);
    expect(feedEdits.instances, `feed rows:\n${feedEdits.ours}`).toBeGreaterThan(0);
    // Nothing about this drill may be reported as an update.
    expect(feedEdits.wrong, `feed rows:\n${feedEdits.ours}`).toBe(0);

    // Our rows show entity names, never raw IDs (other lanes' shared-sandbox
    // junk may appear elsewhere in the feed and is out of this lane's fence).
    const activity = page.locator(".dash-activity");
    const ourText = await activity.evaluate((root, needle) => {
      const items = Array.from(root.querySelectorAll(".dash-activity-list > li"));
      return items
        .filter((item) => (item.textContent ?? "").includes(needle))
        .map((item) => item.textContent ?? "")
        .join("\n");
    }, title);
    expect(ourText).toContain(title);
    expect(ourText).not.toMatch(/PROJ-\d{4}-\d{3}|OR-\d{4}-\d{3}|REC-\d{4}-\d{3}/);
    // Actors show display names, never raw emails.
    const activityText = await activity.innerText();
    expect(activityText).not.toMatch(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);

    // Bounded block: the 22.5rem body cap holds however long the feed gets, and
    // the extra rows land inside a scroll region rather than on the card edge.
    // The document height is NOT the right measure: the sandbox is shared and
    // other lanes add To-do rows while this test runs.
    const after = await page.evaluate(() => {
      const surface = document.querySelector(".dash-activity");
      const scroller = surface?.querySelector(".dash-scroll");
      const scope = surface?.querySelector(".adm-surface__body > .dash-activity-meta");
      return {
        surface: Math.round(surface?.getBoundingClientRect().height ?? 0),
        scope: Math.ceil(scope?.getBoundingClientRect().height ?? 0),
        scopeText: scope?.textContent,
        spill:
          (scroller?.getBoundingClientRect().bottom ?? 0) -
          (surface?.getBoundingClientRect().bottom ?? 0),
        scrollerClient: scroller?.clientHeight ?? 0,
        scrollerScroll: scroller?.scrollHeight ?? 0,
        focusable: scroller?.getAttribute("tabindex") === "0",
      };
    });
    expect(after.scrollerClient).toBeGreaterThan(0);
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      expect(after.scrollerClient, "22.5rem body cap").toBeLessThanOrEqual(361);
    } else {
      expect(after.scrollerScroll - after.scrollerClient).toBeLessThanOrEqual(1);
    }
    expect(after.scrollerScroll).toBeGreaterThanOrEqual(after.scrollerClient);
    if (after.scrollerScroll > after.scrollerClient) {
      expect(after.focusable, "a scrolling list is a keyboard stop").toBe(true);
    }
    // The scope is outside the capped feed so it stays visible while scrolling.
    expect(after.scopeText).toContain("across terms");
    expect(after.scope).toBeGreaterThan(0);
    expect(after.spill).toBeLessThanOrEqual(1);
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      expect(after.scope, "scope fits in four lines").toBeLessThanOrEqual(64);
      expect(after.surface).toBeLessThanOrEqual(after.scrollerClient + after.scope + 112);
    }

    const results = await new AxeBuilder({ page })
      .include(".dash")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);

    // To-do navigation must finish hydrating before reload or browser history.
    // URL changes alone precede the route commit and are not a readiness signal.
    const firstTodo = page.locator(".dash-todo-list a").first();
    const href = await firstTodo.getAttribute("href");
    expect(href).toMatch(/^\/admin\//);
    await firstTodo.click();
    await page.waitForURL((url) => url.pathname === href!.split("?")[0]);
    const destination = new URL(href!, "http://localhost:3002");
    const destinationTitle = destination.pathname.split("/").at(-1)!;
    const destinationHeading = page.getByRole("heading", {
      level: 1,
      name: new RegExp(`^${destinationTitle}$`, "i"),
    });
    await expect(destinationHeading).toBeVisible();
    for (const [key, value] of destination.searchParams) {
      expect(new URL(page.url()).searchParams.get(key)).toBe(value);
    }
    await page.reload();
    await expect(destinationHeading).toBeVisible();
    // Deep-links deliberately open a modal, making the shell menu inert.
    // Prove hydration inside it while preserving the original destination id.
    const modal = page.locator("dialog[open]");
    const keyParam = destination.searchParams.has("id")
      ? "id"
      : destination.searchParams.has("receipt")
        ? "receipt"
        : null;
    if (keyParam) {
      const expectedKey = destination.searchParams.get(keyParam)!;
      const earlySignals = await readDeepLinkReloadSignals(
        page,
        destination.pathname,
        keyParam,
        expectedKey,
      );
      try {
        await expect(modal).toBeVisible({ timeout: 5_000 });
      } catch (error) {
        const deadlineSignals = await readDeepLinkReloadSignals(
          page,
          destination.pathname,
          keyParam,
          expectedKey,
        );
        throw new Error(
          `Deep-link reload dialog stayed closed at 5s deadline (section=${destination.pathname}, early=${JSON.stringify(earlySignals)}, deadline=${JSON.stringify(deadlineSignals)})`,
          { cause: error },
        );
      }
      if (destination.pathname === "/admin/messages") {
        await expect(modal.locator(".adm-help-tip")).toHaveCount(0);
        await expect(modal.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
      }
      await modal.getByRole("button", { name: "History", exact: true }).click();
      await expect(modal.getByRole("button", { name: "Back", exact: true })).toBeVisible();
      await modal.getByRole("button", { name: "Back", exact: true }).click();
      await expect(modal).toBeVisible();
    } else {
      const help = page.getByRole("button", { name: /^Account menu/ });
      await help.click();
      await expect(
        page.getByRole("menuitem", {
          name: "Take a tour",
          exact: true,
        }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    }
    for (const [key, value] of destination.searchParams) {
      expect(new URL(page.url()).searchParams.get(key)).toBe(value);
    }
    // Back/Forward must walk the same history entry, not rebuild the dashboard.
    await page.goBack();
    await page.waitForURL((url) => url.pathname === "/admin");
    await page.locator(".dash-grid").waitFor();
    await page.goForward();
    await page.waitForURL((url) => url.pathname === href!.split("?")[0]);
    for (const [key, value] of destination.searchParams) {
      expect(new URL(page.url()).searchParams.get(key)).toBe(value);
    }
    await page.goto("/admin");
    await page.locator(".dash-grid").waitFor();
    await page.reload();
    await page.locator(".dash-grid").waitFor();
  }

  test("recent activity collapses real saves and stays bounded", async ({ page }) => {
    // Six writes complete in seconds. A longer budget previously concealed a
    // history/hydration race; every stage now has a bounded readiness assertion.
    test.setTimeout(120_000);
    await signIn(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await openDashboard(page);

    // Wall-clock titles repeat when the machine clock jumps backward, and
    // the shared audit log never forgets, so every title carries a random
    // suffix that a clock jump cannot reproduce. Titles stay short enough
    // that feed rows never wrap, so the height assertions measure row count,
    // not text length.
    const tag = `zz-DASH-${randomBytes(8).toString("hex")}`;
    const title = `${tag} ad`;
    let bodyError: unknown;
    let cleanupError: unknown;
    try {
      await test.step("six owned audited transitions and dashboard navigation", () =>
        runActivityDrill(page, { title }));
    } catch (error) {
      bodyError = error;
    } finally {
      try {
        await test.step("delete owned drill and restore corrections", async () => {
          await withCorrections(page, async () => deleteDrillRecord(page, title));
        });
      } catch (error) {
        cleanupError = error;
      }
    }
    if (bodyError && cleanupError)
      throw new AggregateError([bodyError, cleanupError], "DASH drill and cleanup both failed");
    if (bodyError) throw bodyError;
    if (cleanupError) throw cleanupError;
    await cdp.detach();
  });

  test("seven distinct activity rows stay bounded against a six-row baseline", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await openDashboard(page);
    const marker = `zz-DASH-${randomBytes(8).toString("hex")} b`;
    const titles: string[] = [];
    try {
      for (let index = 0; index < 6; index += 1) {
        const title = `${marker} ${index}`;
        titles.push(title);
        await createDrillRecord(page, title);
      }
      await openDashboard(page);
      // Settle webfonts before measuring: a font swap between the two
      // reads moves text by a full line and dwarfs the row-count signal.
      await page.evaluate(() => document.fonts.ready);
      const assertPreviewBounded = async () => {
        await expect(page.locator(".dash-activity-list > li")).toHaveCount(4);
        const bounds = await page.locator(".dash-activity").evaluate((surface) => {
          const scroller = surface.querySelector(".dash-scroll")!;
          return {
            body: scroller.clientHeight,
            spill: scroller.getBoundingClientRect().bottom - surface.getBoundingClientRect().bottom,
          };
        });
        expect(bounds.body).toBeGreaterThan(0);
        expect(bounds.spill).toBeLessThanOrEqual(1);
        if (page.viewportSize()!.width >= 768) expect(bounds.body).toBeLessThanOrEqual(361);
      };
      await assertPreviewBounded();
      await page.getByRole("button", { name: "View all", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: /recent activity/i });
      // Presence per owned title: each owned create must list its own row.
      // Shared-sandbox same-title rows from earlier runs may share this
      // 50-row dialog window, so presence (not an exact total) is the
      // load-bearing claim here; the height check below carries boundedness.
      // The dialog data is server-rendered, so no retry wait is needed; the
      // row texts ride along to diagnose any shared-sandbox surprise.
      for (const owned of titles) {
        const cells = dialog
          .locator("tbody tr:visible, .adm-scroll-list:visible > li")
          .filter({ hasText: owned });
        const texts = await cells.evaluateAll((elements) =>
          elements.map((element) => element.textContent ?? ""),
        );
        expect(texts.length, `rows for ${owned}:\n${texts.join("\n")}`).toBeGreaterThanOrEqual(1);
      }
      await page.keyboard.press("Escape");
      const title = `${marker} 6`;
      titles.push(title);
      await createDrillRecord(page, title);
      await openDashboard(page);
      await page.evaluate(() => document.fonts.ready);
      // Other lanes can change meeting titles and their wrapping between reads.
      // Bound the activity preview itself, then prove all seven in its full list.
      await assertPreviewBounded();
      await page.getByRole("button", { name: "View all", exact: true }).click();
      for (const owned of titles) {
        const cells = dialog
          .locator("tbody tr:visible, .adm-scroll-list:visible > li")
          .filter({ hasText: owned });
        const texts = await cells.evaluateAll((elements) =>
          elements.map((element) => element.textContent ?? ""),
        );
        expect(texts.length, `rows for ${owned}:\n${texts.join("\n")}`).toBeGreaterThanOrEqual(1);
      }
      await page.keyboard.press("Escape");
    } finally {
      await withCorrections(page, async () => {
        const failures: unknown[] = [];
        for (const title of titles) {
          try {
            await deleteDrillRecord(page, title);
          } catch (error) {
            failures.push(error);
          }
        }
        expect(failures, "every owned draft is deleted").toEqual([]);
      });
    }
  });

  test("spending fits tablet widths and narrow phones", async ({ page, context }) => {
    test.skip(
      test.info().project.name !== "chromium",
      "Width geometry runs once on desktop; stacking covers the small viewports.",
    );
    test.setTimeout(180_000);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await signIn(page);

    for (const width of [768, 834, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await openDashboard(page);
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflowX, `overflow at ${width}px`).toBeLessThanOrEqual(0);
      const rowsFit = await page.evaluate(() => {
        const surface = document.querySelector(".dash-spending")?.getBoundingClientRect();
        return [...document.querySelectorAll(".dash-spend-row")].map((element) => {
          const box = element.getBoundingClientRect();
          return {
            left: box.left - surface!.left,
            right: surface!.right - box.right,
            rowOverflow: element.scrollWidth - element.clientWidth,
          };
        });
      });
      expect(rowsFit.length).toBeGreaterThan(0);
      for (const row of rowsFit) {
        expect(row.left, `row inset at ${width}px`).toBeGreaterThanOrEqual(-1);
        expect(row.right, `row inset at ${width}px`).toBeGreaterThanOrEqual(-1);
        expect(row.rowOverflow, `row overflow at ${width}px`).toBeLessThanOrEqual(1);
      }
      const trackWidth = await page
        .locator(".dash-spend-track")
        .first()
        .evaluate((element) => element.getBoundingClientRect().width);
      expect(trackWidth, `bar track at ${width}px`).toBeGreaterThan(0);
    }

    // Long-category behavior on narrow phones: full names, no row overflow.
    for (const width of [320, 393]) {
      await page.setViewportSize({ width, height: 844 });
      await openDashboard(page);
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflowX, `overflow at ${width}px`).toBeLessThanOrEqual(0);
      const names = await page
        .locator(".dash-spend-name")
        .evaluateAll((elements) =>
          elements.map((element) => element.scrollWidth - element.clientWidth),
        );
      for (const overflow of names) {
        expect(overflow, `truncated label at ${width}px`).toBeLessThanOrEqual(1);
      }
      await page
        .locator(".dash-spend-name")
        .first()
        .evaluate((element) => {
          element.textContent =
            "A very long category name for a council activity and student training programme";
        });
      await page
        .locator(".dash-spend-amount")
        .first()
        .evaluate((element) => {
          element.textContent = "₱123,456,789,012,345.67";
        });
      const tracks = await page
        .locator(".dash-spend-track")
        .evaluateAll((elements) =>
          elements.map((element) => element.getBoundingClientRect().width),
        );
      expect(tracks.length).toBeGreaterThan(1);
      expect(Math.max(...tracks) - Math.min(...tracks), `bar tracks at ${width}px`).toBeLessThan(1);
      for (const selector of [".dash-spend-name", ".dash-spend-amount"]) {
        const dimensions = await page
          .locator(selector)
          .first()
          .evaluate((element) => ({
            overflow: element.scrollWidth - element.clientWidth,
            ellipsis: getComputedStyle(element).textOverflow,
          }));
        expect(dimensions.overflow, `${selector} at ${width}px`).toBeLessThanOrEqual(1);
        expect(dimensions.ellipsis).not.toBe("ellipsis");
      }
    }
  });

  test("activity dialog is accessible, fits both themes and restores focus", async ({ page }) => {
    test.setTimeout(240_000);
    await signIn(page);
    const widths =
      test.info().project.name === "chromium"
        ? [1440, 834, 390, 320]
        : [page.viewportSize()!.width];
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of widths) {
        await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
        await openDashboard(page);
        const out = `${process.cwd()}/tmp/admin-loop/shots-DASH/sol-${width}-${theme}`;
        const capture = test.info().project.name === "chromium";
        if (capture)
          await page.screenshot({
            path: `${out}-page.png`,
            fullPage: true,
            animations: "disabled",
          });
        const trigger = page.getByRole("button", {
          name: "View all",
          exact: true,
        });
        await trigger.click();
        const dialog = page.locator(".dash-activity dialog.adm-dialog");
        await expect(dialog).toBeVisible();
        // The dialog enters with a 220ms fade-and-scale. axe reads computed
        // colours, so sampling mid-animation sees a blended foreground and
        // reports a contrast failure for a state the dialog never rests in.
        // Wait for the enter beat to finish rather than sleeping a fixed time.
        await expect(dialog).toHaveCSS("opacity", "1");
        expect(await dialog.locator("tbody tr").count()).toBeLessThanOrEqual(50);
        const audit = await new AxeBuilder({ page })
          .include("dialog[open]")
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        expect(audit.violations, `open dialog at ${width} ${theme}`).toEqual([]);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        if (capture)
          await page.screenshot({
            path: `${out}-activity.png`,
            animations: "disabled",
          });
        const body = dialog.locator(".adm-dialog__body");
        const scrolls = await body.evaluate(
          (element) => element.scrollHeight > element.clientHeight + 1,
        );
        if (scrolls) {
          const content = dialog.getByRole("region", {
            name: "Recent activity list",
            exact: true,
          });
          await expect(content).toHaveAttribute("tabindex", "0");
          await content.focus();
          await page.keyboard.press("PageDown");
          await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
          await body.evaluate((element) => {
            element.scrollTop = 0;
          });
        }
        await expect(
          dialog.getByRole("button", { name: "About All recent activity", exact: true }),
        ).toHaveCount(0);
        await expect(dialog.locator(".adm-dialog__foot")).toHaveCount(0);
        await expect(dialog).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        // Collect restoration failures at every captured width/theme. Soft
        // assertions still fail this test and the matrix; they let the remaining
        // current screenshots be produced for the shared owner's diagnosis.
        await expect.soft(trigger).toBeFocused();
      }
    }
  });

  test("tablet widths, themes, stacking, and reduced motion", async ({ page }) => {
    test.skip(
      test.info().project.name !== "chromium",
      "Theme and motion matrix runs once on desktop; stacking covers the small viewports.",
    );
    test.setTimeout(180_000);
    await signIn(page);

    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 834, height: 1112 });
      await openDashboard(page);
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflowX, `overflow at 834px ${theme}`).toBeLessThanOrEqual(0);
      const order = await page
        .locator(".dash-grid section")
        .evaluateAll((sections) =>
          sections.map((section) => section.getAttribute("aria-label") ?? ""),
        );
      expect(order.slice(0, 2)).toEqual(["To do", "Next meetings"]);
    }

    // Actual stacked coordinates on a phone: one column, no overlaps.
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 390, height: 844 });
    await openDashboard(page);
    const stacked = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".dash-grid > div")].map((element) =>
        element.getBoundingClientRect(),
      );
      return {
        singleColumn: boxes.every((box, index) =>
          index === 0 ? true : Math.abs(box.left - boxes[0]!.left) <= 1,
        ),
        overlaps: boxes.slice(1).map((box, index) => box.top - boxes[index]!.bottom),
      };
    });
    expect(stacked.singleColumn).toBe(true);
    for (const gap of stacked.overlaps) {
      expect(gap).toBeGreaterThanOrEqual(-1);
    }

    // ART §5 keeps the dashboard rhythm at 24px on phones too.
    const phoneGap = await page.evaluate(() => {
      const greet = document.querySelector(".dash-greeting")?.getBoundingClientRect();
      const grid = document.querySelector(".dash-grid")?.getBoundingClientRect();
      return grid!.top - (greet!.top + greet!.height);
    });
    expect(Math.abs(phoneGap - 24)).toBeLessThanOrEqual(2);

    // Reduced motion keeps the bars visible at their final widths.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDashboard(page);
    const fills = await page.locator(".dash-spend-fill").evaluateAll((elements) =>
      elements.map((element) => ({
        width: (element as HTMLElement).style.width,
        transform: getComputedStyle(element).transform,
      })),
    );
    expect(fills.length).toBeGreaterThan(0);
    expect(fills[0]!.width).not.toBe("");
    expect(fills[0]!.transform).toBe("none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
  });

  test("stacks without overflow in dark mode on a phone", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 390, height: 844 });
    await openDashboard(page);

    await expect(page.locator(".dash-greeting__line")).toBeVisible();
    const order = await page
      .locator(".dash-grid section")
      .evaluateAll((sections) =>
        sections.map((section) => section.getAttribute("aria-label") ?? ""),
      );
    expect(order).toEqual(["To do", "Next meetings", "Spending this term", "Recent activity"]);

    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflowX).toBeLessThanOrEqual(0);
    }

    // No nested vertical scrollers inside phone blocks: document flow owns scrolling.
    const nested = await page.evaluate(() => {
      const bad: string[] = [];
      for (const element of document.querySelectorAll(".dash *")) {
        const style = getComputedStyle(element as HTMLElement);
        if (style.overflowY === "auto" || style.overflowY === "scroll") {
          const target = element as HTMLElement;
          if (target.scrollHeight - target.clientHeight > 1) {
            bad.push(`${target.tagName}.${(target.className as string).toString().split(" ")[0]}`);
          }
        }
      }
      return bad;
    });
    expect(nested).toEqual([]);

    // Meeting rows show only set parts, never a "not set" placeholder.
    await expect(page.getByText("Time not set", { exact: true })).toHaveCount(0);

    const results = await new AxeBuilder({ page })
      .include(".dash")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("manual welcome tour walks six steps to Close", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, true);
    await openDashboard(page);

    // The Menu step targets the shell nav-current anchor KIT3 added, so the
    // walkthrough has six steps.
    const count = 6;
    await expect(page.getByText(`Step 1 of ${count}`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
    for (const title of ["To do", "Spending", "Recent activity", "Menu", "Account menu"]) {
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(
        page.getByRole("dialog").getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    }
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText(`Step ${count} of ${count}`)).toBeHidden();
  });

  test("phone tour walks without resetting to desktop", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, true);
    await page.setViewportSize({ width: 390, height: 844 });
    await openDashboard(page);
    const tour = page.getByRole("dialog", { name: "Tour: dashboard", exact: true });

    // The kit resolves a visible navigation target, including the phone tab bar.
    await expect(page.getByText("Step 1 of 6")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
    for (const title of ["To do", "Spending", "Recent activity", "Menu", "Account menu"]) {
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(
        page.getByRole("dialog").getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    }
    const viewport = page.viewportSize();
    expect(viewport?.width).toBe(390);
    await page.getByRole("button", { name: "Close" }).click();
    // The phone tour has the same six steps as the desktop tour, so the last
    // step counter is "Step 6 of 6". Asserting a "Step 5 of 5" string here
    // would pass for the wrong reason: that text never exists at all.
    await expect(tour).toBeHidden();
    await expect(page.getByText("Step 6 of 6")).toBeHidden();
  });

  test("dashboard blocks align without gaps or overlaps", async ({ page }) => {
    test.skip(
      test.info().project.name !== "chromium",
      "Alignment geometry runs once on desktop; stacking covers the small viewports.",
    );
    test.setTimeout(120_000);
    await signIn(page);
    await openDashboard(page);

    await expectSameLeft([page.locator(".dash-todo"), page.locator(".dash-spending")]);

    // Every grid gap is 24px and no block overlaps another.
    const geometry = await page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`missing ${selector}`);
        return element.getBoundingClientRect();
      };
      const todo = box(".dash-todo");
      const meetings = box(".dash-meetings");
      const spending = box(".dash-spending");
      const activity = box(".dash-activity");
      return {
        columnGap: meetings.left - (todo.left + todo.width),
        rowGap: spending.top - (todo.top + todo.height),
        overlaps:
          spending.top - (todo.top + todo.height) < -1 ||
          activity.top - (meetings.top + meetings.height) < -1,
      };
    });
    expect(Math.abs(geometry.columnGap - 24)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.rowGap - 24)).toBeLessThanOrEqual(1);
    expect(geometry.overlaps).toBe(false);

    const audit = await new AxeBuilder({ page })
      .include(".dash")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
  });

  // A Recent activity list taller than its body must scroll INSIDE the block,
  // stay reachable by keyboard, and never spill past the card edge. A row whose
  // sentence wraps to two lines makes a five-row preview overflow, so the
  // assertion is "scrolls and is focusable", not "never scrolls".
  for (const width of [1440, 834]) {
    test(`recent activity stays reachable when it scrolls at ${width}px`, async ({ page }) => {
      test.skip(
        test.info().project.name !== "chromium",
        "Overflow geometry runs once on desktop; stacking covers the small viewports.",
      );
      test.setTimeout(120_000);
      await signIn(page);
      await page.setViewportSize({ width, height: 900 });
      await openDashboard(page);

      const block = await page.evaluate(() => {
        const surface = document.querySelector(".dash-activity");
        const scroller = surface?.querySelector(".dash-scroll");
        if (!surface || !scroller) throw new Error("missing the Recent activity block");
        const rows = Array.from(surface.querySelectorAll(".dash-activity-list > li"));
        const bounds = scroller.getBoundingClientRect();
        const surfaceBounds = surface.getBoundingClientRect();
        return {
          count: rows.length,
          scrolled: scroller.scrollHeight > scroller.clientHeight + 1,
          focusable: scroller.getAttribute("tabindex") === "0",
          labelled: scroller.getAttribute("aria-label") !== null,
          // Nothing may sit lower than the card edge.
          spill: bounds.bottom - surfaceBounds.bottom,
        };
      });
      expect(block.count).toBeGreaterThan(0);
      expect(block.count).toBeLessThanOrEqual(5);
      expect(block.focusable, `focusable when scrolled at ${width}px`).toBe(block.scrolled);
      expect(block.labelled).toBe(block.scrolled);
      expect(block.spill, `list past the card edge at ${width}px`).toBeLessThanOrEqual(1);

      const audit = await new AxeBuilder({ page })
        .include(".dash")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(audit.violations, `axe at ${width}px`).toEqual([]);
    });
  }

  test("dashboard guidance surfaces fit the viewport in both themes", async ({ page }) => {
    test.setTimeout(240_000);
    await signIn(page, true);
    await openDashboard(page);
    const tour = page.getByRole("dialog", {
      name: "Tour: dashboard",
      exact: true,
    });
    await expect(tour.getByRole("heading", { name: "Welcome", exact: true })).toBeVisible();
    await tour.getByRole("button", { name: "Close", exact: true }).click();
    const widths =
      test.info().project.name === "chromium"
        ? [1440, 834, 390, 320]
        : [page.viewportSize()!.width];
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of widths) {
        await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
        await openDashboard(page);
        const out = `${process.cwd()}/tmp/admin-loop/shots-DASH/sol-${width}-${theme}`;
        const capture = test.info().project.name === "chromium";
        const help = page.getByRole("button", { name: /^Account menu/ });
        await help.click();
        await page
          .getByRole("menuitem", {
            name: "Take a tour",
            exact: true,
          })
          .click();
        await expect(page.getByRole("menu", { name: "Account", exact: true })).toBeHidden();
        await expect(tour.getByRole("heading", { name: "Welcome", exact: true })).toBeVisible();
        const bounds = await tour.locator(".adm-tour__pop").boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        if (capture)
          await page.screenshot({
            path: `${out}-welcome.png`,
            animations: "disabled",
          });
        for (const [index, title] of [
          "To do",
          "Spending",
          "Recent activity",
          "Menu",
          "Account menu",
        ].entries()) {
          await tour.getByRole("button", { name: "Next", exact: true }).click();
          await expect(tour.getByRole("heading", { name: title, exact: true })).toBeVisible();
          await expect(tour.locator(".adm-tour__pop")).toHaveCSS("opacity", "1");
          const stepBox = await tour.locator(".adm-tour__pop").boundingBox();
          expect(stepBox!.x).toBeGreaterThanOrEqual(0);
          expect(stepBox!.x + stepBox!.width).toBeLessThanOrEqual(width);
          if (capture)
            await page.screenshot({
              path: `${out}-tour-${index + 2}.png`,
              animations: "disabled",
            });
        }
        await tour.getByRole("button", { name: "Close", exact: true }).click();
        await expect(tour).toBeHidden();
        await help.click();
        await expect(
          page.getByRole("menuitem", { name: "Take a tour", exact: true }),
        ).toBeVisible();
        const accountPanel = page.locator(".adm-popover__panel");
        // Audit final control colors after the finite entrance fade. Blended
        // intermediate pixels are not the settled menu's text contrast.
        await expect(accountPanel).toHaveCSS("opacity", "1");
        await expect
          .poll(() =>
            accountPanel.evaluate((panel) =>
              panel
                .getAnimations()
                .every((animation) => ["finished", "idle"].includes(animation.playState)),
            ),
          )
          .toBe(true);
        const audit = await new AxeBuilder({ page })
          .include(".adm-popover__panel")
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        expect(audit.violations).toEqual([]);
        await page.keyboard.press("Escape");
        for (const label of ["To do", "Next meetings", "Recent activity"]) {
          await expect(
            page.getByRole("button", { name: "About " + label, exact: true }),
          ).toHaveCount(0);
        }
        for (const label of ["Available balance"]) {
          const trigger = page.getByRole("button", {
            name: `About ${label}`,
            exact: true,
          });
          await trigger.click();
          const panel = page.getByRole("dialog", { name: label, exact: true });
          await expect(panel).toHaveCSS("opacity", "1");
          await expect(panel.locator(".adm-help-pop")).toHaveCSS("text-align", "start");
          const box = await panel.boundingBox();
          expect(box!.x, label).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width, label).toBeLessThanOrEqual(width);
          if (capture)
            await page.screenshot({
              path: `${out}-help-${label.toLowerCase().replaceAll(" ", "-")}.png`,
              animations: "disabled",
            });
          await page.keyboard.press("Escape");
          await expect(panel).toBeHidden();
          await expect(trigger).toBeFocused();
        }
      }
    }
  });

  test("focus returns to the account menu after closing its tour", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, true);
    await openDashboard(page);
    const tour = page.getByRole("dialog", { name: "Tour: dashboard", exact: true });
    await expect(tour).toBeVisible();
    await tour.getByRole("button", { name: "Close", exact: true }).click();
    await expect(tour).toBeHidden();
    await expect(page.getByRole("button", { name: /^Account menu/ })).toBeFocused();
  });

  test("read-only activity has no redundant help or footer and Escape restores focus", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await openDashboard(page);
    const trigger = page.getByRole("button", { name: "View all", exact: true });
    await trigger.click();
    const dialog = page.locator(".dash-activity dialog.adm-dialog");
    await expect(
      dialog.getByRole("button", { name: "About All recent activity", exact: true }),
    ).toHaveCount(0);
    await expect(dialog.locator(".adm-dialog__foot")).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});
