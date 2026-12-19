import { expect, test } from "@playwright/test";
import {
  buildPdfPreviewBundle,
  mountSyntheticPdf,
  startPdfFixtureServer,
  stopPdfFixtureServer,
  syntheticPdfPath,
} from "./helpers/pdf-preview-harness";

let fixtureBundle: string;
let fixture: Awaited<ReturnType<typeof startPdfFixtureServer>>;
test.beforeAll(async () => {
  fixtureBundle = await buildPdfPreviewBundle();
  fixture = await startPdfFixtureServer();
});
test.afterAll(async () => {
  if (fixture) await stopPdfFixtureServer(fixture.server);
});

for (const theme of ["light", "dark"] as const) {
  test(`header only writes its hero state on changes (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    await page.goto("/");
    const header = page.locator(".public-site-header");
    await expect(header).toHaveAttribute("data-public-shell-ready", "true");
    await page.evaluate(() => document.fonts.ready);
    await page
      .locator(".public-page-enter")
      .evaluate((main) =>
        Promise.allSettled(main.getAnimations().map((animation) => animation.finished)),
      );
    const boundary = await page
      .locator("#hero")
      .evaluate((hero) => hero.getBoundingClientRect().bottom + scrollY - 110);
    for (const [offset, state] of [
      [-1, "true"],
      [1, "false"],
      [-1, "true"],
    ] as const) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), boundary + offset);
      await expect(header).toHaveAttribute("data-over-hero", state);
    }
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await expect(header).toHaveAttribute("data-over-hero", "true");
    const result = await header.evaluate(async (element) => {
      const writes: { old: string | null; value: string | null }[] = [];
      const observer = new MutationObserver((entries) => {
        for (const entry of entries)
          writes.push({ old: entry.oldValue, value: element.getAttribute("data-over-hero") });
      });
      observer.observe(element, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ["data-over-hero"],
      });
      for (let y = 120; y <= 4000; y += 120) {
        scrollTo({ top: y, behavior: "instant" });
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }
      observer.disconnect();
      return writes;
    });
    expect(result).toEqual([{ old: "true", value: "false" }]);
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`document modal preserves focus, scroll lock and preview (${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(() => {
      const show = HTMLDialogElement.prototype.showModal;
      HTMLDialogElement.prototype.showModal = function () {
        if (this.classList.contains("public-document-viewer-dialog"))
          this.dataset.previewAtEntry = String(this.querySelectorAll("iframe").length);
        show.call(this);
      };
    });
    const { dialog, trigger } = await mountSyntheticPdf(page, fixtureBundle, fixture.origin);
    await page.addStyleTag({ content: "#pdf-preview-fixture-root { min-height: 200vh; }" });
    await trigger.scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight),
      "scrollable background before opening the dialog",
    ).toBeGreaterThan(0);
    await trigger.click();
    await expect(dialog).toHaveAttribute("data-preview-at-entry", "0");
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    await expect(dialog.locator("iframe")).toHaveCount(1);
    await expect(dialog.locator("iframe")).toHaveAttribute("src", /^\/documents\/.*\.pdf$/);
    await expect(dialog.locator("iframe")).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(await dialog.locator("iframe").getAttribute("sandbox")).toBeNull();
    expect(
      await dialog.evaluate(
        (node) => node.matches(":modal") && node.contains(document.activeElement),
      ),
    ).toBe(true);
    const position = await page.evaluate(() => scrollY);
    await page.mouse.move(8, 450);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => scrollY)).toBe(position);
    await dialog.locator(".responsive-dialog-close").focus();
    await page.keyboard.press("Shift+Tab");
    const lastControl = dialog.locator('a, button, [tabindex="0"]').last();
    await expect(lastControl).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("IFRAME");
    await page.keyboard.press("Tab");
    await expect(dialog.locator(".responsive-dialog-close")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(lastControl).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.locator("html")).not.toHaveClass(/overlay-open/);
  });
}

for (const first of ["verification", "morph"] as const) {
  test(`document preview waits for both prerequisites when ${first} finishes first`, async ({
    page,
  }) => {
    let releaseHead!: () => void;
    const headGate = new Promise<void>((resolve) => (releaseHead = resolve));
    let markHead!: () => void;
    const headSeen = new Promise<void>((resolve) => (markHead = resolve));
    const pdfUrl = new URL(syntheticPdfPath, fixture.origin).href;
    await page.route(pdfUrl, async (route) => {
      if (route.request().method() !== "HEAD") return route.continue();
      markHead();
      await headGate;
      await route.fulfill({ status: 200, contentType: "application/pdf" });
    });
    const { dialog, trigger } = await mountSyntheticPdf(page, fixtureBundle, fixture.origin);
    await page.evaluate(() => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args: Parameters<Element["animate"]>) {
        const animation = animate.apply(this, args);
        animation.pause();
        animation.currentTime = 0;
        return animation;
      };
    });
    await trigger.evaluate((node: HTMLButtonElement) => node.click());
    await expect(dialog).toHaveAttribute("data-morph-phase", "opening");
    await headSeen;
    const finishMorph = () =>
      dialog.evaluate((node) => node.getAnimations().forEach((animation) => animation.finish()));
    try {
      if (first === "verification") {
        const response = page.waitForResponse(
          (response) => response.url() === pdfUrl && response.request().method() === "HEAD",
        );
        releaseHead();
        await response;
        await page.evaluate(() => new Promise(requestAnimationFrame));
      } else {
        await finishMorph();
        await expect(dialog).toHaveAttribute("data-morph-phase", "open");
      }
      await expect(dialog.locator("iframe")).toHaveCount(0);
      await expect(dialog.locator('div.document-viewer-iframe[aria-hidden="true"]')).toBeVisible();
      const reserved = await dialog.locator(".document-viewer-iframe").evaluate((node) => ({
        width: node.clientWidth,
        height: node.clientHeight,
      }));
      if (first === "verification") await finishMorph();
      else releaseHead();
      const iframe = dialog.locator("iframe");
      await expect(iframe).toBeVisible();
      expect(await iframe.getAttribute("sandbox")).toBeNull();
      await expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
      expect(
        await iframe.evaluate((node) => ({ width: node.clientWidth, height: node.clientHeight })),
      ).toEqual(reserved);
      await page.keyboard.press("Escape");
      await dialog.evaluate((node) =>
        node.getAnimations().forEach((animation) => animation.finish()),
      );
      await expect(dialog).toHaveCount(0);
    } finally {
      releaseHead();
    }
  });
}
