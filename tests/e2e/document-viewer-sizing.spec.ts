import { expect, test, type Page } from "@playwright/test";
import nonPdfFixture from "../document-viewer-non-pdf.json" with { type: "json" };

async function openViewer(page: Page) {
  await page.goto("/?term=ay-2026-2027-first-semester#records");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.waitForFunction(() => {
    const scope = document.getElementById("public-documents-scope");
    return scope && Object.keys(scope).some((key) => key.startsWith("__reactFiber"));
  });
  if (await page.evaluate(() => matchMedia("(max-width: 768px)").matches)) {
    await page.getByRole("button", { name: /^Show all \d+ documents$/ }).click();
  }
  const trigger = page.getByRole("button", {
    name: "View document for First Semester Financial Report",
    exact: true,
  });
  await trigger.click();
  const dialog = page.locator("dialog.public-document-viewer-dialog[open]");
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  return { dialog, trigger };
}

test("larger by default on desktop, without a resize handle or stored size", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    sessionStorage.setItem("fte-document-preview-height", "240");
  });
  const { dialog, trigger } = await openViewer(page);
  await expect(dialog.locator("iframe")).toBeVisible();
  await expect(dialog.locator(".document-viewer-skeleton")).toHaveCount(0);
  const box = await dialog.boundingBox();
  expect(box!.width).toBeCloseTo(1240, 0);
  expect(box!.height).toBeCloseTo(852, 0);
  expect(box!.y).toBeCloseTo(24, 0);
  expect((await dialog.locator("iframe").boundingBox())!.height).toBeGreaterThanOrEqual(480);
  await expect(dialog.getByRole("separator")).toHaveCount(0);
  await expect(dialog.locator(".document-viewer-resize-handle")).toHaveCount(0);
  const close = dialog.getByRole("button", { name: /^Close/ });
  await expect(close).toBeInViewport();
  await close.click();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem("fte-document-preview-height"))).toBeNull();
  expect(await page.evaluate(() => sessionStorage.getItem("fte-document-preview-height"))).toBe(
    "240",
  );
});

test("short viewport preserves the preview minimum and scrolls details below a visible close", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  const { dialog } = await openViewer(page);
  await expect(dialog.locator("iframe")).toBeVisible();
  expect(
    (await dialog.locator(".document-viewer-frame-container").boundingBox())!.height,
  ).toBeGreaterThanOrEqual(360);
  expect((await dialog.locator("iframe").boundingBox())!.height).toBeGreaterThanOrEqual(360);
  const body = dialog.locator(".responsive-dialog-body");
  expect(await body.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  await dialog.getByRole("heading", { name: "Record details" }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("heading", { name: "Record details" })).toBeInViewport();
  await expect(dialog.getByRole("button", { name: /^Close/ })).toBeInViewport();
});

for (const [width, height, minimum] of [
  [390, 844, 520],
  [360, 740, 420],
]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`phone preview is tall at ${width}x${height} in ${colorScheme}`, async ({
      browser,
    }, testInfo) => {
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: true,
        isMobile: true,
        colorScheme,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript(
          (theme) => localStorage.setItem("fte-public-theme", theme),
          colorScheme,
        );
        const { dialog } = await openViewer(page);
        await page.locator("html").evaluate((element, theme) => {
          element.dataset.theme = theme;
        }, colorScheme);
        await expect(dialog.locator("iframe")).toBeVisible();
        await expect(dialog.locator(".document-viewer-skeleton")).toHaveCount(0);
        await expect(dialog.getByRole("separator")).toHaveCount(0);
        expect(
          (await dialog.locator(".document-viewer-frame-container").boundingBox())!.height,
        ).toBeGreaterThanOrEqual(minimum);
        expect((await dialog.locator("iframe").boundingBox())!.height).toBeGreaterThanOrEqual(
          minimum,
        );
        expect((await dialog.locator("iframe").boundingBox())!.height).toBeCloseTo(height - 300, 0);
        const box = (await dialog.boundingBox())!;
        expect(box.width).toBeCloseTo(width - 24, 0);
        expect(box.x).toBeCloseTo(12, 0);
        expect(box.y).toBeCloseTo(16, 0);
        expect(box.height).toBeCloseTo(height - 32, 0);
        const body = dialog.locator(".responsive-dialog-body");
        expect(await body.evaluate((element) => element.scrollTop)).toBe(0);
        for (const action of [
          dialog.getByRole("link", { name: /Download file/ }),
          dialog.getByRole("link", { name: /Open original file/ }),
          dialog.getByRole("button", { name: "Copy link" }),
        ]) {
          await expect(action).toBeInViewport({ ratio: 1 });
          expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        await expect(dialog.getByRole("button", { name: /^Close/ })).toBeInViewport();
        await page.screenshot({
          path: testInfo.outputPath(`after-${width}x${height}-${colorScheme}.png`),
        });
        await testInfo.attach("geometry", {
          body: JSON.stringify({
            dialog: box,
            iframe: await dialog.locator("iframe").boundingBox(),
            bodyScrollTop: await body.evaluate((element) => element.scrollTop),
          }),
          contentType: "application/json",
        });
        await dialog.getByRole("heading", { name: "Record details" }).scrollIntoViewIfNeeded();
        await expect(dialog.getByRole("heading", { name: "Record details" })).toBeInViewport();
      } finally {
        await context.close();
      }
    });
  }
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width}px fallbacks`, () => {
    test.use({ viewport, hasTouch: viewport.width < 768, isMobile: viewport.width < 768 });
    test(`failed HEAD keeps original-file fallback without a full-height empty preview at ${viewport.width}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.route("**/documents/*.pdf", async (route) => {
        if (route.request().method() === "HEAD") await route.fulfill({ status: 404 });
        else await route.continue();
      });
      const { dialog } = await openViewer(page);
      await expect(dialog).toContainText("Preview unavailable");
      await expect(dialog.locator("iframe")).toHaveCount(0);
      await expect(dialog.locator(".document-viewer-preview")).toBeHidden();
      await expect(dialog.getByRole("link", { name: /Open original file/ })).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.height).toBeLessThan(600);
      expect(box.width).toBeCloseTo(viewport.width === 390 ? 390 - 24 : 1240, 0);
      if (viewport.width === 390) {
        expect(box.x).toBeCloseTo(12, 0);
        expect(box.y).toBeCloseTo((viewport.height - box.height) / 2, 1);
      }
    });

    test(`non-PDF fallback sizes to content at ${viewport.width}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      // Published fixtures are PDFs. The unit test keeps this real-component SSR fixture current.
      await page.evaluate((html) => {
        const fixture = document.createElement("div");
        fixture.innerHTML = html.replaceAll("_R_", "docview-fixture-R");
        document.body.append(fixture);
        fixture.querySelector("dialog")!.showModal();
      }, nonPdfFixture.markup);
      const dialog = page.getByRole("dialog", { name: "Finance metadata" });
      await expect(dialog).toContainText("Document preview unavailable.");
      await expect(dialog.locator(".document-viewer-frame-container")).toHaveCount(0);
      await expect(dialog.getByRole("link", { name: /Open original file/ })).toHaveAttribute(
        "href",
        "https://test.invalid/abc.docx",
      );
      await dialog.evaluate(async (element) => {
        await Promise.allSettled(element.getAnimations().map((animation) => animation.finished));
      });
      const box = (await dialog.boundingBox())!;
      expect(box.height).toBeLessThan(600);
      expect(box.width).toBeCloseTo(viewport.width === 390 ? 390 - 24 : 1240, 0);
      if (viewport.width === 390) {
        expect(box.x).toBeCloseTo(12, 0);
        expect(box.y).toBeCloseTo((viewport.height - box.height) / 2, 1);
      }
    });
  });
}
