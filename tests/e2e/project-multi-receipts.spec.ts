import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { withCorrections } from "./helpers/corrections.mjs";

const editor = "/admin/projects/project-basa/edit";
const story = "/projects/project-basa";
const original = "OR-2026-040";
const extra = ["OR-2026-038", "OR-2026-037"];
const receipts = [original, ...extra];

async function correct(page: Page) {
  await page.locator(".project-editor-toprow").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Correct…" }).click();
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Review correction" }).click();
  const review = page.getByRole("dialog", { name: "Review project correction" });
  await review
    .getByRole("textbox", { name: /^Reason/ })
    .fill("Update the linked expense receipts.");
  await review.getByRole("button", { name: "Save correction" }).click();
  await expect(review).toBeHidden({ timeout: 20_000 });
  await expect(page.getByRole("status").filter({ hasText: "Saved in test mode" })).toBeVisible();
}

test("an officer can search, link three expense receipts, and remove every link", async ({
  page,
}) => {
  test.setTimeout(100_000);
  expect(await adminLogin(page)).toBe(true);
  await page.goto(editor);
  await withCorrections(page, async () => {
    const selected = page.getByRole("list", { name: "Selected receipts" });
    await expect(selected.getByRole("listitem")).toHaveCount(1);
    await expect(selected).toContainText(original);
    const storedVersion = page.locator('input[name="version"]');
    const originalVersion = await storedVersion.inputValue();
    try {
      await correct(page);
      const search = page.getByRole("searchbox", { name: "Search receipts" });
      const picker = page.getByRole("list", { name: "Expense receipts" });
      await search.fill("OR-2026-041");
      const claimed = picker.getByRole("checkbox", { name: /OR-2026-041/ });
      await claimed.check();
      await page.getByRole("button", { name: "Review correction" }).click();
      const review = page.getByRole("dialog", { name: "Review project correction" });
      await review.getByRole("textbox", { name: /^Reason/ }).fill("Review the claimed receipt.");
      await review.getByRole("button", { name: "Save correction" }).click();
      await expect(review.getByRole("alert")).toContainText("Teaching Laboratory Revitalization");
      await expect(storedVersion).toHaveValue(originalVersion);
      await review.getByRole("button", { name: "Cancel" }).click();
      await claimed.uncheck();

      await search.fill("Campus clean-up");
      await expect(picker.getByRole("checkbox")).toHaveCount(1);
      await picker.getByRole("checkbox", { name: /OR-2026-038/ }).press("Space");
      await search.fill(extra[1]!);
      await picker.getByRole("checkbox", { name: /OR-2026-037/ }).check();
      await expect(selected.getByRole("listitem")).toHaveCount(3);
      await expect(page.getByRole("status").filter({ hasText: "Receipt total" })).toHaveText(
        /3 selected.*₱32,236\.25/,
      );
      const noOverflow = await page
        .locator("#section-budget")
        .evaluate((node) => node.scrollWidth <= node.clientWidth + 1);
      expect(noOverflow).toBe(true);
      await save(page);

      await page.goto(story);
      const publicReceipts = page.getByText("Linked receipts", { exact: true }).locator("..");
      for (const receipt of receipts) await expect(publicReceipts).toContainText(receipt);
      await expect(page.locator(".public-project-story-hero-facts")).toContainText(
        "Amount hidden, five-figure amount starting with 3",
      );

      await page.goto(editor);
      await expect(selected.getByRole("listitem")).toHaveCount(3);
      await correct(page);
      for (const receipt of receipts) {
        await page.getByRole("button", { name: `Remove receipt ${receipt}` }).click();
      }
      await expect(page.getByText("No receipts selected.")).toBeVisible();
      await save(page);
      await page.reload();
      await expect(page.getByText("No receipts selected.")).toBeVisible();
      await page.goto(story);
      await expect(publicReceipts).toContainText("Not published");
    } finally {
      await page.goto(editor);
      if ((await storedVersion.inputValue()) !== originalVersion) {
        await correct(page);
        for (const receipt of extra) {
          const remove = page.getByRole("button", { name: `Remove receipt ${receipt}` });
          if (await remove.count()) await remove.click();
        }
        const checkbox = page.getByRole("checkbox", { name: new RegExp(original) });
        if (!(await checkbox.isChecked())) await checkbox.check();
        const review = page.getByRole("button", { name: "Review correction" });
        if (await review.isEnabled()) await save(page);
      }
    }
  });
});
