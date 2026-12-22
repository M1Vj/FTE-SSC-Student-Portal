import { expect, test, type Locator, type Page } from "@playwright/test";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixturePublicBoardRepository } from "../../src/domain/public-board-fixture";
import type { PublicBoardReady } from "../../src/domain/public-board";
import { testTempPath } from "../fixtures/temporary-directory";
import type { PinnedDialogProps } from "./helpers/r8-pinned-dialogs";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

const phase = process.env.R8_SHOTS === "before" ? "before" : "after";
const directory = testTempPath("fte-orc/r8");
const shots = `${directory}/shots`;
const home = "/?term=ay-2026-2027-first-semester";
const pinnedDataPath = `${directory}/pinned-public-dialog-props.json`;
const pinnedHome = "/r8-dialog-screenshots?term=ay-2026-2027-first-semester";

function serializePinnedProps(props: unknown) {
  return JSON.stringify(props, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

async function pinPublicDialogProps(page: Page) {
  const props = await page.evaluate(() => {
    const read = (id: string) => {
      const element = document.getElementById(id)!;
      const key = Object.keys(element).find((value) => value.startsWith("__reactFiber"))!;
      type Fiber = {
        memoizedProps?: { publication?: unknown; term?: unknown };
        return?: Fiber;
      };
      let fiber = (element as unknown as Record<string, Fiber>)[key];
      while (fiber) {
        const props = fiber.memoizedProps;
        if (props?.publication && props.term) {
          return { publication: props.publication, term: props.term };
        }
        fiber = fiber.return!;
      }
      throw new Error(`Public component props unavailable for ${id}`);
    };
    return { funds: read("funds"), officers: read("officers") };
  });
  const serialized = serializePinnedProps(props);
  const hash = createHash("sha256").update(serialized).digest("hex");
  if (process.env.R8_PIN_PUBLIC_DATA === "1") {
    await mkdir(directory, { recursive: true });
    await writeFile(pinnedDataPath, serialized + "\n");
    await writeFile(`${directory}/pinned-public-dialog-props-${hash}.json`, serialized + "\n");
  }
  return hash;
}

async function installPinnedDialogRoute(page: Page) {
  const props = JSON.parse(await readFile(pinnedDataPath, "utf8")) as PinnedDialogProps;
  const require = createRequire(import.meta.url);
  const viteRequire = createRequire(require.resolve("vitest/package.json"));
  const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href);
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: resolve("tests/e2e/helpers/r8-pinned-dialogs.tsx"),
        name: "R8PinnedDialogs",
        formats: ["iife"],
      },
    },
    resolve: { alias: { "@": resolve("src") } },
  });
  const output = Array.isArray(result) ? result[0].output : result.output;
  const bundle = output.find((file: { type: string }) => file.type === "chunk").code;
  await page.goto(home);
  const shell = await page.evaluate(() => ({
    styles: [...document.querySelectorAll('link[rel="stylesheet"]')]
      .map((link) => link.outerHTML)
      .join(""),
    htmlClass: document.documentElement.className,
    bodyClass: document.body.className,
  }));
  await page.route("**/r8-dialog-screenshots?**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en" class="${shell.htmlClass}"><head>${shell.styles}<script>document.documentElement.dataset.theme=localStorage.getItem("fte-ssc-theme")||"light"</script></head><body class="${shell.bodyClass}"><main class="public-experience reference-shell"><div id="r8-pinned-dialogs"></div></main><script>${bundle.replaceAll("</script", "<\\/script")};R8PinnedDialogs.mount(${JSON.stringify(props).replaceAll("<", "\\u003c")})</script></body></html>`,
    }),
  );
  return createHash("sha256").update(serializePinnedProps(props)).digest("hex");
}

async function readySearch(page: Page) {
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  await expect(page.locator(".project-showcase-track")).toHaveAttribute(
    "data-motion-ready",
    "true",
  );
  await page.waitForFunction(() => {
    const input = document.getElementById("searchInput");
    return input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
  });
  return page.getByRole("searchbox", { name: "Search projects", exact: true });
}

async function officer(page: Page, source = home) {
  const viewport = page.viewportSize();
  const shortWindow = viewport !== null && viewport.height < 500;
  if (shortWindow) await page.setViewportSize({ ...viewport, height: 758 });
  await page.goto(`${source}#officers`);
  const trigger = page.locator("#officersRail .officer-card[data-index='0'] .officer-name-link");
  await trigger.click();
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  if (shortWindow) await page.setViewportSize(viewport);
  await dialog.locator("#dialogMetricToggle").click();
  await expect(dialog.locator("#attendanceList > li").first()).toBeVisible();
  return dialog;
}

async function spending(page: Page, source = home) {
  await page.goto(`${source}#funds`);
  await page.getByRole("button", { name: /^All spending \(/ }).click();
  const dialog = page.getByRole("dialog", { name: "Spending explorer" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  return dialog;
}

async function wheelOver(page: Page, area: Locator, delta: number) {
  const point = await area.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    for (const row of element.querySelectorAll("#attendanceList > li, [data-funds-transaction]")) {
      const rect = row.getBoundingClientRect();
      const top = Math.max(rect.top, bounds.top, 0);
      const bottom = Math.min(rect.bottom, bounds.bottom, innerHeight);
      if (bottom - top > 8) return { x: rect.left + rect.width / 2, y: (top + bottom) / 2 };
    }
    return { x: bounds.left + bounds.width / 2, y: bounds.top + Math.min(bounds.height / 2, 60) };
  });
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, delta);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

for (const width of [500, 1180]) {
  for (const theme of ["light", "dark"]) {
    test(`issue screenshots ${width} ${theme}`, async ({ page }) => {
      test.setTimeout(90_000);
      await mkdir(shots, { recursive: true });
      await page.setViewportSize({ width, height: 758 });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      const pinned = phase === "after" && process.env.R8_PINNED_SHOTS === "1";
      let dataHash = pinned ? await installPinnedDialogRoute(page) : undefined;
      const shot = async (issue: number, what: string) => {
        const path = `${shots}/${issue}-${what}-${width}-${theme}-${phase}.png`;
        await page.evaluate(() => document.fonts.ready);
        await page
          .locator("dialog[open] img")
          .evaluateAll((images) =>
            Promise.all(
              images.map((image) => (image as HTMLImageElement).decode().catch(() => {})),
            ),
          );
        await page.screenshot({ path });
        await appendFile(
          `${shots}/manifest.jsonl`,
          JSON.stringify({
            path,
            url: page.url(),
            width,
            height: 758,
            theme,
            phase,
            ...(issue === 110 || what === "officer-arrow" ? { dataHash } : {}),
            ...(issue === 110 ? { morphPhase: "open" } : {}),
          }) + "\n",
        );
      };
      const profile = await officer(page, pinned ? pinnedHome : home);
      if (phase === "before") dataHash = await pinPublicDialogProps(page);
      await shot(110, "officer");
      await profile.getByRole("button", { name: "Close", exact: true }).click();
      await spending(page, pinned ? pinnedHome : home);
      await shot(110, "spending");
      await page.keyboard.press("Escape");
      await page.goto("about:blank");
      await page.goto(`${home}#projects`);
      await (await readySearch(page)).fill("zzzz-no-matching-project");
      await expect(page.locator("#emptyState")).toBeVisible();
      await shot(111, "project-recovery");
      if (phase === "after") {
        expect((await page.locator("#resetSearch").boundingBox())!.height).toBeGreaterThanOrEqual(
          44,
        );
      }
      await page.locator("#searchClear").click();
      await page
        .locator('.project-showcase-card[data-active="true"] .project-card-title-link')
        .first()
        .scrollIntoViewIfNeeded();
      await shot(111, "carousel-arrow");
      await page.goto(`${pinned ? pinnedHome : home}#officers`);
      await page.locator("#officersRail .officer-card[data-index='0']").scrollIntoViewIfNeeded();
      await shot(111, "officer-arrow");
      await page.goto("/contact");
      await shot(111, "contact-arrow");
      await page.goto("/projects");
      await page.locator(".all-projects-link").first().scrollIntoViewIfNeeded();
      await shot(111, "index-arrow");
      await page.goto("/projects/peer-tutoring-circles?term=ay-2025-2026-second-semester");
      await page.locator(".public-project-doc button").first().click();
      await expect(page.locator("dialog.public-document-viewer-dialog[open]")).toHaveAttribute(
        "data-morph-phase",
        "open",
      );
      await shot(111, "document-arrow");
    });
  }
}

for (const [width, height] of [
  [500, 758],
  [640, 758],
  [641, 758],
  [1180, 758],
  [1280, 758],
  [500, 400],
]) {
  test(`officer rows wheel and keyboard at ${width}x${height} (#110)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const dialog = await officer(page);
    const panel = dialog.locator(".dialog-panel");
    const last = dialog.locator("#attendanceList > li").last();
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    const background = await page.evaluate(() => scrollY);
    await wheelOver(page, panel, -10000);
    await expect.poll(() => panel.evaluate((e) => e.scrollTop)).toBe(0);
    await wheelOver(page, panel, 10000);
    await expect.poll(() => panel.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    await expect(last).toBeInViewport();
    await expect(close).toBeInViewport();
    expect(await page.evaluate(() => scrollY)).toBe(background);
    expect(await dialog.evaluate((e) => e.scrollTop)).toBe(0);
    await dialog.locator("#dialogMetricToggle").focus();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await expect(close).toBeInViewport();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.locator("#dialogMetricToggle")).toBeFocused();
    await expect(dialog.locator("#dialogMetricToggle")).toBeInViewport();
    await dialog.locator("#dialogMetricToggle").click();
    await dialog.locator("#dialogMetricToggle").click();
    await wheelOver(page, panel, 10000);
    await expect(last).toBeInViewport();
  });

  test(`spending rows wheel and keyboard at ${width}x${height} (#110)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const dialog = await spending(page);
    const list = dialog.locator("[data-funds-evidence-scroll]");
    if (width >= 641) {
      await expect(list).toHaveCSS("max-height", "none");
      const geometry = await list.evaluate((element) => ({
        height: element.clientHeight,
        bottomGap:
          element.closest(".funds-explorer-dialog-content")!.getBoundingClientRect().bottom -
          element.getBoundingClientRect().bottom,
      }));
      expect(geometry.height > 400 || Math.abs(geometry.bottomGap) <= 32).toBe(true);
    }
    const rows = list.locator("[data-funds-transaction]");
    const count = await rows.count();
    expect(count).toBeGreaterThan(1);
    const background = await page.evaluate(() => scrollY);
    await wheelOver(page, list, 10000);
    await expect.poll(() => list.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    await expect(rows.last()).toBeInViewport();
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await expect(close).toBeInViewport();
    expect(await page.evaluate(() => scrollY)).toBe(background);
    expect(await dialog.evaluate((e) => e.scrollTop)).toBe(0);
    await close.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(rows.last().locator("a")).toBeFocused();
    await expect(rows.last().locator("a")).toBeInViewport();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await expect(close).toBeInViewport();
    await wheelOver(page, list, -10000);
    await expect.poll(() => list.evaluate((e) => e.scrollTop)).toBe(0);
    await dialog.getByRole("searchbox").fill("no-such-spending-record");
    await expect(rows).toHaveCount(0);
    await dialog.getByRole("searchbox").fill("");
    await expect(rows).toHaveCount(count);
  });
}

test("Feedback retains bounded contained body scrolling (#110)", async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 758 });
  await page.goto("/");
  await (await showFeedbackLauncher(page)).click();
  const body = page.locator("#public-feedback-dialog .feedback-body");
  await expect(body).toHaveCSS("overscroll-behavior-y", "contain");
  await wheelOver(page, body, 10000);
  await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
});

test("14 spending records scroll under native wheel at 500x758 (#110)", async ({ page }) => {
  const require = createRequire(import.meta.url);
  const viteRequire = createRequire(require.resolve("vitest/package.json"));
  const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href);
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: resolve("tests/e2e/helpers/r8-spending-fixture.tsx"),
        name: "R8Spending",
        formats: ["iife"],
      },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
    resolve: { alias: { "@": resolve("src") } },
  });
  const output = Array.isArray(result) ? result[0].output : result.output;
  const bundle = output.find((file: { type: string }) => file.type === "chunk").code;
  await page.setViewportSize({ width: 500, height: 758 });
  await page.goto(home);
  const styles = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) => links.map((link) => link.outerHTML).join(""));
  await page.route("**/r8-spending-harness", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head>${styles}</head><body><main class="public-experience reference-shell"><div id="r8-spending-root"></div></main></body></html>`,
    }),
  );
  const board = await fixturePublicBoardRepository.getPublicBoard();
  if (board.state !== "ready") throw new Error("Expected fixture board");
  await page.goto("/r8-spending-harness");
  await page.addScriptTag({ content: bundle });
  await page.evaluate((value) => {
    (
      window as unknown as { R8Spending: { mount: (board: PublicBoardReady) => void } }
    ).R8Spending.mount(value);
  }, board);
  await page.getByRole("button", { name: "All spending (14)", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spending explorer" });
  const list = dialog.locator("[data-funds-evidence-scroll]");
  const rows = list.locator("[data-funds-transaction]");
  await expect(rows).toHaveCount(14);
  await wheelOver(page, list, 10000);
  await expect.poll(() => list.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await expect(rows.last()).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeInViewport();
});

for (const theme of ["light", "dark"]) {
  test(`project recovery and one keyboard-accessible clear in ${theme} (#111)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 500, height: 758 });
    await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    await page.goto(`${home}#projects`);
    const search = await readySearch(page);
    await search.fill("zzzz-no-matching-project");
    const clear = page.getByRole("button", { name: "Clear project search", exact: true });
    await expect(clear).toHaveCount(1);
    const box = (await clear.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(await clear.evaluate((e) => e.closest("label"))).toBeNull();
    const reset = page.getByRole("button", { name: "Reset filters", exact: true });
    expect((await reset.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.locator("#emptyState").evaluate((e) => getComputedStyle(e).backgroundColor),
    ).toBe(
      await page.locator("#emptyState").evaluate((e) => {
        const probe = document.createElement("span");
        probe.style.backgroundColor = "var(--ds-surface-muted)";
        e.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      }),
    );
    await reset.click();
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await search.fill("zzzz-no-matching-project");
    await search.press("Tab");
    await expect(clear).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await search.fill("zzzz-no-matching-project");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(clear).toHaveCount(0);
  });
}

test("all five action sites render decorative SVG arrows (#111)", async ({ page }) => {
  const check = async (site: Locator) => {
    await expect(site.locator("svg[data-action-arrow]")).toHaveAttribute("aria-hidden", "true");
    expect(await site.textContent()).not.toContain("↗");
  };
  await page.goto("/contact");
  await check(page.getByRole("link", { name: "See the officers" }));
  await page.goto(`${home}#projects`);
  await check(
    page.locator('.project-showcase-card[data-active="true"] .project-card-title-link').first(),
  );
  await check(page.locator("#officersRail .officer-card[data-index='0'] .officer-name-link"));
  await page.goto("/projects");
  await check(page.locator(".all-projects-link").first());
  await page.goto("/projects/peer-tutoring-circles?term=ay-2025-2026-second-semester");
  await page.locator(".public-project-doc button").first().click();
  await check(page.locator("dialog[open]").getByRole("link", { name: /Open original file/ }));
});
