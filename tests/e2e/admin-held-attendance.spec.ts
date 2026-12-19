import { expect, test, type Locator, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { withCorrections } from "./helpers/corrections.mjs";

async function open(page: Page, title: string) {
  await page.goto(`/admin/meetings?when=past&q=${encodeURIComponent(title)}`);
  await page
    .getByRole("link", { name: `Open details for ${title}`, exact: true })
    .filter({ visible: true })
    .click();
  const detail = page.getByRole("dialog", { name: title, exact: true });
  await detail.getByRole("tab", { name: "Attendance", exact: true }).click();
  return detail;
}

async function close(detail: Locator) {
  await detail
    .locator(".adm-dialog__head")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(detail).toBeHidden();
}

async function seedHeld(page: Page, title: string) {
  await page.goto("/admin/meetings");
  await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  const schedule = page.getByRole("dialog", { name: "Schedule meeting", exact: true });
  await schedule.locator("#meeting-title").fill(title);
  await schedule.locator("#meeting-date").fill("2099-01-02");
  // The schedule UI accepts future dates only. Seed a past fixture through
  // the existing authenticated action; production hosts are never targeted.
  const seed = async (route: import("@playwright/test").Route) => {
    const request = route.request();
    if (request.method() === "POST")
      await route.continue({
        postData: request.postDataBuffer()!.toString().replaceAll("2099-01-02", "2020-01-02"),
      });
    else await route.continue();
  };
  await page.route("**/admin/meetings", seed);
  await schedule.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  await expect(schedule).toBeHidden();
  await page.unroute("**/admin/meetings", seed);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fte-admin-meetings-view", "list"));
  expect(await adminLogin(page)).toBe(true);
});

test("Held first entries persist, recorded rows stay locked, and corrections still save", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const title = `ADMATT entry ${Date.now()}`;
  await seedHeld(page, title);
  let detail = await open(page, title);
  await expect(detail.getByRole("radio")).toHaveCount(16);
  await expect(detail.locator(".meetings-attendance-lock")).toHaveCount(0);
  await expect(detail.getByRole("textbox")).toHaveCount(0);
  const group = detail.getByRole("radiogroup").first();
  const name = (await group.getAttribute("aria-label"))!;
  await group.getByRole("radio", { name: "Late", exact: true }).click();
  await expect(detail.locator(".meetings-attendance-summary")).toContainText("1 of 4 recorded");
  await expect(detail.getByRole("radiogroup", { name, exact: true })).toHaveCount(0);
  await expect(detail.locator(".meetings-attendance-lock")).toHaveText(
    "Recorded attendance is locked. Turn on corrections in Settings to change it.",
  );
  await expect(detail.getByRole("radio")).toHaveCount(12);
  await expect(detail.locator(".meetings-attendance-row").first()).toContainText("Late");
  await expect
    .poll(() =>
      detail
        .locator(".meetings-attendance-row")
        .first()
        .locator(".meetings-attendance-feedback")
        .evaluate((node) => document.activeElement === node),
    )
    .toBe(true);
  await close(detail);
  detail = await open(page, title);
  await expect(detail.locator(".meetings-attendance-row").first()).toContainText("Late");
  await close(detail);

  await withCorrections(page, async () => {
    detail = await open(page, title);
    await detail.getByRole("button", { name: "Correct attendance" }).click();
    await detail
      .getByRole("radiogroup", { name, exact: true })
      .getByRole("radio", { name: "Present", exact: true })
      .click();
    await detail.getByRole("button", { name: "Review correction", exact: true }).click();
    await detail
      .getByLabel("Reason for this correction")
      .fill("Checked the original sign-in sheet for this officer");
    await detail.getByRole("button", { name: "Save correction", exact: true }).click();
    await expect(detail.getByRole("button", { name: "Correct attendance" })).toBeVisible();
    await expect(detail.locator(".meetings-attendance-row").first()).toContainText("Present");
    await close(detail);
  });
  detail = await open(page, title);
  await detail.getByRole("button", { name: "Mark everyone present", exact: true }).click();
  await expect(detail.locator(".meetings-attendance-summary")).toContainText("4 of 4 recorded");
  await expect(detail.getByRole("radio")).toHaveCount(0);
});

test("concurrent Held first entry shows conflict and reloads the winning status", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const title = `ADMATT race ${Date.now()}`;
  await seedHeld(page, title);
  const first = await open(page, title);
  const other = await context.newPage();
  try {
    const stale = await open(other, title);
    const name = (await first.getByRole("radiogroup").first().getAttribute("aria-label"))!;
    await first
      .getByRole("radiogroup", { name, exact: true })
      .getByRole("radio", { name: "Present", exact: true })
      .click();
    await expect(first.locator(".meetings-attendance-summary")).toContainText("1 of 4 recorded");
    await stale
      .getByRole("radiogroup", { name, exact: true })
      .getByRole("radio", { name: "Excused", exact: true })
      .click();
    await expect(stale.getByRole("alert", { name: "There is a problem" })).toContainText(
      "Someone changed this item. Reload and review.",
    );
    await expect(stale.getByRole("radiogroup", { name, exact: true })).toHaveCount(0);
    await expect(stale.locator(".meetings-attendance-row").first()).toContainText("Present");
    await close(first);
    const reloaded = await open(page, title);
    await expect(reloaded.locator(".meetings-attendance-row").first()).toContainText("Present");
  } finally {
    await other.close();
  }
});
