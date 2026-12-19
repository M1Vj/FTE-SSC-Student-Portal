import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

for (const width of [1440, 390]) {
  test.describe(`admin form regressions at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });
    test.beforeEach(async ({ page }) => {
      test.setTimeout(120_000);
      await adminLogin(page);
    });

    test("new project keeps dirty drafts through Cancel, Escape and X", async ({ page }) => {
      await page.goto("/admin/projects");
      const launch = page.getByRole("button", { name: "New project", exact: true });
      await launch.click();
      const form = page.getByRole("dialog", { name: "New project", exact: true });
      await form.getByLabel("Project name", { exact: false }).fill("Keep this draft");
      for (const dismiss of ["Cancel", "Escape", "Close"]) {
        if (dismiss === "Escape") await page.keyboard.press("Escape");
        else await form.getByRole("button", { name: dismiss, exact: true }).click();
        const confirmation = page.getByRole("dialog", { name: "Discard unsaved changes?" });
        await expect(confirmation).toBeVisible();
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await confirmation.getByRole("button", { name: "Stay", exact: true }).click();
        await expect(form.getByLabel("Project name", { exact: false })).toHaveValue(
          "Keep this draft",
        );
      }
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      await expect(form).toBeHidden();
      await launch.click();
      await expect(form.getByLabel("Project name", { exact: false })).toHaveValue("");
      await page.keyboard.press("Escape");
      await expect(form).toBeHidden();
      await launch.click();
      await form.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(form).toBeHidden();
      await expect(page.getByRole("dialog", { name: "Discard unsaved changes?" })).toBeHidden();
    });

    test("new project revalidates only an erroneous field and resets after creation", async ({
      page,
    }) => {
      await page.goto("/admin/projects");
      await page.getByRole("button", { name: "New project", exact: true }).click();
      const form = page.getByRole("dialog", { name: "New project", exact: true });
      await form.getByRole("button", { name: "Create project", exact: true }).click();
      await expect(form.getByText("Enter a project name", { exact: true })).toHaveCount(2);
      await form.locator("#new-project-name").fill("A");
      await expect(form.locator("#new-project-name")).toBeFocused();
      await expect(form.getByText("Enter a project name", { exact: true })).toHaveCount(0);
      await expect(form.getByText("Use at least 3 characters.", { exact: true })).toHaveCount(2);
      const name = `Form regression ${width} ${Date.now()}`;
      await form.locator("#new-project-name").fill(name);
      await expect(form.locator("#new-project-name")).toBeFocused();
      await expect(form.getByText("Use at least 3 characters.", { exact: true })).toHaveCount(0);
      await expect(form.getByText("Choose a status", { exact: true })).toHaveCount(2);
      await form.getByRole("radio", { name: "Proposed", exact: true }).check();
      await expect(form.getByText("Choose a status", { exact: true })).toHaveCount(0);
      await form.getByRole("button", { name: "Create project", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/projects\/.+\/edit/, { timeout: 60_000 });
      await page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: width === 390 ? "Back to Projects" : "Projects", exact: true })
        .click();
      await page.getByRole("button", { name: "New project", exact: true }).click();
      await expect(form.locator("#new-project-name")).toHaveValue("");
      await expect(form.getByRole("radio", { name: "Proposed", exact: true })).not.toBeChecked();
    });

    test("locked event explains disabled fields under the toolbar and links to Publish", async ({
      page,
    }) => {
      await page.goto("/admin/events/EVT-2026-003/edit");
      const notice = page.locator(".project-editor-lock-notice");
      await expect(notice).toContainText("This event is published. Ordinary edits are locked.");
      const box = await notice.boundingBox();
      expect(box!.y).toBeGreaterThan(0);
      expect(box!.y + box!.height).toBeLessThan(width === 390 ? 844 : 900);
      await expect(page.locator("#evt-title")).toBeDisabled();
      await notice.getByRole("link", { name: "Go to Publish", exact: true }).click();
      await expect(page.locator("#evt-section-publish")).toBeInViewport();
      await expect(page.locator("#evt-section-publish")).toBeFocused();
      await page.goto("/admin/events/new");
      await expect(page.locator("#evt-title")).toBeEnabled();
      await expect(notice).toHaveCount(0);
    });
  });
}
