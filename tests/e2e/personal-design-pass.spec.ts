import { expect, test } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";

test("opening leads directly to projects without a duplicate carousel", async ({
  page,
}, testInfo) => {
  await page.goto(`/?term=${currentTerm}`);
  const opening = page.locator(".council-opening");
  await expect(opening.locator("[data-hero-projects]")).toHaveCount(0);
  const heroHeading = opening.getByRole("heading", { level: 1 });
  await expect(heroHeading).toContainText("Open governance.");
  await expect(heroHeading).toContainText("Informed students.");
  const gallery = page.locator("[data-project-gallery]");
  await expect(gallery).toHaveCount(0);
  const projects = page.locator("#projects.project-showcase");
  await projects.scrollIntoViewIfNeeded();
  await expect(projects.getByRole("heading", { level: 2, name: "Projects" })).toBeVisible();
  await expect(projects.locator(".project-showcase-card:not([aria-hidden])")).toHaveCount(8);
  await expect(projects.getByRole("link", { name: /All projects/i })).toHaveCount(0);
  await projects.screenshot({
    path: testInfo.outputPath("expanded-projects.png"),
    animations: "disabled",
  });
  await projects.locator('button[data-filter="proposed"]').click();
  await expect(projects.locator(".project-showcase-card:not([aria-hidden])")).toHaveCount(2);
  await expect(projects.locator("span[aria-live='polite']").first()).toHaveText("Project 1 of 2");
  await projects.screenshot({
    path: testInfo.outputPath("two-projects.png"),
    animations: "disabled",
  });
});

test("all officers are discoverable without a selection rail", async ({ page }, testInfo) => {
  await page.goto(`/?term=${currentTerm}#officers`);
  const officers = page.locator("[data-officer-directory]");
  await expect(officers.locator("[data-officer-card]")).toHaveCount(4);
  await expect(officers.locator("[data-officer-selector]")).toHaveCount(0);
  const card = officers.locator("[data-officer-card]").first();
  await card.locator(".officer-name-link").click();
  const dialog = page.getByRole("dialog", { name: "Mara Calder", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: /@/ })).toBeVisible();
  await dialog.screenshot({
    path: testInfo.outputPath("officer-contact.png"),
    animations: "disabled",
  });
  const attendance = dialog.getByRole("button", { name: /meeting log/i });
  await attendance.click();
  await expect(
    dialog.getByRole("list", { name: "Term meeting attendance" }).locator("li"),
  ).toHaveCount(10);
  await dialog.screenshot({
    path: testInfo.outputPath("officer-attendance.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(card.locator(".officer-name-link")).toBeFocused();
});

test("spending has one route to file evidence, in Documents", async ({ page }) => {
  await page.goto(`/?term=${currentTerm}#funds`);
  await page.getByRole("button", { name: /^All spending \(/ }).click();
  await expect(page.getByRole("dialog", { name: "Spending explorer", exact: true })).toBeVisible();
  const expense = page.locator('[data-funds-transaction="OR-2026-040"]');
  await expect(expense.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".funds-voucher-dialog")).toHaveCount(0);
  await expense.getByRole("link", { name: /View document/ }).click();
  const document = page.locator('[data-document-id="OR-2026-040"]');
  await expect(document).toHaveClass(/public-document-flash/);
  await expect(document).toHaveAttribute("data-selected", "true");
  await expect(document).toBeFocused();
  await document.getByRole("button", { name: /View document/ }).click();
  await expect(page.locator(".public-document-viewer-dialog[open]")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Date Transacted");
  await expect(page.getByRole("dialog")).toContainText("Date Posted");
  await page.getByRole("button", { name: "Close document preview", exact: true }).click();
  await page.getByRole("button", { name: "Clear selection (1 document)", exact: true }).click();
  await expect(document).not.toHaveAttribute("data-selected", "true");
});

test("failed photographs retain project actions and person identity", async ({ page }) => {
  await page.route("**/_next/image?*", (route) => route.abort());
  // Officer portraits are native images; fail their real requests too so the
  // identity fallback assertion remains meaningful with the portrait fixtures.
  await page.route("**/images/officers/**", (route) => route.abort());
  await page.route("**/mock/officers/**", (route) => route.abort());
  await page.goto(`/?term=${currentTerm}`);
  const project = page.locator(
    '#projects .project-showcase-card[data-active="true"]:not([aria-hidden])',
  );
  await expect(
    project.getByRole("img", { name: /Photograph unavailable for Project Basa/ }),
  ).toBeVisible();
  const storyLink = project.getByRole("link", { name: /Project Basa/ });
  await expect(storyLink).toBeVisible();
  await expect(storyLink).toHaveAttribute("href", `/projects/project-basa?term=${currentTerm}`);
  const card = page.locator("[data-officer-card]").first();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".officer-initials")).toHaveText("MC");
  await expect(card.locator("h3")).toHaveText("Mara Calder");
});

test("layout handles long content, large amounts and thirteen officer cards", async ({
  page,
}, testInfo) => {
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/?term=${currentTerm}`);
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    await expect(page.locator(".council-opening")).toBeVisible();
    await page.evaluate(() => {
      const roster = document.querySelector("[data-officer-directory]");
      const original = roster?.querySelector("[data-officer-card]");
      if (!roster || !original) throw new Error("Roster missing");
      while (roster.children.length < 13) roster.append(original.cloneNode(true));
      roster.querySelectorAll("[data-officer-card]").forEach((card, index) => {
        const name = card.querySelector("h3");
        const role = card.querySelector(".council-person-role");
        if (name) name.textContent = `Alexandra Maria de los Santos Villanueva ${index + 1}`;
        if (role)
          role.textContent = "Representative for Student Welfare and Community Partnerships";
      });
      document
        .querySelectorAll(".council-pulse strong, .funds-balance .funds-money, .funds-amount-value")
        .forEach((amount) => {
          amount.textContent = "₱1,234,567,890.12";
        });
      document.querySelector(".funds-balance")?.setAttribute("data-amount-size", "long");
      const title = document.querySelector("[data-featured-project] h3");
      if (title)
        title.textContent =
          "Community Learning and Student Welfare Partnerships for Future Teachers Across the Region";
    });
    for (const selector of [".council-opening", "#funds", "#officers"]) {
      const section = page.locator(selector);
      await section.scrollIntoViewIfNeeded();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        .toBe(true);
      const overflow = await section
        .locator(".council-person-body, .funds-balance, .public-project-gallery-copy")
        .evaluateAll(
          (elements) =>
            elements.filter((element) => element.scrollWidth > element.clientWidth + 1).length,
        );
      expect(overflow).toBe(0);
      await section.screenshot({
        path: testInfo.outputPath(`stress-${width}-${selector.replace(/[.#]/g, "")}.png`),
        animations: "disabled",
        style: "header.public-site-header { visibility: hidden; }",
      });
    }
  }
});
