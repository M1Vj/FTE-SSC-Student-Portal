import { expect, test } from "@playwright/test";

test("Escape cancels the finance showcase and restores interaction", async ({ page }) => {
  await page.goto("/#funds");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const trigger = page.locator('.folder-toggle[data-funds-category="Student support"]');
  await trigger.click();
  await expect(page.locator("#funds")).toHaveAttribute("data-funds-category-journey", "active");
  await page.keyboard.press("Escape");
  await expect(page.locator("#funds")).not.toHaveAttribute("data-funds-category-journey", "active");
  expect(
    await page.locator("[data-public-shell]").evaluate((el) => (el as HTMLElement).inert),
  ).toBe(false);
  await expect(trigger).toBeFocused();
});

test("document originals stay reachable when the embedded preview fails", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/documents/**", (route) => route.abort());
  await page.goto("/#documents");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const opener = page.getByRole("button", {
    name: "View document for Practice Teaching Exchange planning ledger",
    exact: true,
  });
  await opener.click();
  const dialog = page.locator(".public-document-viewer-dialog");
  const original = dialog.getByRole("link", { name: /Open original file/ });
  await expect(original).toBeVisible();
  await expect(original).toHaveAttribute("href", /^\/documents\//);
  expect(
    await original.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return el === hit || el.contains(hit);
    }),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("public showcase fits phones, tablets and desktops with reachable officer controls", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBe(0);
    const heading = page.locator("#hero h1");
    expect(await heading.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(
      await page
        .locator("#hero")
        .evaluate(
          (el) =>
            el.getBoundingClientRect().height -
            el.querySelector(".event-hero")!.getBoundingClientRect().height,
        ),
    ).toBeGreaterThanOrEqual(-1);
    await page.locator("#officers").scrollIntoViewIfNeeded();
    const next = page.getByRole("button", { name: "Next officer", exact: true });
    await next.scrollIntoViewIfNeeded();
    await expect(next).toBeVisible();
    expect(
      await next.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return hit === el || el.contains(hit);
      }),
    ).toBe(true);
  }
});

test("officer navigation and profile closure preserve the page position and focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.getByRole("button", { name: "Next officer", exact: true }).scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  await page.getByRole("button", { name: "Next officer", exact: true }).click();
  await expect(page.locator("[data-officers-status]")).toContainText("Nico Solis");
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  const opener = page.locator("#officers [data-officer-card].is-active .officer-name-link");
  await expect(opener).toContainText("Nico Solis");
  await opener.scrollIntoViewIfNeeded();
  const openScroll = await page.evaluate(() => scrollY);
  await opener.click();
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#dialogName")).toHaveText("Nico Solis");
  await expect.poll(() => dialog.evaluate((el) => el.classList.contains("is-opening"))).toBe(false);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(openScroll);
  expect(
    await page.evaluate(() => document.documentElement.classList.contains("profile-scroll-locked")),
  ).toBe(false);
});

test("footer reveal stays readable and feedback returns focus to its page action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/feedback");
  const opener = page.getByTestId("feedback-page-open-dialog");
  await opener.click();
  const dialog = page.locator("#public-feedback-dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.locator("footer").scrollIntoViewIfNeeded();
  await expect(page.locator("footer")).toHaveAttribute("data-visible", "true");
  for (const line of await page.locator("footer .reveal-line").all()) {
    expect(await line.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});
