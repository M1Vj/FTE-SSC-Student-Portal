import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const out = "tmp/admin-loop/shots-PUBM/owner-regressions";
// The historical pill dimensions below are explicit expectations, independent
// of the checked-out implementation. CI's HEAD is the PR, not a baseline.

test.describe("local owner header crop evidence", () => {
  // Removing lane CSS and capturing paired crops is owner-local evidence.
  test.skip(!!process.env.CI, "local evidence capture; not a CI gate");
  test("owner header crops and outer boxes retain geometry at every requested width", async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    mkdirSync(out, { recursive: true });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const evidence: unknown[] = [];
    for (const width of [320, 390, 834, 1024, 1100, 1280, 1440]) {
      for (const theme of ["light", "dark"]) {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
        await page.goto("/", { waitUntil: "networkidle" });
        await expect(page.locator(".public-site-header")).toHaveAttribute(
          "data-public-shell-ready",
          "true",
        );
        await page.evaluate(() => document.fonts.ready);
        for (const scroll of [0, 500]) {
          await page.evaluate((y) => {
            document.documentElement.style.scrollBehavior = "auto";
            window.scrollTo(0, y);
          }, scroll);
          await expect
            .poll(() => page.locator(".public-site-header").getAttribute("data-scrolled"))
            .toBe(scroll ? "true" : null);
          const selectors = [
            ".public-site-header",
            ".public-header-inner",
            ".public-brand",
            ".public-brand-mark",
            ".public-nav",
            ".public-header-actions",
            ".public-theme-toggle-wrap",
            ".public-theme-toggle",
            ".public-menu-trigger",
          ];
          const measure = () =>
            page.evaluate(
              (sels) =>
                sels.map((selector) => {
                  const node = document.querySelector(selector)!;
                  const r = node.getBoundingClientRect(),
                    css = getComputedStyle(node);
                  return {
                    selector,
                    x: r.x,
                    y: r.y,
                    width: r.width,
                    height: r.height,
                    radius: css.borderRadius,
                    gap: css.gap,
                    display: css.display,
                  };
                }),
              selectors,
            );
          const current = await measure();
          const stem = `${info.project.name}-${width}-${theme}-${scroll ? "pill" : "top"}`;
          await page.screenshot({
            path: `${out}/${stem}-current.png`,
            clip: { x: 0, y: 0, width, height: 110 },
          });
          // Only this lane's appended theme-rendering rules differ from HEAD's
          // header CSS. Remove them in the test page, never in the shared tree.
          const removed = await page.evaluate(() => {
            const saved: Array<{ sheet: number; index: number; text: string }> = [];
            Array.from(document.styleSheets).forEach((sheet, sheetIndex) => {
              for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
                const rule = sheet.cssRules[i];
                if (
                  rule instanceof CSSStyleRule &&
                  rule.selectorText.startsWith(":root .reference-shell .public-site-header")
                ) {
                  saved.push({ sheet: sheetIndex, index: i, text: rule.cssText });
                  sheet.deleteRule(i);
                }
              }
            });
            return saved;
          });
          // If no lane rule were found, current and head would be the same
          // measurement and every assertion below would pass without comparing
          // anything, so the comparison itself has to be proven to have happened.
          expect.soft(removed.length, `${stem} lane rules removed`).toBeGreaterThan(0);
          const head = await measure();
          await page.screenshot({
            path: `${out}/${stem}-HEAD.png`,
            clip: { x: 0, y: 0, width, height: 110 },
          });
          for (let i = 0; i < head.length; i++) {
            for (const key of ["x", "y", "width", "height"] as const) {
              expect
                .soft(
                  Math.abs(current[i][key] - head[i][key]),
                  `${stem} ${head[i].selector} ${key}`,
                )
                .toBeLessThanOrEqual(1);
            }
            expect
              .soft(current[i].radius, `${stem} ${head[i].selector} radius`)
              .toBe(head[i].radius);
            expect.soft(current[i].gap, `${stem} ${head[i].selector} gap`).toBe(head[i].gap);
          }
          await page.evaluate((saved) => {
            for (const rule of saved.reverse())
              document.styleSheets[rule.sheet].insertRule(rule.text, rule.index);
          }, removed);
          const center = await page.locator(".public-theme-toggle").evaluate((node) => {
            const r = node.getBoundingClientRect(),
              // Both icons ship in the SSR markup and the theme picks the visible
              // one, so measure the one the reader can actually see.
              icons = Array.from(node.querySelectorAll("svg")).filter(
                (svg) => svg.getBoundingClientRect().width > 0,
              );
            if (icons.length !== 1)
              throw new Error(`expected one visible theme icon, found ${icons.length}`);
            const icon = icons[0].getBoundingClientRect();
            return {
              x: Math.abs(icon.x + icon.width / 2 - r.x - r.width / 2),
              y: Math.abs(icon.y + icon.height / 2 - r.y - r.height / 2),
              w: r.width,
              h: r.height,
            };
          });
          expect.soft(center.x, `${stem} icon center x`).toBeLessThanOrEqual(1);
          expect.soft(center.y, `${stem} icon center y`).toBeLessThanOrEqual(1);
          expect
            .soft(Math.min(center.w, center.h), `${stem} original touch target`)
            .toBeGreaterThanOrEqual(44);
          evidence.push({ stem, current, head, center });
        }
      }
    }
    writeFileSync(
      `${out}/${info.project.name}-header-HEAD-metrics.json`,
      JSON.stringify(evidence, null, 2),
    );
  });
});
test("owner header geometry and Spending Explorer toolbar retain original bounds", async ({
  page,
}) => {
  test.setTimeout(180_000);
  mkdirSync(out, { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const evidence: unknown[] = [];
  for (const width of [320, 390, 641, 834, 1024, 1100, 1120, 1121, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect(page.locator(".public-site-header")).toHaveAttribute("data-scrolled", "true");
    const header = await page.locator(".public-site-header").boundingBox();
    const viewport = await page.evaluate(() => document.documentElement.clientWidth);
    expect.soft(header!.width, `${width} stable header frame`).toBe(viewport);
    expect.soft(header!.height, `${width} stable header height`).toBe(76);
    const expected =
      viewport <= 1120
        ? Math.max(306, viewport - (viewport <= 820 ? 14 : 28))
        : Math.min(1160, viewport - 28);
    await expect
      .poll(
        async () =>
          Math.abs((await page.locator(".public-header-surface").boundingBox())!.width - expected),
        `${width} visible pill width`,
      )
      .toBeLessThanOrEqual(1);
    if (width <= 1120) {
      await expect.soft(page.locator(".public-nav"), `${width} compact nav`).toBeHidden();
      await expect
        .soft(page.locator(".public-menu-trigger"), `${width} compact trigger`)
        .toBeVisible();
    } else {
      await expect.soft(page.locator(".public-nav"), `${width} full nav`).toBeVisible();
      await expect.soft(page.locator(".public-menu-trigger"), `${width} full nav`).toBeHidden();
    }
    await page.screenshot({
      path: `${out}/header-${width}-${process.env.PUBM_OWNER_STAGE ?? "after"}.png`,
      clip: { x: 0, y: 0, width, height: 110 },
    });
    await page.locator(".funds-view-all").evaluate((b: HTMLButtonElement) => b.click());
    const dialog = page.locator(".funds-explorer-dialog");
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    const layout = await dialog.evaluate((d) => {
      const rect = (selector: string) => {
        const r = d.querySelector(selector)!.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom };
      };
      const list = d.querySelector(".funds-explorer-transactions-list")!;
      const csv = d.querySelector(".funds-csv-trigger")!;
      return {
        csvInToolbar: csv.parentElement!.classList.contains("funds-explorer-controls"),
        toolbar: rect(".funds-explorer-controls"),
        csv: rect(".funds-csv-trigger"),
        innerTitleCount: d.querySelectorAll(".funds-explorer-transactions-header").length,
        transactions: rect(".funds-explorer-transactions"),
        first: rect(".funds-transaction"),
        listScrollTop: list.scrollTop,
      };
    });
    if (width >= 641) {
      expect.soft(layout.csvInToolbar, `${width} CSV in original toolbar`).toBe(true);
      expect
        .soft(Math.abs(layout.csv.y - (layout.toolbar.y + 14)), `${width} CSV alignment`)
        .toBeLessThanOrEqual(1);
      expect.soft(layout.listScrollTop, `${width} first row begins at top`).toBe(0);
      // P23 explicitly removes HEAD's redundant inner title after restoration.
      expect.soft(layout.innerTitleCount, `${width} single dialog title`).toBe(0);
      expect
        .soft(layout.first.y - layout.toolbar.bottom, `${width} original transaction padding`)
        .toBeLessThanOrEqual(19);
      expect
        .soft(layout.first.y, `${width} first row not clipped`)
        .toBeGreaterThanOrEqual(layout.toolbar.bottom);
    }
    evidence.push({ width, header, expected, layout });
    await page.screenshot({
      path: `${out}/spending-${width}-${process.env.PUBM_OWNER_STAGE ?? "after"}.png`,
    });
  }
  writeFileSync(
    `${out}/metrics-${process.env.PUBM_OWNER_STAGE ?? "after"}.json`,
    JSON.stringify(evidence, null, 2),
  );
});
