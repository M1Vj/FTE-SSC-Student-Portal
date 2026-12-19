import { expect, test } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";
const historicalTerm = "ay-2025-2026-second-semester";

test.describe("public accessibility and navigation contracts", () => {
  test("mobile section links close the menu, preserve term/hash, and move focus to the section heading", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`/?term=${historicalTerm}`);

    const menuTrigger = page.getByRole("button", { name: "Menu", exact: true });
    const menu = page.locator("[data-public-menu]");
    await menuTrigger.click();
    await menu.getByRole("link", { name: "Documents", exact: true }).click();

    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(`/?term=${historicalTerm}#documents`);
    await expect(page.locator("#documents-title")).toBeFocused();
  });

  test("officer disclosures respect reduced motion inside the accessible officer rail", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/?term=${currentTerm}#officers`);
    const officers = page.locator("#officers");
    const rail = officers.getByRole("region", { name: "Officer directory cards" });
    await expect(rail).toHaveAttribute("tabindex", "0");
    await expect(rail).toHaveAttribute("data-side-scrollable", "true");
    await officers.getByRole("button", { name: "Next officer" }).click();
    const card = officers.locator("[data-officer-card]").nth(1);
    await expect(card).toHaveAttribute("aria-current", "true");
    await card.locator(".officer-name-link").click();
    const dialog = page.locator("#profileDialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".profile-details")).toBeVisible();
    await expect(dialog.locator(".officer-morph-surface, .officer-morph-photo")).toHaveCount(0);
    await dialog.locator("#dialogClose").focus();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.locator("#dialogMetricToggle")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.locator("#dialogClose")).toBeFocused();
    await dialog.locator("#dialogClose").press("Escape");
    await expect(card.locator(".officer-name-link")).toBeFocused();
  });

  test("selected term reaches the logo and footer keeps a simple presentation", async ({
    page,
  }) => {
    await page.goto(`/?term=${historicalTerm}`);
    const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
    await expect(header.locator(".public-brand")).toHaveAttribute(
      "href",
      `/?term=${historicalTerm}`,
    );

    const footer = page.locator("footer.public-footer");
    await expect(footer).toBeVisible();
    const statement = footer.locator(".public-footer-statement");
    await expect(statement).toHaveAttribute(
      "aria-label",
      "Transparency creates trust. Accountability builds leadership.",
    );
    await expect(statement.locator(".reveal-line")).toHaveText([
      "Transparency creates trust.",
      "Accountability builds leadership.",
    ]);
    await expect(statement.locator("em")).toHaveText(["trust.", "leadership."]);
    await expect(footer.getByRole("link", { name: "FTE SSC Student Portal home" })).toHaveAttribute(
      "href",
      `/?term=${historicalTerm}`,
    );

    const navigation = footer.getByRole("navigation", { name: "Legal and contact links" });
    const destinations = [
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Contact", "/contact"],
    ] as const;
    for (const [label, pathname] of destinations) {
      const link = navigation.getByRole("link", { name: label, exact: true });
      await expect(link).toBeVisible();
      const href = await link.getAttribute("href");
      expect(href).toBeTruthy();
      const destination = new URL(href!, page.url());
      expect(destination.origin).toBe(new URL(page.url()).origin);
      expect(destination.pathname).toBe(pathname);
      expect(destination.searchParams.get("term")).toBe(historicalTerm);
    }

    // A4 (round 3 lane A): the floating launcher is the single feedback
    // entry point on every width; compact-menu and footer entries are gone.
    const feedback = page.locator("#feedback");
    await expect(feedback).toBeVisible();
    await expect(feedback).toBeEnabled();
    await expect(feedback).toHaveAttribute("aria-haspopup", "dialog");
    await expect(feedback).toHaveAttribute("aria-controls", "public-feedback-dialog");
    await feedback.click();
    const feedbackDialog = page.locator("#public-feedback-dialog");
    await expect(feedbackDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(feedbackDialog).not.toBeVisible();
  });
});
