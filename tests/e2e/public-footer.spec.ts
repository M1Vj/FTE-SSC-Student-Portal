import { expect, test } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

test.use({ trace: "off", screenshot: "off", video: "off" });

test("public footer keeps its statement centred and contained at every viewport", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    for (const width of [1440, 834, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const footer = page.locator("footer.public-footer");
      const statement = footer.locator(".public-footer-statement");
      await footer.scrollIntoViewIfNeeded();
      await expect(statement).toBeVisible();
      await expect(statement).toHaveCSS("text-align", "center");
      await expect(statement.locator(".reveal-line")).toHaveCount(2);
      await expect(statement.locator("em")).toHaveCount(2);
      expect(
        await statement
          .locator("em")
          .evaluateAll((elements) => elements.map((element) => getComputedStyle(element).display)),
      ).toEqual(["block", "block"]);
      const metrics = await statement.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          width: window.innerWidth,
          overflow: element.scrollWidth - element.clientWidth,
          text: Array.from(element.querySelectorAll(".reveal-line"))
            .map((line) => line.textContent?.replace(/\s+/g, " ").trim())
            .join(" "),
          label: element.getAttribute("aria-label"),
        };
      });
      expect(metrics.left).toBeGreaterThanOrEqual(0);
      expect(metrics.right).toBeLessThanOrEqual(metrics.width);
      expect(metrics.overflow).toBeLessThanOrEqual(1);
      expect(metrics.label).toBe(metrics.text);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      const audit = await new AxeBuilder({ page })
        .include("footer.public-footer")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(audit.violations).toEqual([]);
      if (info.project.name === "chromium")
        await footer.screenshot({
          path: `tmp/admin-loop/shots-SET/public-footer-${width}-${theme}.png`,
        });
    }
  }
  expect(pageErrors).toEqual([]);
});

test("the served footer statement stays centred, accent-marked and overflow-free", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  // The shared sandbox serves whatever copy the last writer left, so this
  // asserts the invariants that hold for ANY copy. The brief's exact scenario
  // (the default statement paints four visual lines with two and four
  // accented) is proved deterministically in tests/public-footer-statement.test.ts,
  // where the settings are controlled rather than inherited.
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    for (const width of [1440, 834, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const footer = page.locator("footer.public-footer");
      const statement = footer.locator(".public-footer-statement");
      await footer.scrollIntoViewIfNeeded();
      await expect(statement).toBeVisible();
      await expect(statement).toHaveCSS("text-align", "center");
      // Two accent runs, and they are the second and fourth source lines.
      const shape = await statement.evaluate((element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const runs: { accented: boolean; text: string }[] = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.textContent?.trim()) continue;
          runs.push({
            accented: node.parentElement?.tagName === "EM",
            text: node.textContent.replace(/\s+/g, " ").trim(),
          });
        }
        return {
          runs,
          label: element.getAttribute("aria-label")?.replace(/\s+/g, " ").trim() ?? "",
          overflow: element.scrollWidth - element.clientWidth,
          centred:
            Math.abs(
              (element.getBoundingClientRect().left + element.getBoundingClientRect().right) / 2 -
                window.innerWidth / 2,
            ) <= 1,
        };
      });
      expect(shape.runs.length, `four statement runs at ${width}px`).toBe(4);
      expect(
        shape.runs.map((run) => run.accented),
        "the second and fourth lines carry the accent",
      ).toEqual([false, true, false, true]);
      expect(shape.label, "aria-label is the whole sentence").toBe(
        shape.runs.map((run) => run.text).join(" "),
      );
      expect(shape.overflow, `no overflow at ${width}px`).toBeLessThanOrEqual(1);
      expect(shape.centred, `statement centred at ${width}px`).toBe(true);
      if (info.project.name === "chromium")
        await footer.screenshot({
          path: `tmp/admin-loop/shots-SET/public-footer-served-${width}-${theme}.png`,
        });
    }
  }
});

test("the legal links row sits centred under the statement at every viewport", async ({ page }) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  for (const width of [1440, 834, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const footer = page.locator("footer.public-footer");
    const links = footer.locator(".public-footer-links");
    await footer.scrollIntoViewIfNeeded();
    await expect(links).toBeVisible();
    const geometry = await links.evaluate((element) => {
      const row = element.getBoundingClientRect();
      const content = element.closest(".public-footer-inner")?.getBoundingClientRect();
      const rowCentre = row.left + row.width / 2;
      const contentCentre = content ? content.left + content.width / 2 : rowCentre;
      return {
        rowCentre,
        contentCentre,
        delta: Math.abs(rowCentre - contentCentre),
        justify: getComputedStyle(element).justifyContent,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(geometry.justify, `centred at ${width}px`).toBe("center");
    expect(
      geometry.delta,
      `row centre within 1px of the footer centre at ${width}px`,
    ).toBeLessThanOrEqual(1);
    expect(geometry.overflow, `no horizontal overflow at ${width}px`).toBe(0);
  }
  expect(pageErrors).toEqual([]);
});
