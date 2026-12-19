import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { installLoginPacing } from "./helpers/admin-login.mjs";

const loginHelper = new URL("./helpers/admin-login.mjs", import.meta.url);
async function adminLogin(page: Page): Promise<boolean> {
  const helper = (await import(loginHelper.href)) as {
    adminLogin: (page: Page) => Promise<boolean>;
  };
  return helper.adminLogin(page);
}

async function openAdminDialog(page: Page) {
  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  await expect(header).toHaveAttribute("data-public-shell-ready", "true");
  const menu = header.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) {
    if ((await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
    await header.locator(".public-mobile-admin-trigger").click();
  } else {
    await header.getByRole("button", { name: "Admin login", exact: true }).click();
  }
  await expect(page.getByRole("dialog", { name: "Admin sign in" })).toBeVisible();
}

async function openAccessDialog(page: Page) {
  await page.goto("/access");
  await expect(page.getByRole("dialog", { name: "Admin sign in" })).toBeVisible();
}

test.use({ trace: "off", screenshot: "off", video: "off" });
test.beforeEach(async ({ page }) => {
  await installLoginPacing(page);
});

test("sign-in identifier uses email-friendly text input while preserving username autofill", async ({
  page,
}) => {
  await openAccessDialog(page);
  const identifier = page.locator('dialog[open] input[name="username"]');
  await expect(identifier).toHaveAttribute("type", "text");
  await expect(identifier).toHaveAttribute("autocomplete", "username");
  await expect(identifier).toHaveAttribute("inputmode", "email");
  await expect(identifier).toHaveAttribute("autocapitalize", "none");
  await expect(identifier).toHaveAttribute("spellcheck", "false");
  await expect(identifier).toHaveAttribute("maxlength", "254");
});

test("typing an invalid identifier does not show a validity cue", async ({ page }) => {
  await openAccessDialog(page);
  await page.locator('dialog[open] input[name="username"]').fill("invalid");
  await expect(page.getByText(/valid/i)).toHaveCount(0);
});

test("empty access form submission shows field errors and focuses the identifier", async ({
  page,
}) => {
  await openAccessDialog(page);
  const identifier = page.locator('dialog[open] input[name="username"]');
  await expect(page.getByRole("dialog").getByText("Email or username", { exact: true })).toHaveText(
    "Email or username",
  );
  const identifierError = "Enter your email or username";
  const submit = page.getByRole("button", { name: "Sign in", exact: true });

  await expect(submit).toBeEnabled();
  await submit.click();

  await expect(page.getByText(identifierError, { exact: true })).toBeVisible();
  await expect(page.getByText("Enter your password", { exact: true })).toBeVisible();
  await expect(identifier).toBeFocused();
  await expect(identifier).toHaveAttribute("aria-describedby", /username-error/);
  await expect(page.locator('dialog[open] input[name="password"]')).toHaveAttribute(
    "aria-describedby",
    /password-error/,
  );
});

test("wrong credentials receive a generic error", async ({ page }) => {
  await openAccessDialog(page);
  const genericError = "Check your email or username and password.";
  await page
    .locator('dialog[open] input[name="username"]')
    .fill(`absent-${randomUUID()}@example.edu`);
  await page.locator('dialog[open] input[name="password"]').fill("invalid-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText(genericError)).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/$/);
});

test("dialog identifier preserves long email addresses and password visibility is keyboard operable", async ({
  page,
}) => {
  await page.goto("/");
  await openAdminDialog(page);
  const dialog = page.getByRole("dialog", { name: "Admin sign in" });
  const identifier = dialog.locator('input[name="username"]');
  await expect(identifier).toHaveAttribute("type", "text");
  await expect(identifier).toHaveAttribute("inputmode", "email");
  await expect(identifier).toHaveAttribute("autocomplete", "username");
  await expect(identifier).toHaveAttribute("autocapitalize", "none");
  await expect(identifier).toHaveAttribute("spellcheck", "false");
  await expect(identifier).toHaveAttribute("maxlength", "254");

  const sixtyCharacters = `${"a".repeat(49)}@vsu.edu.ph`;
  expect(sixtyCharacters).toHaveLength(60);
  await identifier.fill(sixtyCharacters);
  await expect(identifier).toHaveValue(sixtyCharacters);

  const longerEmail = `${"a".repeat(60)}@vsu.edu.ph`;
  await identifier.fill(longerEmail);
  await expect(identifier).toHaveValue(longerEmail);

  const password = dialog.locator('input[name="password"]');
  await expect(password).toHaveAttribute("maxlength", "256");
  const show = dialog.getByRole("button", { name: "Show password" });
  await password.focus();
  await page.keyboard.press("Tab");
  await expect(show).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(password).toHaveAttribute("type", "text");
  const hide = dialog.getByRole("button", { name: "Hide password" });
  await expect(hide).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(password).toHaveAttribute("type", "password");
  await expect(dialog.getByRole("button", { name: "Show password" })).toBeFocused();
});

test("late sign-in startup cannot steal newer keyboard focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  await expect(header).toHaveAttribute("data-public-shell-ready", "true");

  await page.evaluate(() => {
    const nativeShow = HTMLDialogElement.prototype.showModal;
    const nativeFrame = window.requestAnimationFrame;
    const held: FrameRequestCallback[] = [];
    const probe = window as Window & { fteTestReleaseSignInFocus?: () => void };
    probe.fteTestReleaseSignInFocus = () => {
      if (held.length !== 1) throw new Error(`Expected one focus callback; got ${held.length}`);
      const callback = held.shift();
      if (!callback) throw new Error("Missing queued focus callback");
      callback(performance.now());
    };
    HTMLDialogElement.prototype.showModal = function () {
      nativeShow.call(this);
      if (this.id !== "public-admin-login-dialog") return;
      window.requestAnimationFrame = (callback) => {
        held.push(callback);
        this.dataset.testHeldFocusCount = String(held.length);
        return nativeFrame.call(window, () => {});
      };
      queueMicrotask(() => {
        window.requestAnimationFrame = nativeFrame;
      });
    };
  });

  const menu = header.getByRole("button", { name: "Menu", exact: true });
  const opener = (await menu.isVisible())
    ? menu
    : header.getByRole("button", { name: "Admin login", exact: true });
  await openAdminDialog(page);
  const dialog = page.getByRole("dialog", { name: "Admin sign in" });
  await expect(dialog).toHaveAttribute("data-test-held-focus-count", "1");
  const password = dialog.locator('input[name="password"]');
  const show = dialog.getByRole("button", { name: "Show password", exact: true });
  await password.focus();
  await page.keyboard.press("Tab");
  await expect(show).toBeFocused();
  const release = () =>
    page.evaluate(() => {
      const probe = window as Window & { fteTestReleaseSignInFocus?: () => void };
      if (!probe.fteTestReleaseSignInFocus) throw new Error("Missing focus probe");
      probe.fteTestReleaseSignInFocus();
    });
  await release();
  await expect(show).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await openAdminDialog(page);
  await expect(dialog).toHaveAttribute("data-test-held-focus-count", "1");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await release();
  await expect(opener).toBeFocused();
  await expect(dialog).toBeHidden();
});

test("dialog fields have unique ids and clear credentials when closed", async ({ page }) => {
  await page.goto("/");
  const fieldIds = await page
    .locator("dialog.public-admin-login-dialog .public-access-form [id]")
    .evaluateAll((elements) => elements.map((element) => element.id));
  expect(new Set(fieldIds).size).toBe(fieldIds.length);

  await openAdminDialog(page);
  let dialog = page.getByRole("dialog", { name: "Admin sign in" });
  const identifier = dialog.locator('input[name="username"]');
  const password = dialog.locator('input[name="password"]');
  await identifier.fill("admin-user");
  await password.fill("password-for-test");
  await dialog.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");

  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await openAdminDialog(page);
  dialog = page.getByRole("dialog", { name: "Admin sign in" });
  await expect(dialog.locator('input[name="username"]')).toHaveValue("");
  await expect(dialog.locator('input[name="password"]')).toHaveValue("");
  await expect(dialog.locator('input[name="password"]')).toHaveAttribute("type", "password");
});

test("empty dialog submission shows inline errors and focuses the identifier", async ({ page }) => {
  await page.goto("/");
  await openAdminDialog(page);
  const dialog = page.getByRole("dialog", { name: "Admin sign in" });
  const identifier = dialog.locator('input[name="username"]');
  const identifierId = await identifier.getAttribute("id");
  if (!identifierId) throw new Error("The dialog identifier field must have an id.");
  await expect(dialog.locator(`label[for="${identifierId}"]`)).toHaveText("Email or username");
  const identifierError = "Enter your email or username";
  const submit = dialog.getByRole("button", { name: "Sign in", exact: true });

  await expect(submit).toBeEnabled();
  await submit.click();

  await expect(dialog.getByText(identifierError, { exact: true })).toBeVisible();
  await expect(dialog.getByText("Enter your password", { exact: true })).toBeVisible();
  await expect(identifier).toBeFocused();
  await expect(identifier).toHaveAttribute("aria-describedby", /username-error/);
  await expect(dialog.locator('input[name="password"]')).toHaveAttribute(
    "aria-describedby",
    /password-error/,
  );
});

test("sign-in submit shows pending feedback and disables duplicate submits", async ({ page }) => {
  let postCount = 0;
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST") {
      postCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    await route.fallback();
  });
  await openAccessDialog(page);
  await page.locator('dialog[open] input[name="username"]').fill("pending-test-user");
  await page.locator('dialog[open] input[name="password"]').fill("pending-test-password");
  const submit = page.getByRole("button", { name: "Sign in", exact: true });
  const submission = submit.click();
  const pendingSubmit = page.locator('dialog[open] form button[type="submit"]');
  await expect(page.getByText("Signing in…", { exact: true })).toBeVisible();
  await expect(pendingSubmit).toBeDisabled();
  await page.locator('dialog[open] input[name="username"]').press("Enter");
  await expect(pendingSubmit.locator(".public-access-submit-spinner")).toBeVisible();
  await expect(page.locator("dialog[open] form")).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => postCount).toBe(1);
  await submission;
  await expect(page.getByText(/Check your email(?: or username)? and password\./)).toBeVisible({
    timeout: 20_000,
  });
});

test("editing credentials while a request is pending does not hide the server response", async ({
  page,
}) => {
  let postCount = 0;
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST") {
      postCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    await route.fallback();
  });
  await openAccessDialog(page);
  const identifier = page.locator('dialog[open] input[name="username"]');
  const error = "Check your email or username and password.";
  await identifier.fill(`absent-${randomUUID()}@example.edu`);
  await page.locator('dialog[open] input[name="password"]').fill("invalid-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Signing in…", { exact: true })).toBeVisible();
  await identifier.fill("edited@example.edu");
  await expect(page.getByText(error, { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(postCount).toBe(1);
});

test("admin API rejects anonymous writes", async ({ request }) => {
  const anonymous = await request.patch("/api/admin/projects", {
    data: { id: "test-project", detailsPublic: true },
    headers: { origin: "http://localhost:3002" },
  });
  expect(anonymous.status()).toBe(401);
});

test("legacy username signs in and logout revokes a copied cookie", async ({
  page,
  context,
  baseURL,
}) => {
  expect(await adminLogin(page)).toBe(true);
  const session = (await context.cookies()).find((cookie) => cookie.name === "fte-local-admin");
  expect(session).toBeDefined();
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Strict");
  await page.locator(".admin-account-button").click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  if (!session) return;
  await context.addCookies([
    { name: session.name, value: session.value, url: baseURL ?? "http://localhost:3002" },
  ]);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/$/);
});

test("configured email signs in", async ({ page }) => {
  const email = process.env.LOCAL_AUTH_TEST_EMAIL;
  const password = process.env.LOCAL_AUTH_TEST_PASSWORD;
  test.skip(!email || !password, "Requires disposable email credentials on the sandbox server.");
  await openAccessDialog(page);
  await page.locator('dialog[open] input[name="username"]').fill(email ?? "");
  await page.locator('dialog[open] input[name="password"]').fill(password ?? "");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });
});
