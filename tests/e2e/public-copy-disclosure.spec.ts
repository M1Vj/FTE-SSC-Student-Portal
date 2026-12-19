import { expect, test, type Page } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";

function projectFigureDisclosure(page: Page) {
  const disclosure = page
    .locator("[data-project-detail-story] [data-public-title-disclosure]")
    .first();
  return {
    disclosure,
    panel: disclosure.locator("[data-public-title-disclosure-panel]"),
    trigger: disclosure.getByRole("button", {
      name: "More about how these figures are derived",
    }),
  };
}

test.describe("public copy disclosures", () => {
  test("previews project figure context on hover, then opens from focus and closes on Escape", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/projects/project-basa?term=${currentTerm}`);

    const { disclosure, panel, trigger } = projectFigureDisclosure(page);
    await expect(page.locator("header.public-site-header")).toHaveAttribute(
      "data-public-shell-ready",
      "true",
    );
    await expect(disclosure).toHaveAttribute("data-disclosure-ready", "true");
    await expect(panel).toBeHidden();

    await disclosure.hover();
    await expect(panel).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");

    await page.mouse.move(0, 0);
    await expect(panel).toBeHidden();

    await trigger.focus();
    await expect(panel).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("does not reveal hidden project context from CSS before the client is active", async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/projects/project-basa?term=${currentTerm}`);

      const { disclosure, panel } = projectFigureDisclosure(page);
      await expect(disclosure).toHaveAttribute("data-disclosure-ready", "false");
      await expect(panel).toBeHidden();
    } finally {
      await context.close();
    }
  });

  test("lets mobile users toggle project context", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto(`/projects/project-basa?term=${currentTerm}`);

    const { panel, trigger } = projectFigureDisclosure(page);
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await expect(panel).toBeVisible();
    await trigger.click();
    await expect(panel).toBeHidden();
  });

  test("lets mobile users toggle project context from the title itself", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto(`/projects/project-basa?term=${currentTerm}`);

    const { disclosure, panel } = projectFigureDisclosure(page);
    const title = disclosure.locator("h3").getByRole("button");

    await expect(title).toBeVisible();
    await expect(title).toHaveAttribute("aria-expanded", "false");
    await title.click();
    await expect(panel).toBeVisible();
    await expect(title).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(title).toHaveAttribute("aria-expanded", "false");
  });
});
