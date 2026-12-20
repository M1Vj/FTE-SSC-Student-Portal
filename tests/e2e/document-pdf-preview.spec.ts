import { expect, test, type Page } from "@playwright/test";
import {
  buildPdfPreviewBundle,
  openSyntheticPdf,
  syntheticPdfPath,
  startPdfFixtureServer,
  stopPdfFixtureServer,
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

async function openPreview(page: Page) {
  return openSyntheticPdf(page, fixtureBundle, fixture.origin);
}

for (const width of [1440, 390]) {
  test(`trusted PDF uses the native Chrome viewer without a frame sandbox at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { dialog, trigger } = await openPreview(page);
    const iframe = dialog.locator("iframe");
    await expect(iframe).toBeVisible();
    expect(await iframe.getAttribute("sandbox")).toBeNull();
    await expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
    const source = await iframe.getAttribute("src");
    expect(source).toBe(syntheticPdfPath);
    await expect(dialog.locator(".document-viewer-skeleton")).toHaveCount(0);
    await expect(dialog.getByText("Preview unavailable", { exact: true })).toHaveCount(0);
    await expect
      .poll(() =>
        page
          .frames()
          .some((frame) =>
            frame.url().startsWith("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/"),
          ),
      )
      .toBe(true);

    const download = dialog.getByRole("link", { name: /^Download file/ });
    await expect(download).toHaveAttribute("href", source!);
    const downloadEvent = page.waitForEvent("download");
    await download.click();
    const file = await downloadEvent;
    expect(await file.failure()).toBeNull();
    expect(file.suggestedFilename()).toMatch(/\.pdf$/);
    const original = dialog.getByRole("link", { name: /^Open original file/ });
    await expect(original).toHaveAttribute("href", source!);
    await expect(original).toHaveAttribute("target", "_blank");
    await expect(original).toHaveAttribute("rel", "noopener noreferrer");
    const popupEvent = page.context().waitForEvent("page");
    await original.click();
    const popup = await popupEvent;
    await expect(popup).toHaveURL(new URL(source!, page.url()).href);
    await popup.close();
    await page.bringToFront();

    await expect(dialog.getByRole("separator")).toHaveCount(0);
    const closeButton = dialog.locator(".responsive-dialog-close");
    await closeButton.focus();
    await expect
      .poll(() => page.evaluate(() => document.hasFocus()), {
        message: "original tab did not regain document focus after popup.close()",
      })
      .toBe(true);
    await expect(closeButton).toBeFocused();

    // Capture bounded focus and Escape/cancel/close diagnostics on the synthetic fixture dialog.
    await page.evaluate(() => {
      const dialogEl = document.querySelector("dialog.public-document-viewer-dialog[open]");
      const probe = {
        escapeKeydownCount: 0,
        escapeDefaultPrevented: false,
        cancelCount: 0,
        closeCount: 0,
      };
      (
        window as unknown as {
          __ftePdfEscapeProbe?: typeof probe;
        }
      ).__ftePdfEscapeProbe = probe;
      if (!(dialogEl instanceof HTMLDialogElement)) return;
      dialogEl.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          probe.escapeKeydownCount++;
          probe.escapeDefaultPrevented = event.defaultPrevented;
        }
      });
      dialogEl.addEventListener("cancel", () => {
        probe.cancelCount++;
      });
      dialogEl.addEventListener("close", () => {
        probe.closeCount++;
      });
    });

    await page.keyboard.press("Escape");
    try {
      await expect(dialog).toHaveCount(0);
    } catch (error) {
      const diagnostics = await page.evaluate(() => {
        const dialogEl = document.querySelector("dialog.public-document-viewer-dialog");
        const active = document.activeElement;
        const probe = (
          window as unknown as {
            __ftePdfEscapeProbe?: {
              escapeKeydownCount: number;
              escapeDefaultPrevented: boolean;
              cancelCount: number;
              closeCount: number;
            };
          }
        ).__ftePdfEscapeProbe;
        return {
          hasFocus: document.hasFocus(),
          visibilityState: document.visibilityState,
          activeTag: active?.tagName ?? null,
          activeIsClose: active?.classList.contains("responsive-dialog-close") ?? false,
          dialogPresent: dialogEl instanceof HTMLDialogElement,
          dialogOpen: dialogEl instanceof HTMLDialogElement ? dialogEl.open : false,
          morphPhase: dialogEl?.getAttribute("data-morph-phase") ?? null,
          probe: probe ?? null,
        };
      });
      throw new Error(
        `PDF viewer dialog stayed open after Escape at ${width}px (${JSON.stringify(diagnostics)})`,
        { cause: error },
      );
    }
    await expect(page.locator(".document-viewer-iframe")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

test("withheld ledger keeps metadata without a preview, file requests, or original actions", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/documents/**", async (route) => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    await route.abort();
  });
  await page.goto("/#documents");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const trigger = page.getByRole("button", {
    name: "View document for Practice Teaching Exchange planning ledger",
    exact: true,
  });
  await trigger.click();
  const dialog = page.locator("dialog.public-document-viewer-dialog[open]");
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  await expect(dialog).toContainText("Practice Teaching Exchange planning ledger");
  await expect(dialog).toContainText("LIQ-2026-029");
  await expect(dialog).toContainText("Supporting document unavailable pending verification.");
  await expect(dialog.locator("iframe")).toHaveCount(0);
  await expect(
    dialog.getByRole("link", { name: /^Open original file|^Download file/ }),
  ).toHaveCount(0);
  expect(requests).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

for (const failure of ["network", "html", "missing", "redirect", "timeout"]) {
  test(`preview falls back with original actions after ${failure}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    let headRequests = 0;
    let getRequests = 0;
    await page.route("**/documents/**", async (route) => {
      if (route.request().method() !== "HEAD") {
        getRequests++;
        await route.abort();
        return;
      }
      headRequests++;
      if (failure === "timeout") return;
      if (failure === "network") await route.abort();
      else if (failure === "redirect")
        await route.fulfill({
          status: 302,
          headers: { location: "https://unknown.example/file.pdf" },
        });
      else
        await route.fulfill({
          status: failure === "missing" ? 404 : 200,
          contentType: "text/html",
          body: "unavailable",
        });
    });
    const { dialog, trigger } = await openPreview(page);
    await expect(dialog.getByText("Preview unavailable", { exact: true })).toBeVisible({
      timeout: 12_000,
    });
    await expect(dialog.locator("iframe")).toHaveCount(0);
    await expect(dialog.locator(".document-viewer-skeleton")).toHaveCount(0);
    await expect(dialog.getByRole("link", { name: /^Open original file/ })).toBeVisible();
    await expect(dialog.getByRole("link", { name: /^Download file/ })).toBeVisible();
    expect(headRequests).toBeGreaterThan(0);
    expect(getRequests).toBe(0);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}
