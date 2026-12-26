import { expect, test } from "@playwright/test";
import { sandboxOrigin } from "./helpers/admin-login.mjs";

const partialSignout =
  "You’re signed out of this browser. Other sessions may still be active. Sign in again, then sign out again to end those sessions, or contact a council admin for help.";

test("opening Admin consumes only the sign-in flag without reloading the publication", async ({
  page,
}) => {
  const term = "ay-2026-2027-first-semester";
  const base = sandboxOrigin;
  let requested = 0;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) {
      await route.abort();
      return;
    }
    if (
      url.pathname === "/" &&
      url.searchParams.get("term") === term &&
      url.searchParams.get("signout") === "partial" &&
      !url.searchParams.has("login") &&
      (await route.request().headerValue("rsc")) === "1"
    ) {
      requested++;
      await held;
    }
    await route.fallback();
  });

  try {
    await page.goto(`/?term=${term}&signout=partial&login=admin#documents`);
    const dialog = page.getByRole("dialog", { name: "Admin sign in" });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(`${base}/?term=${term}&signout=partial#documents`);
    await expect(dialog.getByRole("status").filter({ hasText: partialSignout })).toBeVisible();
    await expect(page.locator("dialog.public-admin-login-dialog")).toHaveCount(1);
    await expect(dialog.locator('input[name="username"]')).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // Escape may also close the public Documents section. Preserve whatever
    // fragment the homepage has when the second sign-in begins.
    const secondHomepage = new URL(page.url());
    expect(secondHomepage.searchParams.get("term")).toBe(term);
    expect(secondHomepage.searchParams.get("signout")).toBe("partial");
    await page.evaluate((href) => {
      const url = new URL(href);
      url.searchParams.set("login", "admin");
      history.pushState(null, "", url);
    }, secondHomepage.href);
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(secondHomepage.href);
    expect(requested).toBe(0);
  } finally {
    release();
  }
});

// Hold both ways the initial section can finish landing, so this does not
// depend on whether sign-in hydrates before or after the section in CI.
for (const width of [1440, 393]) {
  test(`direct Admin sign-in keeps a pending Documents bookmark at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      const w = window as Window & { releaseSectionTest?: () => void };
      const fontsReady = document.fonts.ready;
      let release!: () => void;
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      Object.defineProperty(document.fonts, "ready", {
        configurable: true,
        get: () => hold.then(() => fontsReady),
      });
      const setTimer = window.setTimeout;
      window.setTimeout = function (handler: TimerHandler, time?: number, ...args: unknown[]) {
        if (
          time === 1500 &&
          typeof handler === "function" &&
          String(handler).includes("public-section-landed")
        ) {
          return setTimer(() => {
            void hold.then(() => handler(...args));
          }, time);
        }
        return setTimer(handler, time, ...args);
      } as typeof window.setTimeout;
      w.releaseSectionTest = release;
    });

    let publicationReloads = 0;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== sandboxOrigin) return route.abort();
      if (
        url.pathname === "/" &&
        url.searchParams.get("signout") === "partial" &&
        !url.searchParams.has("login") &&
        (await route.request().headerValue("rsc")) === "1"
      ) {
        publicationReloads++;
      }
      return route.fallback();
    });

    const path = "/?term=ay-2026-2027-first-semester&signout=partial";
    await page.goto(path + "&login=admin#documents");
    try {
      const dialog = page.getByRole("dialog", { name: "Admin sign in" });
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      await expect(dialog.getByRole("status").filter({ hasText: partialSignout })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-pending-section-hash", "documents");
      await expect(page).toHaveURL(sandboxOrigin + path + "#documents");
      await expect(dialog.locator('input[name="username"]')).toBeFocused();
    } finally {
      await page.evaluate(() =>
        (window as Window & { releaseSectionTest?: () => void }).releaseSectionTest?.(),
      );
    }
    await expect(page.locator("html")).not.toHaveAttribute("data-pending-section-hash", /.+/);
    await expect(page).toHaveURL(sandboxOrigin + path + "#documents");
    expect(publicationReloads).toBe(0);
  });
}
