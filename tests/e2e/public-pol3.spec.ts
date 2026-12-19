import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const currentTerm = "ay-2026-2027-first-semester";
const pastTerm = "ay-2025-2026-second-semester";

async function paintedContrast(page: Page, target: Locator) {
  const { color, clip, inlineColor } = await target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rect = range.getBoundingClientRect();
    return {
      color: getComputedStyle(el)
        .color.match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number),
      clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      inlineColor: (el as HTMLElement).style.color,
    };
  });
  let pixels: Buffer;
  try {
    await target.evaluate((el) => ((el as HTMLElement).style.color = "transparent"));
    pixels = await page.screenshot({ clip, animations: "disabled", scale: "css" });
  } finally {
    await target.evaluate((el, value) => ((el as HTMLElement).style.color = value), inlineColor);
  }
  return page.evaluate(
    async ({ image, foreground }) => {
      const bitmap = new Image();
      bitmap.src = image;
      await bitmap.decode();
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const luminance = (rgb: number[]) =>
        rgb
          .map((n) => {
            const c = n / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          })
          .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      const fg = luminance(foreground);
      let minimum = Infinity;
      for (let i = 0; i < data.length; i += 4) {
        const bg = luminance([data[i], data[i + 1], data[i + 2]]);
        minimum = Math.min(minimum, (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05));
      }
      return minimum;
    },
    { image: `data:image/png;base64,${pixels.toString("base64")}`, foreground: color },
  );
}

for (const theme of ["light", "dark"] as const) {
  for (const width of [1440, 390]) {
    test(`projects empty state is readable and resets with focus at ${width} in ${theme}`, async ({
      browser,
      baseURL,
    }) => {
      const context = await browser.newContext({
        baseURL,
        viewport: { width, height: 900 },
        hasTouch: width === 390,
        reducedMotion: "reduce",
        colorScheme: theme,
      });
      const page = await context.newPage();
      try {
        await page.goto(`/projects?term=${currentTerm}`);
        await expect(page.locator("header.public-site-header")).toHaveAttribute(
          "data-public-shell-ready",
          "true",
        );
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const search = page.getByRole("searchbox", { name: "Search all projects" });
        const cards = page.locator(".all-projects-card");
        const total = await cards.count();
        expect(total).toBeGreaterThan(0);
        await page.getByRole("button", { name: /^Ongoing projects/u }).click();
        await search.fill("zzzz-pol3-no-match");
        const empty = page.locator(".all-projects-empty");
        await expect(empty).toContainText("No projects match these filters.");
        const reset = empty.getByRole("button", { name: "Reset filters" });
        const box = (await reset.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(width === 390 ? 44 : 40);
        const parent = (await empty.boundingBox())!;
        expect(Math.abs(box.x + box.width / 2 - parent.x - parent.width / 2)).toBeLessThan(1);
        const contrast = await new AxeBuilder({ page })
          .include(".all-projects-empty")
          .withRules(["color-contrast"])
          .analyze();
        expect(contrast.violations).toEqual([]);
        expect(await paintedContrast(page, empty.locator("span"))).toBeGreaterThanOrEqual(4.5);
        expect(await paintedContrast(page, reset)).toBeGreaterThanOrEqual(4.5);
        await reset.focus();
        await reset.press("Enter");
        await expect(cards).toHaveCount(total);
        await expect(search).toHaveValue("");
        await expect(search).toBeFocused();
        await expect(page.getByRole("button", { name: /^All projects/u })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      } finally {
        await context.close();
      }
    });
  }

  for (const width of [360, 390, 430]) {
    test(`header labels fit after changing semesters at ${width} in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto(`/?term=${currentTerm}`);
      const header = page.locator("header.public-site-header");
      await expect(header).toHaveAttribute("data-public-shell-ready", "true");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      for (const [term, name, group] of [
        [currentTerm, "First Semester", "AY 2026–27"],
        [pastTerm, "Second Semester", "AY 2025–26"],
        [currentTerm, "First Semester", "AY 2026–27"],
      ]) {
        if (!page.url().includes(term)) {
          await header.locator(".term-selector-trigger").click();
          await page
            .getByRole("group", { name: group, exact: true })
            .getByRole("option")
            .filter({ hasText: name })
            .click();
          await expect(page).toHaveURL(new RegExp(`term=${term}`, "u"));
        }
        await expect(header.locator(".term-selector-name-token")).toHaveText(name);
        for (const selector of [
          ".public-brand-copy strong",
          ".term-selector-value",
          ".term-selector-name-token",
          ".term-selector-year-token",
        ]) {
          const label = header.locator(selector);
          await expect(label).toBeVisible();
          expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
            1,
          );
          expect(
            await label.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
          ).toBeGreaterThanOrEqual(12);
        }
        for (const selector of [".public-menu-trigger", ".public-theme-toggle"]) {
          const box = (await header.locator(selector).boundingBox())!;
          expect(box.width).toBe(44);
          expect(box.height).toBe(44);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
        const boxes = await header
          .locator(
            ".public-brand, .term-selector-trigger, .public-theme-toggle, .public-menu-trigger",
          )
          .evaluateAll((nodes) =>
            nodes.map((el) => {
              const r = el.getBoundingClientRect();
              return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
            }),
          );
        for (let i = 1; i < boxes.length; i++)
          expect(boxes[i].left).toBeGreaterThanOrEqual(boxes[i - 1].right);
        expect(boxes.every((box) => box.top >= 0 && box.bottom <= 76)).toBe(true);
      }
    });
  }
}
