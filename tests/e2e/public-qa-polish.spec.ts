import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function landOnOfficers(page: Page) {
  await page.goto("/#officers");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.waitForFunction(() => !document.documentElement.dataset.initialSectionHash);
  await page
    .locator("#officersRail")
    .evaluate((rail) => rail.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(page.locator("#officersRail .officer-name-link").nth(1)).toBeEnabled();
}

for (const width of [1440, 390]) {
  test(`Student services label has enough contrast at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto("/#services");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const label = "#services .public-section-eyebrow";
    await expect(page.locator(label)).toBeVisible();
    const result = await new AxeBuilder({ page })
      .include(label)
      .withRules(["color-contrast"])
      .analyze();
    expect(result.violations).toEqual([]);
    expect(result.incomplete).toEqual([]);
  });

  test(`Given a dark 404 at ${width}px, its text passes axe contrast`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem("fte-ssc-theme", "dark"));
    await page.goto("/polish-missing-page");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const result = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
    expect(result.violations).toEqual([]);
  });

  for (const activation of ["pointer", "Enter", "Space"] as const) {
    test(`Given a non-active officer at ${width}px, ${activation} activates and opens its profile`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await landOnOfficers(page);
      const card = page.locator("#officersRail [data-officer-card]").nth(1);
      const trigger = card.locator(".officer-name-link");
      await expect(card).not.toHaveClass(/is-active/);
      await expect(trigger).toBeEnabled();
      const name = ((await trigger.textContent()) ?? "").trim();
      expect(name).toBeTruthy();
      if (activation === "pointer") {
        const position = await trigger.evaluate((button) => {
          const rect = button.getBoundingClientRect();
          for (let y = 2; y < rect.height - 2; y += 2) {
            for (let x = 2; x < rect.width - 2; x += 2) {
              if (button.contains(document.elementFromPoint(rect.left + x, rect.top + y))) {
                return { x: rect.left + x, y: rect.top + y };
              }
            }
          }
          return null;
        });
        if (width === 1440) {
          expect(position).not.toBeNull();
          await page.mouse.click(position!.x, position!.y);
        } else {
          // The phone deck covers adjacent names; exercise their native click activation.
          await trigger.evaluate((button: HTMLButtonElement) => button.click());
        }
      } else {
        await page.locator("#officersRail .officer-name-link").first().focus();
        await page.keyboard.press("Tab");
        await expect(trigger).toBeFocused();
        await page.keyboard.press(activation);
      }
      const dialog = page.locator("#profileDialog");
      await expect(dialog).toHaveAttribute("data-morph-phase", "open");
      await expect(card).toHaveClass(/is-active/);
      await expect(dialog.locator("#dialogName")).toHaveText(name);
      await expect(dialog.locator("#dialogClose")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).not.toHaveAttribute("open", "");
      await expect(trigger).toBeFocused();
      if (activation === "pointer" && width === 390) {
        await trigger.click();
        await expect(dialog).toHaveAttribute("data-morph-phase", "open");
        await expect(dialog.locator("#dialogName")).toHaveText(name);
        await page.keyboard.press("Escape");
        await expect(dialog).not.toHaveAttribute("open", "");
        await expect(trigger).toBeFocused();
      }
    });
  }

  test(`Given reconciliation at ${width}px, a real help click explains Semestral Budget`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#funds");
    await page.locator("#reconcileToggle").click();
    const trigger = page.getByRole("button", { name: "Explain Semestral Budget", exact: true });
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#commitPopover")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#commitPopover")).toBeHidden();
  });
}

test("Given reduced motion, a non-active officer opens without morph layers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await landOnOfficers(page);
  const card = page.locator("#officersRail [data-officer-card]").nth(1);
  const trigger = card.locator(".officer-name-link");
  await trigger.focus();
  await trigger.press("Enter");
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  await expect(card).toHaveClass(/is-active/);
  await expect(dialog.locator(".officer-morph-surface, .officer-morph-photo")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toHaveAttribute("open", "");
  await expect(trigger).toBeFocused();
});

test("Given an officer slide, Escape cancels the queued profile opening", async ({ page }) => {
  await landOnOfficers(page);
  const trigger = page.locator("#officersRail .officer-name-link").nth(1);
  await expect(trigger).toBeEnabled();
  await trigger.focus();
  await trigger.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator("#officersRail [data-officer-card]").nth(1)).toHaveClass(/is-active/);
  await page.waitForTimeout(1000);
  await expect(page.locator("#profileDialog")).not.toHaveAttribute("open", "");
});

test("Given a phone deck, Tab brings the focused officer forward without opening a profile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await landOnOfficers(page);
  const card = page.locator("#officersRail [data-officer-card]").nth(1);
  const trigger = card.locator(".officer-name-link");
  await page.locator("#officersRail .officer-name-link").first().focus();
  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  await expect(card).toHaveClass(/is-active/);
  await expect
    .poll(() =>
      trigger.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
        );
      }),
    )
    .toBe(true);
  await expect(page.locator("#profileDialog")).not.toHaveAttribute("open", "");
});
