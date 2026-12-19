import { expect, test } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";

test("carousel gives keyboard users a forward and backward path through projects", async ({
  page,
}) => {
  await page.goto(`/?term=${currentTerm}#projects`);
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  const gallery = page.locator("#projects");
  const next = gallery.getByRole("button", { name: "Next project" });
  await next.scrollIntoViewIfNeeded();
  await next.focus();
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(gallery.locator("[data-project-status]")).toHaveText("Project 2 of 8");
  await expect(next).toBeFocused();
  const previous = gallery.getByRole("button", { name: "Previous project" });
  await previous.focus();
  await page.keyboard.press("Enter");
  await expect(gallery.locator("[data-project-status]")).toHaveText("Project 1 of 8");
  await expect(previous).toBeFocused();
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(gallery.locator("[data-project-status]")).toHaveText("Project 2 of 8");
  await page.keyboard.press("Tab");
  const card = gallery.locator(
    ".project-showcase-card:has(.project-card-disclosure:focus):not([aria-hidden])",
  );
  await expect(card).toHaveCount(1);
  await expect(card.locator(".project-card-disclosure")).toBeFocused();
  const index = Number(await card.getAttribute("data-project-index"));
  expect(index).toBeGreaterThanOrEqual(0);
  expect(index).toBeLessThan(8);
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("data-active", "true");
  await expect(card.locator(".project-card-disclosure")).toBeFocused();
  await expect(gallery.locator("[data-project-status]")).toHaveText(`Project ${index + 1} of 8`);
});

test("active navigation follows scrolling after a client-side story round trip", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/?term=${currentTerm}#projects`);
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  const card = page
    .locator(".project-showcase-card:not([aria-hidden])")
    .filter({
      has: page.locator(".project-card-title-link"),
    })
    .first();
  const index = await card.getAttribute("data-project-index");
  await card.evaluate((element) => (element as HTMLElement).click());
  const selected = page.locator(
    `#projectRail article[data-project-index="${index}"][data-active="true"]`,
  );
  await expect(selected).toHaveAttribute("data-active", "true");
  await expect(page.locator("#projectRail")).not.toHaveAttribute("data-moving", "true");
  await selected.locator(".project-card-title-link").click();
  await expect(page).toHaveURL(/\/projects\//);
  const home = page
    .locator("header.public-site-header:not(.public-navigation-fallback)")
    .getByRole("link", { name: "FTE SSC Student Portal home" });
  await expect(home).toHaveAttribute("href", `/?term=${currentTerm}`);
  await home.click();
  await expect(page).toHaveURL(`/?term=${currentTerm}`);
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  const navigation = page.locator(".public-nav");
  for (const [id, label] of [
    ["funds", "Finance"],
    ["documents", "Documents"],
    ["projects", "Projects"],
  ]) {
    await page.locator(`#${id}`).evaluate((section) => {
      window.scrollTo({
        top: section.getBoundingClientRect().top + window.scrollY - 100,
        behavior: "instant",
      });
    });
    await expect(navigation.getByRole("link", { name: label, exact: true })).toHaveAttribute(
      "aria-current",
      "location",
    );
  }
});
