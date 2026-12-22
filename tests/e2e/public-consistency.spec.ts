import { expect, test } from "@playwright/test";

test("public terms use one label and year groups avoid repeating the year", async ({ page }) => {
  await page.goto("/");
  const trigger = page.locator(".term-selector-trigger");
  await expect(trigger).toContainText("First Semester");
  await expect(trigger).toContainText("AY 2026–27");
  await trigger.click();
  const current = page.getByRole("group", { name: "AY 2026–27", exact: true });
  await expect(current.getByRole("option")).toHaveText("First SemesterCurrent");
  const past = page.getByRole("group", { name: "AY 2025–26", exact: true });
  await past.getByRole("option", { name: "Second Semester Past term", exact: true }).click();
  await expect(trigger).toContainText("Second Semester");
  await expect(trigger).toContainText("AY 2025–26");
  await expect(page.locator("#hero")).toHaveAttribute("data-term", "ay-2025-2026-second-semester");
  await page.goto("/projects");
  await expect(page.locator(".all-projects-heading")).toContainText("First Semester · AY 2026–27");
  await page.goto("/events/future-teachers-learning-day");
  await expect(page.locator(".event-article-facts")).toContainText("First Semester · AY 2026–27");
  await expect(page.locator(".event-article-facts")).toContainText("3 Sep 2026");
});

for (const width of [1440, 390]) {
  test(`document actions and status text share the public contract at ${width}px`, async ({
    page,
    isMobile,
  }) => {
    test.skip(width === 1440 && isMobile, "Desktop control geometry requires a fine pointer");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 900 });
    const height = width === 390 ? "44px" : "36px";
    await page.goto("/#documents");
    const document = page.locator("#documents .public-document-action").first();
    await expect(document).toHaveText("View document →");
    await expect(document).toHaveAccessibleName(/^View document for /);
    // The whole row opens the document, so its label is plain text at full touch height.
    await expect(document).toHaveCSS("height", "44px");
    await expect(document).toHaveCSS("border-radius", "0px");
    await document.click();
    await expect(page.locator(".public-document-viewer-dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveAccessibleName("Finance metadata");
    await expect(page.getByRole("dialog")).toContainText(
      "Practice Teaching Exchange planning ledger",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close document preview", exact: true })
      .click();
    await page.getByRole("button", { name: /^All spending \(/ }).click();
    const spending = page.getByRole("dialog").locator(".public-document-action").first();
    await expect(spending).toHaveText("View document →");
    await expect(spending).toHaveCSS("height", height);
    await expect(spending).toHaveCSS("border-radius", "10px");
    await expect(page.locator(".funds-transaction-meta").first()).toContainText("5 Aug 2026");
    await spending.click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.locator("#receipts-OR-2026-041")).toHaveClass(/public-document-flash/);
    await expect(page.locator("#receipts-OR-2026-041")).toBeFocused();
    await expect(page.locator("#receipts-OR-2026-041")).toHaveAttribute("data-selected", "true");
    await page.getByRole("button", { name: "Clear selection (1 document)", exact: true }).click();
    await expect(page.locator("#receipts-OR-2026-041")).not.toHaveAttribute(
      "data-selected",
      "true",
    );
    await page.goto("/projects/project-basa");
    const story = page.locator(".public-project-doc .public-document-action").first();
    await expect(story).toHaveText("View document →");
    await expect(story).toHaveCSS("height", height);
    await expect(story).toHaveCSS("border-radius", "10px");
    await page.goto("/projects");
    const statuses = page.locator(".all-projects-soon");
    await expect(statuses).toHaveCount(5);
    for (const status of await statuses.all()) {
      await expect(status).toHaveText("Story published after completion");
      await expect(status).toHaveCSS("font-size", "13px");
      await expect(status).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(status).toHaveCSS("border-top-width", "0px");
      expect(await status.evaluate((element) => (element as HTMLElement).tabIndex)).toBe(-1);
    }
    await expect(page.locator(".all-projects-grid")).toHaveCSS("align-items", "start");
    if (width === 1440) {
      const tops = await page
        .locator(".all-projects-card")
        .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().top));
      for (let index = 1; index + 1 < tops.length; index += 2)
        expect(tops[index]).toBe(tops[index + 1]);
    }
    const card = page.locator(".all-projects-card[data-details-public='true']").first();
    await expect(card.getByRole("link")).toHaveCount(1);
    await expect(card.getByRole("link")).toHaveAccessibleName(/^Read the project story for /);
    await expect(card.locator(".all-projects-link-arrow")).toHaveCSS("border-top-width", "0px");
    await page.goto("/#projects");
    await page.getByRole("button", { name: "Next project", exact: true }).click();
    const soon = page.locator(
      "#projectRail .project-showcase-card[data-active='true'] .project-card-soon",
    );
    await expect(soon).toHaveText("Story published after completion");
    await expect(soon).toHaveCSS("font-size", "13px");
    await expect(soon).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    expect(await soon.evaluate((element) => (element as HTMLElement).tabIndex)).toBe(-1);
  });
}
