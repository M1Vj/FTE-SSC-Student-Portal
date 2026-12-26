import { expect, test } from "@playwright/test";
import { adminLogin, installLoginPacing } from "./helpers/admin-login.mjs";

const partialSignout =
  "You’re signed out of this browser. Other sessions may still be active. Sign in again, then sign out again to end those sessions, or contact a council admin for help.";

test("access preserves term and partial sign-out in the one homepage dialog", async ({ page }) => {
  await page.goto("/access?term=ay-2026-2027-first-semester&signout=partial");
  const dialog = page.getByRole("dialog", { name: "Admin sign in" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/\?term=ay-2026-2027-first-semester&signout=partial$/);
  await expect(dialog.getByRole("status").filter({ hasText: partialSignout })).toBeVisible();
  await expect(page.locator("dialog.public-admin-login-dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await expect(dialog).toBeHidden();
});

test("consumes one login intent and accepts a later identical intent", async ({ page }) => {
  await page.goto("/?login=admin");
  const dialog = page.getByRole("dialog", { name: "Admin sign in" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.evaluate(() => window.history.pushState(null, "", "/?login=admin"));
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("ignores foreign login intents", async ({ page }) => {
  await page.goto("/?login=other");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await expect(page.locator("dialog[open].public-admin-login-dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/login=other$/);
});

test("authenticated access redirects to admin and clean logout returns public", async ({
  page,
}) => {
  await adminLogin(page);
  await page.goto("/access");
  await expect(page).toHaveURL(/\/admin$/);
  await page.locator(".admin-account-button").click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("dialog[open].public-admin-login-dialog")).toHaveCount(0);
});

test("no-JavaScript access retains its server-action form and partial notice", async ({
  browser,
}) => {
  // This case includes a fresh no-JS document, a paced native POST and a
  // server-rendered redirect. Give those phases their own observable budget.
  test.setTimeout(60_000);
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await installLoginPacing(page);
    const form = page.locator("main .public-access-entry form");
    await test.step("render the no-JavaScript access form and partial notice", async () => {
      await page.goto("http://localhost:3002/access?signout=partial");
      await expect(page).toHaveURL(/\/access\?signout=partial$/);
      await expect(page.getByRole("status").filter({ hasText: partialSignout })).toBeVisible();
      await expect(form).toBeVisible();
    });
    const username = process.env.LOCAL_AUTH_TEST_USERNAME;
    const password = process.env.LOCAL_AUTH_TEST_PASSWORD;
    if (!username || !password) throw new Error("Disposable browser-test credentials are missing.");
    await test.step("fill disposable credentials", async () => {
      await form.locator('input[name="username"]').fill(username);
      await form.locator('input[name="password"]').fill(password);
      await form.getByRole("button", { name: "Sign in", exact: true }).focus();
      for (const name of ["username", "password"]) {
        const field = form.locator(`.public-access-floating-field:has(input[name="${name}"])`);
        // Native filled state must keep each label above the input's text
        // area after blur, without React adding its has-value class.
        await expect
          .poll(() =>
            field.evaluate((element) => {
              const input = element.querySelector("input")!;
              const label = element.querySelector("label")!;
              const style = getComputedStyle(input);
              const textTop = input.getBoundingClientRect().top + parseFloat(style.paddingTop);
              return label.getBoundingClientRect().bottom <= textTop;
            }),
          )
          .toBe(true);
      }
    });
    await test.step("activate the native sign-in button and follow the server redirect", async () => {
      const submit = form.getByRole("button", { name: "Sign in", exact: true });
      await expect(submit).toBeVisible();
      await expect(submit).toBeEnabled();
      // The finite page entrance moves the form for 440ms. Observe its end
      // before pointer actionability: with scripting disabled, the failed
      // runs stopped in Playwright's retry delay after that initial motion.
      await expect
        .poll(() =>
          page
            .locator("[data-public-main]")
            .evaluate((main) =>
              main
                .getAnimations()
                .every((animation) => ["finished", "idle"].includes(animation.playState)),
            ),
        )
        .toBe(true);
      await submit.click();
      await expect(page).toHaveURL(/\/admin$/);
    });
  } finally {
    await context.close();
  }
});

for (const width of [390, 768, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`admin login is placed and keyboard usable at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width,
        height: width === 390 ? 844 : width === 768 ? 1024 : 900,
      });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      await page.goto("/");
      await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();

      let trigger = page.locator(".public-access-link");
      if (width === 390) {
        await page.getByRole("button", { name: "Menu", exact: true }).click();
        trigger = page.locator(".public-mobile-admin-trigger");
        const menuRow = page.locator(".public-mobile-menu nav a").first();
        await expect
          .poll(() => menuRow.evaluate((el) => getComputedStyle(el).transform))
          .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
        const [row, admin] = await Promise.all([
          menuRow.evaluate((el) => ({
            font: getComputedStyle(el).fontFamily,
            size: getComputedStyle(el).fontSize,
            left: el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft),
          })),
          trigger.evaluate((el) => ({
            font: getComputedStyle(el).fontFamily,
            size: getComputedStyle(el).fontSize,
            left: el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft),
            width: el.getBoundingClientRect().width,
          })),
        ]);
        expect(admin.font).toBe(row.font);
        expect(admin.size).toBe(row.size);
        expect(Math.abs(admin.left - row.left)).toBeLessThanOrEqual(1);
        expect(admin.width).toBeGreaterThan(300);
      }

      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "Admin sign in" });
      await expect(dialog).toBeVisible();
      await expect
        .poll(() => dialog.evaluate((el) => getComputedStyle(el).transform))
        .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      const viewportHeight = width === 390 ? 844 : width === 768 ? 1024 : 900;
      // All viewports (including 390px phones) present the centered modal card,
      // matching desktop with rounded corners on all four sides.
      expect(Math.abs(box!.x + box!.width / 2 - width / 2)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.y + box!.height / 2 - viewportHeight / 2)).toBeLessThanOrEqual(2);
      expect(box!.width).toBeLessThanOrEqual(Math.min(width * 0.92, 440) + 1);
      expect(box!.y).toBeGreaterThanOrEqual(24);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewportHeight - 24);
      const chrome = await dialog.evaluate((el) => {
        const style = getComputedStyle(el);
        const before = getComputedStyle(el, "::before");
        return {
          topLeft: style.borderTopLeftRadius,
          bottomLeft: style.borderBottomLeftRadius,
          bottomRight: style.borderBottomRightRadius,
          beforeContent: before.content,
        };
      });
      expect(Number.parseFloat(chrome.topLeft)).toBeGreaterThanOrEqual(16);
      expect(chrome.bottomLeft).toBe(chrome.topLeft);
      expect(chrome.bottomRight).toBe(chrome.topLeft);
      expect(chrome.beforeContent).toBe("none");
      await expect(dialog.locator('input[name="username"]')).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(
        width === 390 ? page.getByRole("button", { name: "Menu", exact: true }) : trigger,
      ).toBeFocused();
    });
  }
}
