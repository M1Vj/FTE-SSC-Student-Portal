import { randomInt, randomUUID } from "node:crypto";
import { expect, test as base, type Page } from "@playwright/test";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";
import { academicYearLabel } from "../../src/domain/project-story-label";

const emptyCopy = "No projects are listed for this semester yet.";

async function saveTerm(page: Page, action: string) {
  const dialog = page.getByRole("dialog");
  const [response] = await Promise.all([
    page.waitForResponse((res) => {
      const url = new URL(res.url());
      return (
        url.origin === sandboxOrigin &&
        url.pathname === "/admin/settings" &&
        res.request().method() === "POST"
      );
    }),
    dialog.getByRole("button", { name: action, exact: true }).click(),
  ]);
  expect(response.ok()).toBe(true);
  await expect(dialog).toHaveCount(0);
}

async function openTermsPicker(page: Page) {
  const picker = page.locator("#terms .admin-term-picker");
  const trigger = picker.locator('button[aria-haspopup="listbox"]');
  await trigger.click();
  const menu = picker.getByRole("listbox");
  await expect(menu).toBeVisible();
  return { trigger, menu };
}

const test = base.extend<{ emptySemester: { slug: string; yearLabel: string } }>({
  emptySemester: [
    async ({ browser, page }, runWithTerm) => {
      // Admin login verifies the isolated, Supabase-free sandbox. The page fixture stays anonymous.
      const adminContext = await browser.newContext({
        baseURL: sandboxOrigin,
        viewport: { width: 1440, height: 900 },
      });
      const admin = await adminContext.newPage();
      let owned: { id: string; yearLabel: string; label: string } | undefined;

      try {
        expect(await adminLogin(admin, sandboxOrigin)).toBe(true);
        await admin.goto("/admin/settings?tab=terms");
        const terms = admin.locator("#terms");
        const picker = await openTermsPicker(admin);

        let year = randomInt(3500, 5900);
        const idFor = (startYear: number) => `TERM-${startYear}-${startYear + 1}-FIRST`;
        while (await picker.menu.locator(`[data-term-option="${idFor(year)}"]`).count()) year++;
        await picker.trigger.click();
        await expect(picker.menu).toHaveCount(0);

        const academicYear = `${year}-${year + 1}`;
        const id = idFor(year);
        const slug = `ay-${academicYear}-first-semester`;
        const yearLabel = academicYearLabel(academicYear);
        const label = `Sandbox Projects ${randomUUID()}`;
        const row = terms.locator(`[data-term-id="${id}"]`);

        await terms.getByRole("button", { name: "Add term", exact: true }).click();
        await admin.getByLabel("Term name / label").fill(label);
        await admin.getByLabel("School year").fill(academicYear);
        await admin.getByLabel("Start date").fill(`${year}-08-01`);
        await admin.getByLabel("End date").fill(`${year}-12-01`);
        // Register cleanup before submitting: the save can commit even if the response is lost.
        owned = { id, yearLabel, label };
        await saveTerm(admin, "Add term");

        await expect(row).toContainText(label);
        await expect(row).toContainText("Draft");
        await row.getByRole("button", { name: "Publish", exact: true }).click();
        await saveTerm(admin, "Publish");
        await expect(row).toContainText("Published");
        await expect(
          row.getByRole("button", { name: "Set as current", exact: true }),
        ).toBeVisible();

        await runWithTerm({ slug, yearLabel });
      } finally {
        try {
          if (owned) {
            const cleanup = await adminContext.newPage();
            await cleanup.goto("/admin/settings?tab=terms");
            const { menu } = await openTermsPicker(cleanup);
            const option = menu.locator(`[data-term-option="${owned.id}"]`);
            if (await option.count()) {
              await option.click();
              const row = cleanup.locator(`#terms [data-term-id="${owned.id}"]`);
              await expect(row).toContainText(owned.label);
              await expect(row.getByText("Current", { exact: true })).toHaveCount(0);
              await row.getByRole("button", { name: "Archive", exact: true }).press("Enter");
              await cleanup
                .getByLabel("Archive reason")
                .fill("Finished isolated Projects fixture.");
              await saveTerm(cleanup, "Archive");
              await expect(row).toContainText("Archived");

              await page.goto("/");
              await page.locator(".term-selector-trigger").click();
              await expect(page.getByRole("listbox")).toBeVisible();
              const archivedSemester = page
                .getByRole("group", { name: `AY ${owned.yearLabel}`, exact: true })
                .getByRole("option")
                .filter({ hasText: "First Semester" });
              await expect(archivedSemester).toHaveCount(0);
            }
          }
        } finally {
          await adminContext.close();
        }
      }
    },
    { timeout: 90_000 },
  ],
});

test("a published semester with no projects explains what students can do next", async ({
  emptySemester,
  page,
}) => {
  const { slug, yearLabel } = emptySemester;
  const indexPath = `/projects?term=${slug}`;
  const overviewPath = `/?term=${slug}`;

  await page.addInitScript(() => localStorage.setItem("fte-ssc-theme", "system"));
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto(indexPath);
    const index = page.locator(".all-projects-page");
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect(index.locator(".all-projects-heading > span")).toHaveText(
      `First Semester · AY ${yearLabel}`,
    );
    await expect(index.locator(".public-term-status")).toHaveCount(0);
    await expect(index.getByText(emptyCopy, { exact: true })).toBeVisible();
    await expect(index.getByRole("searchbox")).toHaveCount(0);
    await expect(index.getByRole("group", { name: "Filter projects by status" })).toHaveCount(0);
    await expect(index.getByRole("button", { name: "Reset filters" })).toHaveCount(0);
    const overview = index.getByRole("link", { name: "Back to the semester overview" });
    await expect(overview).toHaveAttribute("href", overviewPath);
    await overview.press("Enter");
    await expect(page).toHaveURL(overviewPath);
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect(page.locator("#hero")).toHaveAttribute("data-term", slug);
    const home = page.locator("#projects");
    await expect(home).toHaveAttribute("data-term", slug);
    await expect(home.getByText(emptyCopy, { exact: true })).toBeVisible();
    await expect(home.getByRole("searchbox")).toHaveCount(0);
    await expect(home.getByRole("group", { name: "Filter projects by status" })).toHaveCount(0);
    await expect(home.getByRole("button", { name: "Reset filters" })).toHaveCount(0);
    await expect(home.locator("[data-project-status]")).toHaveCount(0);
    await expect(home.getByRole("group", { name: "Project carousel controls" })).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#hero")).toHaveAttribute("data-term", slug);
    await expect(home.getByText(emptyCopy, { exact: true })).toBeVisible();
  }
});
