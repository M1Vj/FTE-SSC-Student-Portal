import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { installTestOfficerPhoto } from "./helpers/officer-photo";

for (const width of [1440, 390]) {
  for (const theme of ["light", "dark"] as const) {
    for (const reducedMotion of ["reduce", "no-preference"] as const) {
      test(`semester keyboard focus remains visible at ${width}px in ${theme}, ${reducedMotion}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: theme, reducedMotion });
        await page.goto("/");
        const trigger = page.locator(".term-selector-trigger");
        await trigger.focus();
        await page.keyboard.press("Enter");
        const menu = page.getByRole("listbox");
        await expect(menu).toBeFocused();
        const indicator = await menu.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            visible: element.matches(":focus-visible"),
            width: parseFloat(style.outlineWidth),
            style: style.outlineStyle,
            color: style.outlineColor,
          };
        });
        expect(indicator.visible).toBe(true);
        expect(indicator.width).toBeGreaterThanOrEqual(2);
        expect(indicator.style).toBe("solid");
        expect(indicator.color).not.toBe("rgba(0, 0, 0, 0)");
        await page.keyboard.press("ArrowDown");
        await expect(menu).toBeFocused();
        await expect(menu).toHaveAttribute("aria-activedescendant", /.+/);
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
        await expect(trigger).toBeFocused();
      });
    }
  }
}

test("settings text fields retain a visible keyboard focus indicator", async ({ page }) => {
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/settings");
  const fields = page.locator(
    '.admin-settings-form input:not([type="hidden"]):not([type="checkbox"]), .admin-settings-form textarea, .admin-settings-form select',
  );
  expect(await fields.count()).toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  let checked = 0;
  for (const field of await fields.all()) {
    if (!(await field.isVisible()) || !(await field.isEnabled())) continue;
    checked++;
    await field.focus();
    const indicator = await field.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        visible: element.matches(":focus-visible"),
        width: parseFloat(style.outlineWidth),
        style: style.outlineStyle,
      };
    });
    expect(indicator.visible).toBe(true);
    expect(indicator.width).toBeGreaterThanOrEqual(2);
    expect(indicator.style).toBe("solid");
  }
  expect(checked).toBeGreaterThan(0);
});

test("the officer email can only wrap before the @", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#officers");
  await page.locator(".officer-card[data-index='0'] .officer-name-link").click();
  const email = page.locator("#profileDialog #dialogEmail");
  await expect(email).toBeVisible();
  const shape = await email.evaluate((node) => ({
    text: node.textContent,
    href: node.getAttribute("href"),
    breaks: node.querySelectorAll("wbr").length,
    afterBreak: node.querySelector("wbr")?.nextSibling?.textContent ?? "",
  }));
  expect(shape.breaks).toBe(1);
  expect(shape.afterBreak.startsWith("@")).toBe(true);
  expect(shape.href).toBe(`mailto:${shape.text}`);
});

for (const width of [1440, 390]) {
  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    test(`officer names keep a 44px hit area at ${width}px, ${reducedMotion}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion });
      await page.goto("/#officers");
      const button = page.locator(".officer-card[data-index='0'] .officer-name-link");
      await expect(button).toBeVisible();
      await expect
        .poll(async () => (await button.boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(44);
      await button.click();
      await expect(page.locator("#profileDialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(button).toBeFocused();
    });
  }

  test(`officer portrait loading preserves reserved boxes at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const photo = await installTestOfficerPhoto(page);
    let releaseImages!: () => void;
    const held = new Promise<void>((resolve) => {
      releaseImages = resolve;
    });
    await page.route(`**${photo.source}`, async (route) => {
      await held;
      await route.continue();
    });
    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const officers = page.locator("#officers");
      await officers.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      const portrait = officers.locator(".officer-card[data-index='0'] .portrait-wrap img");
      await expect(portrait).toHaveCount(1);
      await expect(portrait).toHaveJSProperty("naturalWidth", 0);
      await officers.locator(".officer-card[data-index='0'] .officer-name-link").click();
      const dialog = page.locator("#profileDialog");
      await expect(dialog).toBeVisible();
      const dialogImage = dialog.locator("#dialogImage");
      await expect(dialogImage).toHaveAttribute("alt", /^Portrait of .+/);
      await expect(dialogImage).toHaveJSProperty("naturalWidth", 0);
      const before = await dialogImage.boundingBox();
      const cardBefore = await portrait.boundingBox();
      expect(before?.height).toBeGreaterThan(0);
      expect(cardBefore?.height).toBeGreaterThan(0);
      await page.evaluate(() => {
        const state = window as typeof window & { portraitLoadCls?: number };
        state.portraitLoadCls = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            state.portraitLoadCls! += (entry as PerformanceEntry & { value: number }).value;
          }
        }).observe({ type: "layout-shift" });
      });
      releaseImages();
      await expect(dialogImage).toHaveJSProperty("complete", true);
      expect(
        await dialogImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
      ).toBeGreaterThan(0);
      await expect(portrait).toHaveJSProperty("complete", true);
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      expect(await dialogImage.boundingBox()).toEqual(before);
      expect(await portrait.boundingBox()).toEqual(cardBefore);
      expect(
        await page.evaluate(
          () => (window as typeof window & { portraitLoadCls: number }).portraitLoadCls,
        ),
      ).toBe(0);
    } finally {
      releaseImages();
      await page.unroute(`**${photo.source}`);
      await photo.restore();
    }
  });
}

test("the gallery mounts only the active lightbox image after opening", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/events/future-teachers-learning-day");
  const gallery = page.locator(".event-gallery");
  await expect(gallery.locator(".event-gallery-thumb")).toHaveCount(3);
  await expect(page.locator(".event-lightbox-content img")).toHaveCount(0);
  for (const thumbnail of await gallery.locator(".event-gallery-thumb img").all()) {
    await expect(thumbnail).toHaveAttribute("loading", "lazy");
    await expect(thumbnail).toHaveAttribute("width", /\d+/);
    await expect(thumbnail).toHaveAttribute("height", /\d+/);
  }
  await gallery.locator(".event-gallery-thumb").first().click();
  const dialog = page.getByRole("dialog", { name: /photographs/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("img")).toHaveCount(1);
  await expect(dialog.locator("img")).toHaveAttribute("alt", /.+/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator(".event-lightbox-content img")).toHaveCount(0);
});

test("the date filter mounts after opening without a timezone hydration error", async ({
  browser,
  isMobile,
}) => {
  test.skip(isMobile, "The custom date grid is desktop-only; phones use native date inputs");
  const context = await browser.newContext({
    timezoneId: "Asia/Manila",
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    const hydrationErrors: string[] = [];
    page.on("console", (message) => {
      if (/hydration|hydrated|#418/i.test(message.text())) hydrationErrors.push(message.text());
    });
    page.on("pageerror", (error) => hydrationErrors.push(error.message));
    expect(await adminLogin(page)).toBe(true);
    await page.goto("/admin/meetings");
    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.locator(".adm-filter-date__grid")).toHaveCount(0);
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await expect(page.locator(".adm-filter-date__grid")).toBeVisible();
    await expect(page.locator(".adm-filter-date__day[data-today]")).toHaveCount(1);
    expect(hydrationErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
