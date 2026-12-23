import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`document copy pins the term and failure fallback follows the open record at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            if (document.body.dataset.rejectCopy === "true")
              throw new Error("Synthetic clipboard rejection");
            document.body.dataset.copiedDocument = text;
          },
        },
      });
    });
    await page.goto("/#documents");
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    if (width <= 768) {
      await page.getByRole("button", { name: /^Show all \d+ documents$/ }).click();
    }
    const termSlug = await page.locator("#documents[data-term]").getAttribute("data-term");
    const triggers = page
      .locator(
        '#documents article[data-document-kind="records"], #documents article[data-document-kind="reports"]',
      )
      .getByRole("button", { name: /^View document for/ });
    await triggers.first().click();
    const dialog = page.locator("dialog.public-document-viewer-dialog[open]");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Copy link", exact: true }).click();
    const copied = await page.locator("body").getAttribute("data-copied-document");
    expect(copied).toBeTruthy();
    const exact = new URL(copied!);
    expect(exact.searchParams.get("term")).toBeTruthy();
    expect(exact.searchParams.get("term")).toBe(termSlug);
    expect(new URL(page.url()).hash).toBe("#documents");
    await dialog.getByRole("button", { name: "Close document preview", exact: true }).click();
    await triggers.nth(1).click();
    await page.evaluate(() => {
      document.body.dataset.rejectCopy = "true";
    });
    await dialog.getByRole("button", { name: "Copy link", exact: true }).click();
    const fallback = new URL(page.url());
    expect(fallback.searchParams.get("term")).toBe(exact.searchParams.get("term"));
    expect(fallback.hash).not.toBe(exact.hash);
    expect(fallback.hash).toMatch(/^#(?:records|reports|finance|receipts)-/);
    await expect(
      page.getByText("Could not copy. You can copy the link from your address bar.", {
        exact: true,
      }),
    ).toBeVisible();
    const title = await dialog
      .locator(".responsive-dialog-heading p")
      .textContent()
      .catch(() => null);
    await dialog.getByRole("button", { name: "Close document preview", exact: true }).click();
    await expect(page).toHaveURL(fallback.href);
    await page.goto(fallback.href);
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    await expect(dialog).toBeVisible();
    if (title) await expect(dialog).toContainText(title);
  });
}
