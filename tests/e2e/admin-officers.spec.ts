import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectEqualHeights, expectSameLeft, expectSameTop } from "./helpers/geometry";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0 });
test.setTimeout(120_000);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
if (baseURL !== "http://localhost:3002") throw new Error("Officers tests require the sandbox.");

async function signIn(page: Page) {
  const helper = await import(new URL("./helpers/admin-login.mjs", import.meta.url).href);
  try {
    expect(await helper.adminLogin(page, baseURL)).toBe(true);
  } catch {
    for (const selector of ['input[autocomplete="username"]', 'input[type="password"]']) {
      const field = page.locator(selector);
      if (await field.count()) await field.fill("");
    }
    throw new Error(
      "Sandbox sign-in did not complete; the runtime owner must restore the authorized :3002 login.",
    );
  }
  await page.goto("/admin/officers");
  await expect(
    page.getByRole("heading", { level: 1, name: "Officers", exact: true }),
  ).toBeVisible();
}
function rows(page: Page) {
  return page.viewportSize()!.width < 768
    ? page.locator(".adm-scroll-list li")
    : page.locator(".adm-scroll-table tbody tr");
}
function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/**
 * Matches a field by its exact label text, allowing the kit's required and
 * optional markers ("Full name" / "Full name *" / "Committee (optional)"),
 * which live inside the label element and so are part of the text Playwright
 * matches against.
 */
function field(dialog: Locator, label: string) {
  return dialog
    .getByLabel(
      new RegExp(
        "^" + escapeRegExp(label) + "(?:\\s*\\*)?(?:\\s+required)?(?:\\s*\\(optional\\))?$",
        "i",
      ),
    )
    .and(dialog.locator("input, select, textarea"));
}
async function filter(page: Page) {
  await page.getByRole("button", { name: /^Filter/ }).click();
  const panel = page.locator(".adm-filter-menu");
  await expect(panel).toBeVisible();
  return panel;
}
async function detail(page: Page) {
  await page.goto("/admin/officers?id=A");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}
async function restoreActive(page: Page) {
  const dialog = await detail(page);
  const restore = dialog.getByRole("button", { name: "Restore as active", exact: true });
  if (await restore.count()) {
    await restore.click();
    await expect(
      dialog.getByRole("button", { name: "Mark as former officer", exact: true }),
    ).toBeVisible();
  }
}

test("v3 toolbar, concise controls, single surface and responsive directory", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.locator(".adm-surface--list")).toHaveCount(1);
  await expect(page.locator(".adm-surface--list .adm-surface")).toHaveCount(0);
  await expect(
    page.locator(".admin-kit-stat, .adm-stat, [data-tour='officers-stats']"),
  ).toHaveCount(0);
  await expect(page.getByLabel("Sort by")).toHaveCount(0);
  const panel = await filter(page);
  await expect(panel.getByRole("button", { name: /^About/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "Done", exact: true }).click();
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: /^Sort/ }).click();
  await expect(page.locator(".adm-sort-menu")).toBeVisible();
  await expect(page.locator(".adm-sort-menu").getByRole("button", { name: /^About/ })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  for (const width of [320, 390, 640, 767, 768, 834, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(rows(page).first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
    await expect(page.getByRole("button", { name: "Add officer", exact: true })).toBeVisible();
    const peers = [
      page.getByRole("button", { name: /^Filter/ }),
      page.getByRole("button", { name: /^Sort/ }),
      page.getByRole("button", { name: "Add officer", exact: true }),
    ];
    await expect(async () => {
      await expectEqualHeights(peers);
      await expectSameTop(peers);
      if (width === 320) {
        const controls = await page.locator(".adm-page-toolbar__controls").boundingBox();
        const add = await peers[2].boundingBox();
        expect(Math.abs(controls!.x + controls!.width - add!.x - add!.width)).toBeLessThanOrEqual(
          1,
        );
      }
      if (width === 1440) await expectSameTop([page.getByLabel("Search officers"), ...peers]);
    }).toPass();
    await expectSameLeft([
      page.locator(".adm-page-toolbar-wrap"),
      page.locator(".adm-surface--list"),
    ]);
    if (width < 768) {
      await expect(page.locator(".adm-scroll-table table")).toBeHidden();
      await expect(page.locator(".adm-scroll-list")).toBeVisible();
    } else {
      for (const name of ["Officer", "Position", "Committee", "Attendance", "Status"])
        await expect(page.getByRole("columnheader", { name, exact: true })).toBeVisible();
      await expect(page.locator(".adm-scroll-list")).toBeHidden();
    }
  }
});

test("the icon-only Filter contains the active count at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await signIn(page);
  await page.goto("/admin/officers?former=1");
  const filterButton = page.getByRole("button", { name: "Filter, 1 filter active" });
  const badge = filterButton.locator(".adm-filter-badge");
  await expect(filterButton.locator(".adm-filter-button__label")).toBeHidden();
  await expect(badge).toBeInViewport();
  await expect(badge).toHaveText("1");
  await expect
    .poll(() =>
      badge.evaluate((element) => {
        const badge = element.getBoundingClientRect();
        const button = element.closest("button")!.getBoundingClientRect();
        return Math.min(
          badge.left - button.left,
          button.right - badge.right,
          badge.top - button.top,
          button.bottom - badge.bottom,
        );
      }),
    )
    .toBeGreaterThan(0);
});

test("search, committee union, former filter, sort, reload and clear preserve foreign URL keys", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/admin/officers?offTest=preserved");
  await page.getByLabel("Search officers").fill("Mara");
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("Mara");
  await expect(rows(page).first()).toContainText("Mara");
  await page.reload();
  await expect(page.getByLabel("Search officers")).toHaveValue("Mara");
  await page.getByRole("button", { name: "Remove filter Search: “Mara”" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBeNull();
  const panel = await filter(page);
  const committees = panel
    .getByRole("group", { name: "Committee", exact: true })
    .getByRole("checkbox");
  expect(await committees.count()).toBeGreaterThanOrEqual(2);
  const first = await committees
    .nth(0)
    .locator("..")
    .locator(".adm-filter-menu__label")
    .innerText();
  const second = await committees
    .nth(1)
    .locator("..")
    .locator(".adm-filter-menu__label")
    .innerText();
  await committees.nth(0).click();
  await expect(committees.nth(0)).toBeChecked();
  await expect.poll(() => new URL(page.url()).searchParams.getAll("committee")).toEqual([first]);
  await committees.nth(1).click();
  await expect(committees.nth(1)).toBeChecked();
  await expect
    .poll(() => new URL(page.url()).searchParams.getAll("committee"))
    .toEqual([first, second]);
  await panel.getByRole("button", { name: "Done", exact: true }).click();
  await expect(rows(page).first()).toBeVisible();
  for (const text of await rows(page).allInnerTexts())
    expect(text.includes(first) || text.includes(second)).toBe(true);
  await page.getByRole("button", { name: "Remove filter Committee: " + first }).click();
  await expect.poll(() => new URL(page.url()).searchParams.getAll("committee")).toEqual([second]);
  await page.getByRole("button", { name: "Clear all", exact: true }).click();
  const formerPanel = await filter(page);
  await formerPanel.getByRole("checkbox", { name: "Former officers", exact: true }).click();
  await expect(
    formerPanel.getByRole("checkbox", { name: "Former officers", exact: true }),
  ).toBeChecked();
  await expect.poll(() => new URL(page.url()).searchParams.get("former")).toBe("1");
  await formerPanel.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: /^Sort/ }).click();
  await page.getByRole("menuitemradio", { name: "Attendance high to low", exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("sort")).toBe("attendance-desc");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Remove filter Former officers included" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear all", exact: true }).click();
  await page.getByLabel("Search officers").fill("OFF-no-match-unique");
  await expect(
    page.getByRole("heading", { name: "No officers match these filters" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByLabel("Search officers")).toHaveValue("");
  expect(new URL(page.url()).searchParams.get("offTest")).toBe("preserved");
  await page.goto("/admin/officers?page=999&offTest=preserved");
  await expect.poll(() => new URL(page.url()).searchParams.get("page")).not.toBe("999");
  expect(new URL(page.url()).searchParams.get("offTest")).toBe("preserved");
});

test("add validation keeps fields, focuses error and protects a dirty draft in one modal", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("button", { name: "Add officer", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add officer", exact: true });
  await field(dialog, "Full name").fill("OFF validation fixture");
  await field(dialog, "Position").fill("Sports Coordinator");
  await field(dialog, "Committee").selectOption("__new__");
  await expect(field(dialog, "New committee name")).toBeFocused();
  await field(dialog, "New committee name").fill("OFF validation committee");
  await field(dialog, "Email").fill("not-an-email");
  const submit = dialog.getByRole("button", { name: "Add officer", exact: true });
  await expect(submit).toBeInViewport();
  await submit.click();
  await expect(dialog.locator(".admin-kit-error-summary")).toContainText(
    "Enter a valid email address",
  );
  await expect(dialog.locator(".admin-kit-error-summary h2")).toHaveText(
    "Officer input is invalid.",
  );
  await expect(field(dialog, "Email")).toBeFocused();
  await expect(field(dialog, "Full name")).toHaveValue("OFF validation fixture");
  await expect(
    page.locator(".admin-kit-toast").filter({ hasText: "Officer input is invalid." }),
  ).toHaveCount(0);
  await field(dialog, "Office hours").fill("Tue & Thu, 1–3 PM");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const discard = page.getByRole("dialog", { name: "Discard unsaved changes?", exact: true });
  await expect(discard).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await discard.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(field(dialog, "Office hours")).toHaveValue("Tue & Thu, 1–3 PM");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await discard.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("detail, history and edit keep one modal, save once and restore exact officer fields", async ({
  page,
}) => {
  await signIn(page);
  const dialog = await detail(page);
  const originalName = (
    await dialog.locator(".adm-dialog__head h2 > span").first().innerText()
  ).trim();
  await expect(dialog.getByRole("heading", { name: "Officer details", exact: true })).toBeVisible();
  await expect(dialog.locator("#officer-history-heading")).toContainText("Attendance history");
  await expect(dialog.locator('a[href^="mailto:"]')).toHaveAttribute("href", /^mailto:/);
  await dialog.getByRole("button", { name: "History", exact: true }).click();
  await expect(dialog).toHaveAccessibleName(originalName + " history");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  const original = Object.fromEntries(
    await Promise.all(
      ["Full name", "Position", "Committee", "Email", "Office hours"].map(async (label) => [
        label,
        await field(dialog, label).inputValue(),
      ]),
    ),
  );
  const uniqueName = "OFF edit " + test.info().project.name + " " + Date.now();
  let posts = 0;
  await page.route("**/admin/officers*", async (route) => {
    if (route.request().method() === "POST") posts++;
    await route.continue();
  });
  try {
    await field(dialog, "Full name").fill(uniqueName);
    await field(dialog, "Position").fill("Sports Coordinator");
    await field(dialog, "Committee").selectOption("__new__");
    await field(dialog, "New committee name").fill("zz-OFF committee " + uniqueName);
    await field(dialog, "Email").fill("off-test@example.invalid");
    await field(dialog, "Office hours").fill("Tue & Thu, 1–3 PM");
    await page.evaluate(() => {
      const form = document.querySelector<HTMLFormElement>("#officer-editor-form");
      form?.requestSubmit();
      form?.requestSubmit();
    });
    await expect(dialog).toHaveAccessibleName(uniqueName);
    expect(posts).toBe(1);
    await page.unroute("**/admin/officers*");
    await page.reload();
    await expect(dialog).toHaveAccessibleName(uniqueName);
    await expect(dialog.locator('a[href="mailto:off-test@example.invalid"]')).toBeVisible();
    await expect(dialog).toContainText("Sports Coordinator");
    await expect(dialog).toContainText("zz-OFF committee " + uniqueName);
    await expect(dialog).toContainText("Tue & Thu, 1–3 PM");
  } finally {
    await page.unroute("**/admin/officers*");
    await detail(page);
    await dialog.getByRole("button", { name: "Edit", exact: true }).click();
    for (const label of ["Full name", "Position", "Email", "Office hours"])
      await field(dialog, label).fill(original[label]);
    const committee = field(dialog, "Committee");
    if (
      await committee
        .locator("option")
        .evaluateAll(
          (options, value) =>
            options.some((option) => (option as HTMLOptionElement).value === value),
          original.Committee,
        )
    ) {
      await committee.selectOption(original.Committee);
    } else {
      await committee.selectOption("__new__");
      await field(dialog, "New committee name").fill(original.Committee);
    }
    await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(dialog).toHaveAccessibleName(originalName);
  }
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(
    "former reason validation, pending lock, Undo and exact restoration (" + reducedMotion + ")",
    async ({ page }) => {
      await signIn(page);
      await page.emulateMedia({ reducedMotion });
      const dialog = await detail(page);
      await expect(
        dialog.getByRole("button", { name: "Mark as former officer", exact: true }),
      ).toBeVisible();
      let release: (() => void) | undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let posts = 0;
      let body = "";
      await page.route("**/admin/officers*", async (route) => {
        if (route.request().method() === "POST") {
          posts++;
          body = route.request().postData() ?? "";
          await gate;
        }
        await route.continue();
      });
      try {
        await dialog.getByRole("button", { name: "Mark as former officer", exact: true }).click();
        const confirm = page.getByRole("dialog", { name: "Mark as former officer?", exact: true });
        await expect(page.getByRole("dialog")).toHaveCount(1);
        await expect(confirm).toContainText(
          "They’ll be hidden from new attendance lists. Their history stays.",
        );
        const reason = field(confirm, "Reason");
        const submit = confirm.getByRole("button", { name: "Mark as former officer", exact: true });
        // A destructive confirmation must open on a safe cancel affordance, never
        // on the heading or the submit button. The confirm is a pushed view, so the
        // first cancel-focus control in the shared dialog is the stack Back button
        // and the footer Cancel sits after it; both abort without writing.
        await expect(confirm.locator("[data-dialog-cancel]").first()).toBeFocused();
        await expect(
          confirm.getByRole("button", { name: /^(Back|Cancel)$/ }).first(),
        ).toBeFocused();
        await reason.fill("short");
        await submit.click();
        await expect(reason).toBeFocused();
        await expect(reason).toHaveAttribute("aria-invalid", "true");
        await expect(confirm).toContainText("Write at least 10 characters.");
        expect(posts).toBe(0);
        await reason.fill("x".repeat(501));
        await submit.click();
        await expect(confirm).toContainText("Use no more than 500 characters.");
        expect(posts).toBe(0);
        await reason.fill("OFF fixture completed the council term.");
        await confirm.getByRole("button", { name: "Back", exact: true }).click();
        await dialog.getByRole("button", { name: "Mark as former officer", exact: true }).click();
        await expect(reason).toHaveValue("OFF fixture completed the council term.");
        await submit.click();
        await expect.poll(() => posts).toBe(1);
        expect(body).toContain("OFF fixture completed the council term.");
        await expect(reason).toBeDisabled();
        await expect(submit).toBeDisabled();
        await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
        await confirm.getByRole("button", { name: "Back", exact: true }).click();
        await expect(confirm).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(confirm).toBeVisible();
        await confirm.getByRole("button", { name: "Close", exact: true }).click();
        await expect(confirm).toBeVisible();
        await page.evaluate(() =>
          document.querySelector<HTMLFormElement>("#officer-status-A")?.requestSubmit(),
        );
        expect(posts).toBe(1);
        release?.();
        await expect(dialog.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
        await expect(dialog.getByRole("button", { name: "Undo", exact: true })).toBeFocused();
        await page.unroute("**/admin/officers*");
        await dialog.getByRole("button", { name: "Undo", exact: true }).click();
        await expect(
          dialog.getByRole("button", { name: "Mark as former officer", exact: true }),
        ).toBeVisible();
      } finally {
        release?.();
        await page.unroute("**/admin/officers*");
        await restoreActive(page);
      }
    },
  );
}

test("pending add locks every field, prevents duplicates and preserves rejected input", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("button", { name: "Add officer", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add officer", exact: true });
  await field(dialog, "Full name").fill("OFF pending fixture");
  await field(dialog, "Position").fill("Sports Coordinator");
  await field(dialog, "Committee").selectOption("__new__");
  await field(dialog, "New committee name").fill("OFF pending committee");
  await field(dialog, "Email").fill("not-an-email");
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let posts = 0;
  await page.route("**/admin/officers*", async (route) => {
    if (route.request().method() === "POST") {
      posts++;
      await gate;
    }
    await route.continue();
  });
  try {
    await dialog.getByRole("button", { name: "Add officer", exact: true }).click();
    await expect.poll(() => posts).toBe(1);
    for (const label of [
      "Full name",
      "Position",
      "Committee",
      "New committee name",
      "Email",
      "Office hours",
    ])
      await expect(field(dialog, label)).toBeDisabled();
    await expect(dialog.locator("#officer-editor-form")).toHaveAttribute("aria-busy", "true");
    await expect(dialog.getByRole("button", { name: "Add officer", exact: true })).toBeDisabled();
    await page.evaluate(() =>
      document.querySelector<HTMLFormElement>("#officer-editor-form")?.requestSubmit(),
    );
    expect(posts).toBe(1);
    release?.();
    await expect(dialog.locator(".admin-kit-error-summary")).toBeVisible();
    await expect(field(dialog, "Full name")).toBeEnabled();
    await expect(field(dialog, "Full name")).toHaveValue("OFF pending fixture");
  } finally {
    release?.();
    await page.unroute("**/admin/officers*");
  }
});

test("row navigation preserves list URL state on Back and Forward", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/officers?offTest=history");
  const opener = rows(page).first().getByRole("link").first();
  await expect(opener).toBeVisible();
  const href = await opener.getAttribute("href");
  const selectedId = new URL(href!, baseURL).searchParams.get("id");
  expect(selectedId).toBeTruthy();
  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("id")).toBe(selectedId);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("offTest")).toBe("history");
  expect(new URL(page.url()).searchParams.get("id")).toBeNull();
  await page.goForward();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("id")).toBe(selectedId);
});
