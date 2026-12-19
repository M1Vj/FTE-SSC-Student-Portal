import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { assertSandbox, installLoginPacing, sandboxOrigin } from "./helpers/admin-login.mjs";

const endpoint = "/api/admin/event-attendance";
const pagePath = "/admin/event-attendance";
let admin: Page;

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(75_000);
  const council = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  council.setDefaultTimeout(12_000);
  await council.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  let setupLink: URL;
  try {
    await assertSandbox();
    await installLoginPacing(council);
    const { LOCAL_AUTH_TEST_USERNAME: username, LOCAL_AUTH_TEST_PASSWORD: password } = process.env;
    if (!username || !password) throw new Error("Disposable sandbox login is unavailable.");
    await council.goto("/");
    await council.getByRole("button", { name: "Admin login", exact: true }).click();
    const login = council.getByRole("dialog", { name: "Admin sign in" });
    await login.locator('input[autocomplete="username"]').fill(username);
    await login.getByLabel("Password", { exact: true }).fill(password);
    await login.getByRole("button", { name: "Sign in", exact: true }).click();
    await council.waitForURL(`${sandboxOrigin}/admin`, {
      timeout: 20_000,
      waitUntil: "domcontentloaded",
    });
    await council.goto("/admin/settings?tab=accounts");
    const invite = council.getByRole("region", { name: "Invite an officer account" });
    await invite.getByLabel("Officer email").fill(`attendance-${randomUUID()}@example.invalid`);
    const dashboard = invite.getByRole("checkbox", { name: "Dashboard (always included)" });
    await expect(dashboard).toBeChecked();
    await expect(dashboard).toBeDisabled();
    await invite.getByRole("checkbox", { name: "Event attendance", exact: true }).check();
    await invite.getByRole("checkbox", { name: /I confirm this invitation/ }).check();
    await invite.getByRole("button", { name: "Create invitation" }).click();
    await expect(council.locator(".admin-accounts").getByRole("status")).toContainText(
      "does not send invitation email",
    );
    const link = council
      .getByRole("region", { name: "One-time setup link" })
      .getByRole("textbox", { name: "Setup link", exact: true });
    setupLink = new URL(await link.inputValue(), sandboxOrigin);
    if (setupLink.origin !== sandboxOrigin || setupLink.pathname !== "/access/setup")
      throw new Error("Expected a local officer setup link.");
  } finally {
    await council.context().close();
  }
  admin = await browser.newPage({ viewport: info.project.use.viewport });
  await admin.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  const password = randomUUID();
  await admin.goto(setupLink.href).catch(() => {
    throw new Error("Could not open the sandbox officer setup page.");
  });
  await admin.getByLabel("New password", { exact: true }).fill(password);
  await admin.getByLabel("Confirm password", { exact: true }).fill(password);
  await admin.getByRole("button", { name: "Set password", exact: true }).click();
  await admin.waitForURL(`${sandboxOrigin}/admin`);
});

test.afterAll(async () => {
  await admin?.context().close();
});

test.beforeEach(async () => {
  await admin.goto(pagePath);
  await admin.getByRole("button", { name: "New attendance event", exact: true }).click();
});

test.afterEach(async () => {
  await admin.unrouteAll({ behavior: "wait" });
});

test("creates a draft once and shows pending feedback until the save settles", async () => {
  const title = `Attendance feedback ${randomUUID()}`;
  const editor = admin.locator("form.ea-admin-form");
  await editor.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  let posts = 0;
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await admin.route(endpoint, async (route) => {
    if (route.request().method() === "POST") {
      posts++;
      await held;
    }
    await route.continue();
  });

  try {
    const save = editor.getByRole("button", { name: "Save event", exact: true });
    await save.scrollIntoViewIfNeeded();
    await editor.evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    const pending = editor.getByRole("button", { name: "Saving…", exact: true });
    await expect(pending).toBeInViewport({ timeout: 2_000 });
    await expect(pending).toBeDisabled();
    await expect(pending).toHaveAttribute("aria-busy", "true");
    await expect(editor.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await expect.poll(() => posts).toBe(1);
    await expect(pending).toBeVisible();
  } finally {
    release();
  }

  await expect(admin.getByRole("heading", { name: title })).toBeVisible();
  const confirmation = admin.getByRole("status").filter({ hasText: "Event saved." });
  await expect(confirmation).toBeInViewport();
  await expect(confirmation).toBeFocused();
  expect(posts).toBe(1);
  await admin.reload();
  await expect(admin.getByRole("button", { name: title, exact: true })).toBeVisible();
});

test("explains a missing title without sending a save request", async () => {
  const editor = admin.locator("form.ea-admin-form");
  let posts = 0;
  await admin.route(endpoint, async (route) => {
    if (route.request().method() === "POST") posts++;
    await route.continue();
  });
  const save = editor.getByRole("button", { name: "Save event", exact: true });
  await save.click();
  const alert = editor.getByRole("alert");
  await expect(alert).toContainText("Title is required.", { timeout: 2_000 });
  await expect(alert).toBeInViewport();
  await expect(alert).toBeFocused();
  await expect(save).toBeEnabled();
  expect(posts).toBe(0);
});

test("puts the actual server validation error beside the form actions", async () => {
  const editor = admin.locator("form.ea-admin-form");
  await editor.getByRole("textbox", { name: "Title", exact: true }).fill("Invalid registration");
  await editor.getByLabel("Registration closes").fill("2000-01-01T00:00");
  const rejected = admin.waitForResponse(
    (response) => response.url().endsWith(endpoint) && response.request().method() === "POST",
  );
  await editor.getByRole("button", { name: "Save event", exact: true }).click();
  expect((await rejected).status()).toBe(400);
  const alert = editor.getByRole("alert");
  await expect(alert).toHaveText("Registration needs a valid separate time window.", {
    timeout: 2_000,
  });
  await expect(alert).toBeInViewport();
  await expect(alert).toBeFocused();
  await expect(editor.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
    "Invalid registration",
  );
});

test("retains input and lets officers retry after transport and API failures", async () => {
  const title = `Retry attendance ${randomUUID()}`;
  const editor = admin.locator("form.ea-admin-form");
  const titleField = editor.getByRole("textbox", { name: "Title", exact: true });
  await titleField.fill(title);
  let posts = 0;
  await admin.route(endpoint, async (route) => {
    if (route.request().method() === "POST") {
      posts++;
      if (posts === 1) return route.abort("failed");
      if (posts === 2) return route.fulfill({ status: 503, body: "Service unavailable" });
    }
    await route.continue();
  });

  const save = editor.getByRole("button", { name: "Save event", exact: true });
  const alert = editor.getByRole("alert");
  for (const expected of [
    "Could not confirm the save. Check the event list before retrying.",
    "Attendance service is unavailable. Try again shortly.",
  ]) {
    await save.click();
    await expect(alert).toHaveText(expected, { timeout: 2_000 });
    await expect(alert).toBeInViewport();
    await expect(alert).toBeFocused();
    await expect(titleField).toHaveValue(title);
    await expect(save).toBeEnabled();
  }

  await save.click();
  await expect(admin.getByRole("heading", { name: title })).toBeVisible();
  expect(posts).toBe(3);
});

test("shows a saved event even when the list refresh and details fail", async () => {
  const title = `Saved attendance ${randomUUID()}`;
  const editor = admin.locator("form.ea-admin-form");
  await editor.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await admin.route(endpoint, (route) =>
    route.request().method() === "GET" ? route.fulfill({ status: 503 }) : route.continue(),
  );
  await admin.route(`${endpoint}?code=*`, (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Attendance data is unavailable. Retry shortly." },
    }),
  );
  await editor.getByRole("button", { name: "Save event", exact: true }).click();
  const alert = admin.locator(".ea-admin").getByRole("alert");
  await expect(alert).toHaveText(
    "Event saved, but its details could not load. Select the event to try again.",
    { timeout: 2_000 },
  );
  await expect(alert).toBeInViewport();
  await expect(alert).toBeFocused();
  await expect(editor).toHaveCount(0);
  const saved = admin.getByRole("button", { name: title, exact: true });
  await expect(saved).toBeVisible();
  await admin.unroute(`${endpoint}?code=*`);
  await saved.click();
  await expect(admin.getByRole("heading", { name: title })).toBeVisible();
});
