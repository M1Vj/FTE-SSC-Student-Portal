import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

async function openFirst(page: Page) {
  await page
    .locator("main [data-row-opener], main .adm-scroll-list__button")
    .filter({ visible: true })
    .first()
    .click();
}

function luminance(color: string) {
  const values = color
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number)
    .map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}

for (const width of [1440, 390])
  for (const theme of ["light", "dark"] as const) {
    test.describe(`${width} ${theme} admin consistency`, () => {
      test.use({
        viewport: { width, height: width === 390 ? 844 : 1000 },
        colorScheme: theme,
        isMobile: width === 390,
        hasTouch: width === 390,
      });
      test.beforeEach(async ({ page }) => {
        await adminLogin(page);
        const toggle = page.getByRole("button", { name: `Switch to ${theme} theme` });
        if (await toggle.count()) await toggle.click();
      });

      test("P1: list dates share one format and Updated never wraps", async ({ page }) => {
        const date = "(?:[1-9]|[12]\\d|3[01]) [A-Z][a-z]{2} \\d{4}";
        const dateOnly = new RegExp(`^${date}$`);
        for (const path of ["projects", "events", "finances", "records", "meetings"]) {
          await page.goto(path === "meetings" ? "/admin/meetings?when=all" : `/admin/${path}`);
          if (path === "meetings") {
            await page.getByRole("button", { name: "List", exact: true }).click();
          }
          if (path === "projects") {
            const time = page
              .getByRole("region", { name: "Projects", exact: true })
              .locator("time")
              .first();
            await expect(time).toHaveText(dateOnly);
            if (width === 1440) {
              await expect(time).toBeVisible();
              const cell = time.locator("..");
              await expect(cell).toHaveCSS("white-space", "nowrap");
              expect((await cell.boundingBox())!.width).toBeGreaterThanOrEqual(104);
            }
          } else if (path === "events") {
            const events = page.getByRole("region", { name: "Events", exact: true });
            if (width === 1440) {
              await expect(events.locator("time").first()).toHaveText(dateOnly);
            } else {
              await expect(events.locator(".adm-scroll-list__meta").first()).toHaveText(
                new RegExp(`^${date} · `),
              );
            }
          } else if (path === "finances") {
            const expenses = page.getByRole("region", { name: "Expenses", exact: true });
            await expect(
              expenses.locator(".fin-date").filter({ visible: true }).first(),
            ).toHaveText(dateOnly);
          } else if (path === "records") {
            const records = page.getByRole("region", { name: "Records", exact: true });
            const dates = records.locator(
              width === 1440 ? "tbody td:nth-child(3)" : ".rec-mobile-date",
            );
            await expect(dates.first()).toHaveText(
              width === 1440 ? dateOnly : new RegExp(`^${date}(?:PDF)?$`),
            );
          } else {
            const meetings = page.getByRole("region", { name: "Meetings", exact: true });
            const dates = meetings.locator(
              width === 1440 ? "tbody td:first-child" : ".adm-scroll-list__meta",
            );
            await expect(dates.first()).toHaveText(
              new RegExp(`^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ${date}(?: · .+)?$`),
            );
          }
        }
      });

      test("P2/P3/P5/P6: editors share chrome, contextual notices and compact phone save bars", async ({
        page,
      }) => {
        await page.goto("/admin/projects");
        const enabledColor = await page
          .getByRole("button", { name: "New project", exact: true })
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        await page.goto("/admin/projects/project-basa/edit");
        const notice = page.locator("#section-basics .project-editor-lock-notice");
        await expect(notice).toHaveCount(1);
        await expect(notice).toContainText("Public details are locked");
        await expect(notice).toHaveCSS("border-radius", "12px");
        await expect(notice).toHaveCSS("border-top-width", "1px");
        await expect(notice).toHaveCSS("font-size", "14px");
        await expect(notice.locator("svg")).toHaveCount(1);
        await expect(
          page.getByText(/An expense receipt is linked to this project/),
        ).not.toBeVisible();
        // The direct delete control opens the typed confirmation even for a
        // linked project; the consequence names the surviving expenses. The
        // toolbar scope avoids the phone tab bar's own More navigation.
        const topRow = page.locator(".project-editor-toprow");
        const deleteControl = topRow.getByRole("button", {
          name: "Delete",
          exact: true,
        });
        await expect(deleteControl).toBeVisible();
        await deleteControl.click();
        const dialog = page.getByRole("dialog", {
          name: /^Move “.+” to Trash\?$/,
          exact: true,
        });
        await expect(dialog).toContainText("Its linked expenses will stay in the ledger.");
        await expect(dialog.getByRole("textbox", { name: /^Type .* to confirm$/ })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).not.toBeVisible();
        await expect(deleteControl).toBeFocused();

        for (const kind of ["project", "event"]) {
          if (kind === "event") {
            await page.goto("/admin/events");
            await openFirst(page);
          }
          const toolbar = page.locator(".project-editor-toprow");
          await expect(toolbar.locator(".adm-status-chip")).toContainText("Published");
          await expect(toolbar.getByRole("button", { name: /History/ })).toBeVisible();
          await expect(toolbar.getByRole("link", { name: /View public page/ })).toBeVisible();
          await expect(toolbar.getByRole("button", { name: "Reload", exact: true })).toHaveCount(0);
          await expect(page.getByText(/Section \d+ of \d+/)).toHaveCount(0);
          const bar = page.locator(".project-editor-savebar");
          const status = bar.getByRole("status");
          const discard = bar.getByRole("button", { name: "Discard", exact: true });
          const save = bar.getByRole("button", { name: "Save changes", exact: true });
          if (width === 390) {
            await expect(
              page.getByRole("navigation", { name: "Admin mobile navigation" }),
            ).not.toBeVisible();
            const { height } = (await bar.boundingBox())!;
            expect(height).toBeGreaterThanOrEqual(64);
            expect(height).toBeLessThanOrEqual(66);
          }
          if (kind === "event") {
            await expect(discard).toHaveCount(0);
            await expect(save).toHaveCount(0);
            await expect(status).toHaveText("All saved");
            const title = page.getByRole("textbox", { name: "Title", exact: true });
            await expect(title).toBeDisabled();
            await expect(page.locator("#evt-date")).toHaveCount(0);
            await expect(page.locator("#evt-slug")).toHaveCount(0);
            const readOnly = page.locator("#evt-section-basics .project-editor-readonly");
            const date = readOnly.filter({ has: page.getByText("Date", { exact: true }) });
            await expect(date.locator("p")).toHaveText("3 Sep 2026");
            const address = readOnly.filter({
              has: page.getByText("Web address", { exact: true }),
            });
            await expect(address.locator("p")).toHaveText("/events/future-teachers-learning-day");
            if (width === 1440) {
              const titleField = page.locator(".admin-kit-field").filter({ has: title });
              expect(
                Math.abs((await titleField.boundingBox())!.y - (await address.boundingBox())!.y),
              ).toBeLessThan(1);
            }
            continue;
          }
          await expect(discard).toHaveClass(/admin-kit-button--secondary/);
          await expect(save).toBeDisabled();
          const style = await save.evaluate((el) => {
            const css = getComputedStyle(el);
            return { background: css.backgroundColor, color: css.color, opacity: css.opacity };
          });
          await save.hover();
          await expect(save).toHaveCSS("background-color", style.background);
          expect(style.background).toBe(
            theme === "dark" ? "rgb(20, 33, 56)" : "rgb(241, 241, 241)",
          );
          expect(style.opacity).toBe("1");
          const enabled = luminance(enabledColor),
            disabled = luminance(style.background),
            text = luminance(style.color);
          expect(
            (Math.max(enabled, disabled) + 0.05) / (Math.min(enabled, disabled) + 0.05),
          ).toBeGreaterThanOrEqual(3);
          expect(
            (Math.max(text, disabled) + 0.05) / (Math.min(text, disabled) + 0.05),
          ).toBeGreaterThanOrEqual(4.5);
          if (width === 390) {
            const buttons = (await bar.locator(".project-editor-savebar__buttons").boundingBox())!;
            const statusBox = (await status.boundingBox())!;
            expect(
              Math.abs(buttons.y + buttons.height / 2 - statusBox.y - statusBox.height / 2),
            ).toBeLessThan(2);
            expect(buttons.x).toBeGreaterThan(statusBox.x);
          }
        }
        await page.goto("/admin/projects");
        if (width === 390)
          await expect(
            page.getByRole("navigation", { name: "Admin mobile navigation" }),
          ).toBeVisible();
      });

      test("P4: expense, record and officer details share aligned semantic rows", async ({
        page,
      }) => {
        for (const path of ["finances", "records", "officers"]) {
          await page.goto(`/admin/${path}`);
          await openFirst(page);
          const dialog = page.getByRole("dialog").filter({ visible: true });
          await expect(dialog).toHaveCSS("transform", "none");
          const list = dialog.locator("dl.admin-detail-list").first();
          await expect(list).toBeVisible();
          await expect(list.locator(":scope > div").last()).toHaveCSS("border-bottom-width", "0px");
          const row = list.locator(":scope > div").first();
          const label = row.locator("dt"),
            value = row.locator("dd");
          await expect(label).toHaveCSS("font-size", "14px");
          await expect(value).toHaveCSS("font-size", "15px");
          await expect(value).toHaveCSS("font-weight", "400");
          expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(40);
          const l = (await label.boundingBox())!,
            v = (await value.boundingBox())!;
          if (width === 1440) {
            expect(l.width).toBe(160);
            expect(v.y).toBe(l.y);
            expect(v.x - l.x).toBe(176);
          } else {
            expect(v.x).toBe(l.x);
            expect(v.y).toBeGreaterThanOrEqual(l.y + l.height);
          }
          await page.keyboard.press("Escape");
        }
      });
    });
  }
