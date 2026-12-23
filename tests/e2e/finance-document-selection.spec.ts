import { expect, test } from "@playwright/test";
import { CURRENT_PUBLICATION } from "../../src/domain/public-board-fixture";

const expenseCount = CURRENT_PUBLICATION.expenses.length;
const trainingIds = ["receipts-OR-2026-029", "receipts-OR-2026-037"];
const studentSupportIds = [
  "finance-LIQ-2026-033",
  "receipts-OR-2026-033",
  "receipts-OR-2026-034",
  "records-PR-CUR-001",
  "records-RS-CUR-001",
  "receipts-OR-2026-040",
];

for (const width of [1440, 390]) {
  test.describe(`finance document selection at ${width}`, () => {
    test.use({
      viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390,
      hasTouch: width === 390,
      contextOptions: { reducedMotion: "reduce" },
    });

    test("a Documents search miss explains how to recover in a populated semester", async ({
      page,
    }) => {
      await page.goto("/#documents");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      const documents = page.getByRole("region", { name: "Documents", exact: true });
      const rows = documents.locator("[data-public-document]");
      await expect(rows.first()).toBeVisible();
      const rowIds = () => rows.evaluateAll((elements) => elements.map((element) => element.id));
      const originalIds = await rowIds();
      expect(originalIds.every(Boolean)).toBe(true);
      expect(new Set(originalIds).size).toBe(originalIds.length);

      const search = documents.getByRole("searchbox", { name: "Search documents" });
      const status = documents.locator(".public-documents-results-count");
      const miss = documents.locator(".public-documents-empty");
      const missText = "No matching documents. Try another search or filter.";
      await expect(documents.getByRole("status")).toHaveCount(1);
      const originalStatus = await status.textContent();
      const originalStatusNode = await status.elementHandle();
      const expectSameAnnouncement = async () => {
        await expect(documents.getByRole("status")).toHaveCount(1);
        await expect(status).toHaveAttribute("role", "status");
        await expect(status).toHaveAttribute("aria-live", "polite");
        await expect(status).toHaveAttribute("aria-atomic", "true");
        expect(
          await status.evaluate((node, original) => node === original, originalStatusNode),
        ).toBe(true);
      };

      await search.fill("synthetic-no-document-match-20261207");
      await expect(rows).toHaveCount(0);
      await expect(miss).toBeVisible();
      await expect(miss).toHaveText(missText);
      await expect(miss).toHaveAttribute("aria-hidden", "true");
      await expect(status).toHaveText(`0 of ${originalIds.length} documents. ${missText}`);
      await expectSameAnnouncement();
      await expect(search).toBeFocused();

      // Use the current keyboard focus instead of refocusing via the locator.
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Backspace");
      await expect(search).toHaveValue("");
      await expect.poll(rowIds).toEqual(originalIds);
      await expect(miss).toHaveCount(0);
      await expect(status).toHaveText(originalStatus!);
      await expectSameAnnouncement();
      await expect(search).toBeFocused();
    });

    test("category partitions linked rows and clearing restores the normal order", async ({
      page,
    }) => {
      await page.goto("/#funds");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      const rows = page.locator("#documents [data-public-document]");
      const order = () => rows.evaluateAll((elements) => elements.map((element) => element.id));
      const normal = await order();
      await page.locator('[data-funds-category="Student support"]').click();
      const linked = rows.filter({ has: page.locator(".linked-mark") });
      await expect(linked).toHaveCount(studentSupportIds.length);
      const linkedIds = await linked.evaluateAll((elements) =>
        elements.map((element) => element.id),
      );
      expect([...linkedIds].sort()).toEqual([...studentSupportIds].sort());
      const expected = [
        ...normal.filter((id) => linkedIds.includes(id)),
        ...normal.filter((id) => !linkedIds.includes(id)),
      ];
      expect.soft(await order()).toEqual(expected);
      await page.locator("#documents [data-documents-scroll]").evaluate((el) => {
        el.scrollTop = 200;
      });
      await page
        .getByRole("button", {
          name: `Clear selection (${studentSupportIds.length} documents)`,
          exact: true,
        })
        .click();
      await expect(linked).toHaveCount(0);
      expect(await order()).toEqual(normal);
      await expect(page.locator("#documents [data-documents-scroll]")).toBeFocused();
      await expect
        .poll(() =>
          page.locator("#documents [data-documents-scroll]").evaluate((el) => el.scrollTop),
        )
        .toBe(0);
    });

    test("All spending shows every record and a receipt replaces the category persistently", async ({
      page,
    }) => {
      test.setTimeout(45_000);
      await page.goto("/#funds");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      const rows = page.locator("#documents [data-public-document]");
      const normal = await rows.evaluateAll((elements) => elements.map((element) => element.id));
      const training = page.locator('[data-funds-category="Training"]');
      await training.click();
      const linked = rows.filter({ has: page.locator(".linked-mark") });
      await expect
        .poll(() => linked.evaluateAll((elements) => elements.map((el) => el.id).sort()))
        .toEqual(trainingIds);
      const liquidation = rows.and(page.locator("#finance-LIQ-2026-029"));
      await expect(liquidation).toHaveCount(1);
      await expect(liquidation.locator(".linked-mark")).toHaveCount(0);
      await page.getByRole("button", { name: /^All spending/ }).click();
      const dialog = page.getByRole("dialog", { name: "Spending explorer" });
      await expect(dialog).toBeVisible();
      await expect.soft(dialog.locator("[data-funds-transaction]")).toHaveCount(expenseCount);
      await expect
        .soft(dialog.locator("[data-funds-transactions-count]"))
        .toHaveText(`${expenseCount} of ${expenseCount} records · All categories`);
      await expect(training).toHaveAttribute("aria-pressed", "true");
      await dialog
        .getByLabel("Filter spending by category", { exact: true })
        .selectOption("Training");
      await expect(dialog.locator("[data-funds-transaction]")).toHaveCount(2);
      await dialog.getByLabel("Filter spending by category", { exact: true }).selectOption("all");
      await dialog.locator('[data-funds-transaction="OR-2026-029"] a').click();
      const chosen = page.locator("#receipts-OR-2026-029");
      await expect(dialog).not.toBeVisible();
      await expect.soft(chosen).toHaveAttribute("data-selected", "true");
      expect.soft(await rows.first().getAttribute("id")).toBe("receipts-OR-2026-029");
      await expect(training).toHaveAttribute("aria-pressed", "false");
      await expect(rows.locator(".linked-mark")).toHaveCount(0);
      await expect(page).toHaveURL(/\/#records$/);
      await page.waitForTimeout(5_000);
      await page.locator("#documents [data-documents-scroll]").evaluate((el) => {
        el.scrollTop = 200;
      });
      await expect
        .soft(page.locator("#documents [data-public-document][data-selected=true]"))
        .toHaveCount(1);
      await expect.soft(chosen).toBeFocused();
      const clear = page.getByRole("button", { name: "Clear selection (1 document)", exact: true });
      await expect(clear).toBeVisible();
      await clear.click();
      await expect(page.locator("#documents [data-selected=true]")).toHaveCount(0);
      expect(await rows.evaluateAll((elements) => elements.map((element) => element.id))).toEqual(
        normal,
      );
      await expect
        .poll(() =>
          page.locator("#documents [data-documents-scroll]").evaluate((el) => el.scrollTop),
        )
        .toBe(0);

      await page.getByRole("button", { name: /^All spending/ }).click();
      await dialog.locator('[data-funds-transaction="OR-2026-029"] a').click();
      await expect(chosen).toHaveAttribute("data-selected", "true");
      await page.goBack();
      await expect(page).toHaveURL(/\/#records$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/#funds$/);
      await page.goForward();
      await expect(page).toHaveURL(/\/#records$/);
      await expect(page.locator("#documents [data-selected=true]")).toHaveCount(0);
    });

    test("changing category preserves the chosen sort and keyboard focus through reordering", async ({
      page,
    }) => {
      await page.goto("/#documents");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      await page.getByRole("button", { name: /^Arrange documents:/ }).click();
      await page.getByRole("menuitemradio", { name: /Title A/ }).click();
      const rows = page.locator("#documents [data-public-document]");
      const normal = await rows.evaluateAll((elements) => elements.map((el) => el.id));
      const focusedAction = page.locator("#receipts-OR-2026-040 button");
      if (width === 390)
        await page.getByRole("button", { name: /^Show all \d+ documents$/ }).click();
      await focusedAction.focus();
      await expect(focusedAction).toBeFocused();
      for (const category of ["Student support", "Training"]) {
        await page.evaluate((category) => {
          window.dispatchEvent(
            new CustomEvent("fte-ssc:category-select", {
              detail: { category, previewDocuments: true },
            }),
          );
        }, category);
        const linkedIds = await rows
          .filter({ has: page.locator(".linked-mark") })
          .evaluateAll((elements) => elements.map((el) => el.id));
        if (category === "Training") {
          expect([...linkedIds].sort()).toEqual(trainingIds);
        } else {
          expect(linkedIds.length).toBe(studentSupportIds.length);
        }
        expect(await rows.evaluateAll((elements) => elements.map((el) => el.id))).toEqual([
          ...normal.filter((id) => linkedIds.includes(id)),
          ...normal.filter((id) => !linkedIds.includes(id)),
        ]);
        await expect(focusedAction).toBeFocused();
      }
      await focusedAction.press("Escape");
      await expect(page.locator("#documents .linked-mark")).toHaveCount(0);
      expect(await rows.evaluateAll((elements) => elements.map((el) => el.id))).toEqual(normal);
      await expect(focusedAction).toBeFocused();
    });

    test("clearing a selection keeps focus on a row that returns below the phone preview", async ({
      page,
    }) => {
      test.skip(width !== 390, "Only the phone list starts shortened");
      await page.goto("/#documents");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      await page.getByRole("button", { name: /^Arrange documents:/ }).click();
      await page.getByRole("menuitemradio", { name: /Title A/ }).click();
      const row = page.locator("#receipts-OR-2026-040");
      const showAll = page.getByRole("button", { name: /^Show all \d+ documents$/ });
      await expect(row).toBeHidden();
      await page.evaluate(() =>
        window.dispatchEvent(
          new CustomEvent("fte-ssc:category-select", {
            detail: { category: "Student support", previewDocuments: true },
          }),
        ),
      );
      await expect(showAll).toBeVisible();
      await row.getByRole("button").focus();
      await expect(row.getByRole("button")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator("#documents .linked-mark")).toHaveCount(0);
      await expect(row.getByRole("button")).toBeFocused();
      await expect(showAll).toHaveCount(0);
    });
  });
}
