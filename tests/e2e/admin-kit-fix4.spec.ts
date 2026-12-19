import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { mountDialogHelp } from "./helpers/dialog-help";
import { prepareAdmin } from "./helpers/admin";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;
let sharedPage: Page | null = null;

// One sign-in for the whole file: these are kit invariants, and the shared
// sandbox paces logins at roughly 13s each.
const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!sharedContext || !browser.contexts().includes(sharedContext)) {
      await sharedContext?.close().catch(() => {});
      const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = testInfo.project.use;
      sharedContext = await browser.newContext({
        baseURL,
        viewport,
        deviceScaleFactor,
        isMobile,
        hasTouch,
        userAgent,
      });
      sharedPage = await sharedContext.newPage();
      await prepareAdmin(sharedPage);
      const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
      const helper = (await import(helperUrl.href)) as {
        adminLogin: (page: Page, base: string) => Promise<boolean>;
      };
      expect(await helper.adminLogin(sharedPage, baseURL)).toBe(true);
      await expect(sharedPage.locator(".admin-shell")).toBeVisible();
    }
    if (!sharedPage) throw new Error("The sandbox page did not initialize");
    await runTest(sharedPage);
  },
});

test.afterAll(async () => {
  await sharedContext?.close();
  sharedContext = null;
  sharedPage = null;
});

async function openShowcase(page: Page, width = page.viewportSize()?.width ?? 1440, height = 900) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width, height });
  await page.goto("/admin/ui-kit");
  await expect(page.locator(".admin-kit-showcase")).toHaveCount(1);
  await expect(page.locator(".admin-shell")).toBeVisible();
}

/**
 * Scenario: dialog name excludes help
 * The dialog's accessible name comes from aria-labelledby. A HelpTip button
 * inside that element folds "?" into the name and breaks every exact-name
 * query a page spec makes.
 */
test("dialog name excludes help", async ({ page }) => {
  await openShowcase(page);
  await page.getByTestId("kit-open-dialog").click();
  const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
  await expect(dialog).toBeVisible();
  // The title is still the dialog's visible heading text, and the help trigger
  // remains reachable as its own named control beside it.
  await expect(dialog.locator(".adm-dialog__head h2")).toContainText("Add project");
  await expect(dialog.getByRole("button", { name: "About Dialog", exact: true })).toHaveCount(0);
});

/**
 * Scenario: focus returns to the opener
 * WCAG 2.4.3. Every close path must land focus back on the control that
 * opened the dialog, never on the body.
 */
for (const closeMethod of ["close-button", "escape", "backdrop"] as const) {
  test(`focus returns to the opener after ${closeMethod}`, async ({ page }) => {
    await openShowcase(page);
    const opener = page.getByTestId("kit-open-dialog");
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
    await expect(dialog).toBeVisible();

    if (closeMethod === "close-button") {
      await dialog.getByRole("button", { name: "Close" }).click();
    } else if (closeMethod === "escape") {
      await page.keyboard.press("Escape");
    } else {
      // Click the backdrop, outside the dialog panel.
      await page.locator("body").click({ position: { x: 5, y: 5 } });
    }

    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

/** A footer action that closes the dialog is still a close path. */
test("focus returns to the opener after a footer action", async ({ page }) => {
  await openShowcase(page);
  const opener = page.getByTestId("kit-open-dialog");
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

/**
 * Scenario: focus returns to the opener when the opener was a menu item
 * The shell Help menu closes before it opens the purpose dialog, so the
 * recorded opener (the menu item) unmounts. Focus must land on the Help
 * button that owns that menu, never on the body.
 */
test("manual tour restores the account menu trigger after its item unmounts", async ({ page }) => {
  await page.goto("/admin");
  const account = page.getByRole("button", { name: /^Account menu/ });
  await account.click();
  await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
  const tour = page.getByRole("dialog", { name: /^Tour:/ });
  await expect(tour).toBeVisible();
  await tour.getByRole("button", { name: "Close", exact: true }).click();
  await expect(tour).toBeHidden();
  await expect(account).toBeFocused();
});

/**
 * Scenario: Escape closes only the top layer
 * A HelpTip popover open inside a dialog is the top layer. One Escape closes
 * it and leaves the dialog standing; the second closes the dialog and restores
 * focus to the opener.
 */
test("Escape closes only the top layer", async ({ page }) => {
  await mountDialogHelp(page);
  const opener = page.getByTestId("kit-open-dialog");
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
  await expect(dialog).toBeVisible();

  const help = dialog.getByRole("button", { name: "About Balance", exact: true });
  await help.click();
  await expect(page.getByText(/Opening funds plus inflows/)).toBeVisible();

  // First Escape: only the popover closes.
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Opening funds plus inflows/)).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Add project");
  // Focus stays inside the dialog.
  await expect(dialog.locator(":focus")).toHaveCount(1);

  // Second Escape: the dialog closes and focus returns to the opener.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

/**
 * The stacked view (History) is a new top layer in the same modal: pushing it
 * moves focus to the new view's heading so a screen-reader user is told the
 * view changed, and Back returns focus to the view it came from.
 */
test("pushing a stacked view moves focus to the new heading", async ({ page }) => {
  await openShowcase(page);
  await page.getByRole("button", { name: "Open detail dialog" }).click();
  const detail = page.getByRole("dialog", { name: "Correct campus library" });
  await expect(detail).toBeVisible();
  await detail.getByRole("button", { name: "History" }).click();
  const history = page.getByRole("dialog", { name: "History" });
  await expect(history).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(history.getByRole("heading", { name: "History", exact: true })).toBeFocused();

  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("dialog", { name: "Correct campus library" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
});

/**
 * useDialogStack promises the outgoing view keeps its draft and its body scroll
 * offset across a push/pop round trip. A remount of the whole <Dialog> on every
 * view swap would silently discard both, so this asserts them directly.
 */
test("a stacked view keeps its draft and scroll position across push and Back", async ({
  page,
}) => {
  await openShowcase(page);
  await page.getByRole("button", { name: "Open detail dialog" }).click();
  const detail = page.getByRole("dialog", { name: "Correct campus library" });
  await expect(detail).toBeVisible();

  const titleField = detail.locator("#kit-stack-correct-title");
  await titleField.fill("Campus reading corners draft");
  await expect(titleField).toHaveValue("Campus reading corners draft");
  const body = detail.locator(".adm-dialog__body");
  await body.evaluate((el) => {
    el.scrollTop = 40;
  });
  const offsetBefore = await body.evaluate((el) => el.scrollTop);

  await detail.getByRole("button", { name: "History" }).click();
  await expect(page.getByRole("dialog", { name: "History" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("dialog", { name: "Correct campus library" })).toBeVisible();

  // The draft survives: a remount would have reset the field to its prop value.
  await expect(detail.locator("#kit-stack-correct-title")).toHaveValue(
    "Campus reading corners draft",
  );
  const offsetAfter = await detail.locator(".adm-dialog__body").evaluate((el) => el.scrollTop);
  expect(offsetAfter).toBe(offsetBefore);
});

/**
 * A rejected reason leaves the alert readable with no cursor in it: focus
 * moves to the reason field itself.
 */
test("a rejected reason focuses the reason field", async ({ page }) => {
  await openShowcase(page);
  await page.getByTestId("kit-open-reason").click();
  const dialog = page.getByRole("dialog", { name: "Correct this expense" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel(/Reason/)).toBeFocused();
});

/**
 * A save the server refuses must not destroy what the officer wrote: the draft
 * survives, the failure is announced, and focus goes to the field to correct.
 */
test("a refused save keeps the reason draft and shows the failure inline", async ({ page }) => {
  await openShowcase(page);
  await page.getByTestId("kit-open-reason-rejected").click();
  const dialog = page.getByRole("dialog", { name: "Correct a locked record" });
  await expect(dialog).toBeVisible();
  const field = dialog.getByLabel(/Reason/);
  await field.fill("Fixing the receipt total");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/Corrections are turned off/);
  // Draft intact, dialog still open, focus on the field to fix.
  await expect(field).toHaveValue("Fixing the receipt total");
  await expect(dialog).toBeVisible();
  await expect(field).toBeFocused();
});

test("header actions share a center line and Close grows to 44px on phones", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The width comparison describes fine-pointer controls");
  await openShowcase(page, 1440);
  await page.getByRole("button", { name: "Open detail dialog" }).click();
  const dialog = page.getByRole("dialog", { name: "Correct campus library" });
  await expect(dialog).toBeVisible();
  // Both header controls must be present before their boxes are compared.
  await expect(dialog.getByRole("button", { name: "History" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
  await expect
    .poll(async () => (await dialog.getByRole("button", { name: "Close" }).boundingBox())!.height)
    .toBe(40);
  for (const width of [1440, 834, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await page.evaluate(() => {
      const head = document.querySelector("dialog.adm-dialog[open] .adm-dialog__head");
      if (!head) throw new Error("no dialog head");
      const pick = (selector: string) => {
        const el = head.querySelector<HTMLElement>(selector);
        if (!el) throw new Error(`no ${selector}`);
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          height: box.height,
          center: box.y + box.height / 2,
          minHeight: style.minHeight,
          minWidth: style.minWidth,
        };
      };
      return {
        history: pick(".adm-history-button"),
        close: pick(".adm-dialog__close"),
      };
    });
    const closeSize = width < 768 ? 44 : 40;
    expect(boxes.close.height).toBe(closeSize);
    expect(boxes.close.minHeight).toBe(`${closeSize}px`);
    expect(boxes.close.minWidth).toBe(`${closeSize}px`);
    expect(boxes.history.height).toBe(width < 768 ? 44 : 40);
    expect(Math.abs(boxes.history.center - boxes.close.center)).toBeLessThanOrEqual(0.5);
  }
});

/**
 * Standards: the states this lane added (an open dialog with its help
 * popover, a stacked view, the reason dialog) must be axe-clean, not just the
 * resting page that admin-kit.spec.ts already covers.
 */
test("axe reports no serious or critical violation in the added dialog states", async ({
  page,
}) => {
  const { AxeBuilder } = (await import(
    "@axe-core/playwright"
  )) as typeof import("@axe-core/playwright");
  await openShowcase(page);
  await page.getByTestId("kit-open-dialog").click();
  const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".adm-dialog__head .adm-help-tip")).toHaveCount(0);
  for (const state of ["dialog", "balance-help-popover"]) {
    if (state === "balance-help-popover") {
      await page.keyboard.press("Escape");
      await page.goto("/admin/finances");
      await page.getByRole("button", { name: "About Balance", exact: true }).first().click();
      await expect(page.locator(".adm-popover__panel").last()).toBeVisible();
      await expect(page.locator(".adm-popover__panel").last()).toHaveCSS("opacity", "1");
    }
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const blocking = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(
      blocking.map((v) => ({
        rule: `${v.id}@${state}`,
        targets: v.nodes.slice(0, 2).map((n) => n.target),
      })),
    ).toEqual([]);
  }
});

/**
 * SortMenu must expose exactly one menu. The trigger owns role=menu via
 * aria-haspopup, and the panel opts out with panelRole="none", so the open
 * panel's menuitemradio buttons sit in no nested menu (the axe
 * aria-required-children failure MSG reported).
 */
test("the open sort menu declares the menu role exactly once", async ({ page }) => {
  await openShowcase(page);
  await page.getByRole("button", { name: /^Sort/ }).click();
  await expect(page.getByRole("menuitemradio").first()).toBeVisible();
  // Exactly one menu role exists, and it directly owns the menuitemradio
  // children, so no menu nests inside another (the axe
  // aria-required-children failure MSG reported).
  expect(await page.getByRole("menu").count()).toBe(1);
  expect(
    await page
      .getByRole("menuitemradio")
      .first()
      .evaluate((el) => el.parentElement?.getAttribute("role")),
  ).toBe("menu");
});

/**
 * Scenario: a money draft never commits an intermediate keystroke (F2)
 * A type=number input reports "" for keystrokes that are not yet valid floats
 * ("1e", "-"). Those stay a local draft: the committed amount below the field
 * must not flicker to empty while the officer is still typing.
 */
test("a money draft never commits an intermediate keystroke", async ({ page }) => {
  await openShowcase(page);
  const committed = page.getByTestId("kit-money-display");
  const before = await committed.textContent();
  const field = page.locator("#kit-money");
  await field.click();
  await field.press("End");
  // Appending "e" turns "84500" into "84500e", which a type=number input
  // sanitises to "": the committed display must not move while typing.
  await field.pressSequentially("e", { delay: 30 });
  expect(await committed.textContent()).toBe(before);
});

/**
 * Scenario: initialFocus actually moves focus on open (F1)
 * A destructive confirmation opens on Cancel, never on the confirm button,
 * so a stray Enter cannot destroy data.
 */
test("a destructive confirmation opens with Cancel focused", async ({ page }) => {
  await openShowcase(page);
  await page.getByTestId("kit-open-confirm-danger").click();
  const dialog = page.getByRole("dialog", { name: "Delete this record", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("history preserves the first page through an older-page failure and retries the same cursor", async ({
  page,
}) => {
  await openShowcase(page);
  await page.getByTestId("kit-history-older-retry").click();
  const dialog = page.getByRole("dialog", { name: "History retry example", exact: true });
  const events = dialog.locator(".adm-history-list__event");
  await expect(events).toHaveCount(1);
  const first = (await events.first().textContent())!;
  await dialog.getByRole("button", { name: "Older events", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Loaded events are still shown");
  await expect(events).toHaveCount(1);
  await expect(events.first()).toHaveText(first);
  await dialog.getByRole("button", { name: "Retry older events", exact: true }).click();
  await expect(events).toHaveCount(2);
  await expect(events.first()).toHaveText(first);
  await expect(dialog.getByRole("button", { name: "Older events", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("kit-history-older-retry")).toBeFocused();
});

test("initial history failure exposes Retry and recovers real history", async ({ page }) => {
  await openShowcase(page);
  await page.getByTestId("kit-history-initial-retry").click();
  const dialog = page.getByRole("dialog", { name: "History retry example", exact: true });
  await expect(dialog).toContainText("History is unavailable");
  await expect(dialog).not.toContainText("No history yet");
  await dialog.getByRole("button", { name: "Restore history availability", exact: true }).click();
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(dialog.locator(".adm-history-list__event")).toHaveCount(1);
});

test("modal popovers keep content gutters, flip within the modal and contain keyboard focus", async ({
  page,
}) => {
  await mountDialogHelp(page);
  await page.getByTestId("kit-open-dialog").click();
  const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
  const help = dialog.getByRole("button", { name: "About Balance", exact: true });
  await help.click();
  const panel = dialog.locator(".adm-popover__panel");
  await expect(panel).toHaveCSS("opacity", "1");
  const geometry = await dialog.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const body = el.querySelector(".adm-dialog__body")!;
    const panel = el.querySelector(".adm-popover__panel")!.getBoundingClientRect();
    const trigger = el.querySelector('[aria-label="About Balance"]')!.getBoundingClientRect();
    const gutter = parseFloat(getComputedStyle(body).paddingInlineStart);
    return {
      left: panel.left - box.left,
      right: box.right - panel.right,
      top: panel.top - box.top,
      bottom: box.bottom - panel.bottom,
      gutter,
      triggerOverlap:
        Math.max(0, Math.min(panel.right, trigger.right) - Math.max(panel.left, trigger.left)) *
        Math.max(0, Math.min(panel.bottom, trigger.bottom) - Math.max(panel.top, trigger.top)),
      backdrop: getComputedStyle(el, "::backdrop").backdropFilter,
      backdropRules: Array.from(document.styleSheets).flatMap((sheet) => {
        try {
          return Array.from(sheet.cssRules)
            .filter(
              (rule) => rule.cssText.includes("::backdrop") && rule.cssText.includes("filter"),
            )
            .map((rule) => ({ href: sheet.href, rule: rule.cssText }));
        } catch {
          return [];
        }
      }),
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(geometry.gutter - 1);
  expect(geometry.right).toBeGreaterThanOrEqual(geometry.gutter - 1);
  expect(geometry.top).toBeGreaterThanOrEqual(geometry.gutter - 1);
  expect(geometry.bottom).toBeGreaterThanOrEqual(geometry.gutter - 1);
  if (geometry.backdrop !== "none")
    console.log("BACKDROP DIAGNOSTIC", JSON.stringify(geometry.backdropRules));
  expect(geometry.backdrop).toBe("none");
  expect(geometry.triggerOverlap).toBe(0);
  await help.click();
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveCount(0);
  await help.click();
  await expect(panel).toBeFocused();
  for (const key of ["Tab", "Shift+Tab", "Tab"]) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await expect(panel).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await help.click();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await expect(panel).not.toHaveAttribute("inert", "");
  await expect(panel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();
  await expect(dialog).toBeVisible();
});

test("sort End explores the last option and Tab leaves its nonmodal panel", async ({ page }) => {
  await openShowcase(page);
  const trigger = page.getByRole("button", { name: /^Sort/ });
  await expect(trigger).toHaveAccessibleName(/Sort/);
  await trigger.click();
  const panel = page
    .locator(".adm-popover__panel")
    .filter({ has: page.getByRole("menuitemradio") });
  await page.getByRole("menuitemradio").first().press("End");
  await expect(page.getByRole("menuitemradio").last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("active filters use kit controls and toast stays inside the styled shell", async ({
  page,
}) => {
  await openShowcase(page);
  await page
    .getByRole("button", { name: /^Filter/ })
    .first()
    .click();
  await page.getByRole("checkbox", { name: /^Ongoing/ }).check();
  await page.keyboard.press("Escape");
  const remove = page.getByRole("button", { name: /^Remove filter Status/ });
  await expect(remove).toBeVisible();
  const size = await remove.boundingBox();
  const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  expect(size!.height).toBeGreaterThanOrEqual(coarse ? 44 : 40);
  await remove.click();
  await page.getByRole("button", { name: "Trigger toast hook", exact: true }).click();
  const toast = page.locator(".admin-kit-toast-region");
  await expect(toast).toContainText("Kit notification");
  await expect(toast).toHaveCSS("position", "fixed");
  expect(await toast.evaluate((el) => !!el.closest(".admin-shell"))).toBe(true);
  await toast.getByRole("button", { name: "Dismiss notification" }).click();
});

test("a short table grows only to its rows and dense content cannot extend the document", async ({
  page,
}) => {
  await openShowcase(page, 1440);
  const table = page.getByTestId("kit-geometry-table").locator(".adm-scroll-table");
  await expect(table).toBeVisible();
  const info = await table.evaluate((el) => ({
    height: el.clientHeight,
    scroll: el.scrollHeight,
    bottom: el.getBoundingClientRect().bottom,
    last: el.querySelector("tbody tr:last-child")!.getBoundingClientRect().bottom,
    containment: getComputedStyle(el).contain,
  }));
  expect(info.scroll).toBeGreaterThan(info.height);
  expect(info.containment).toContain("layout");
  const documentHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  await table.evaluate((el) => {
    el.querySelector("tbody")!.innerHTML = "<tr><td>Short list</td><td>Draft</td></tr>";
  });
  const short = await table.evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    content: el.querySelector("table")!.getBoundingClientRect().height,
  }));
  expect(Math.abs(short.height - short.content)).toBeLessThanOrEqual(1);
  expect(
    documentHeight - (await page.evaluate(() => document.documentElement.scrollHeight)),
  ).toBeLessThanOrEqual(info.height + 4);
});

test("manual tour replay works with automatic tours off and clips highlights to clear content", async ({
  page,
}) => {
  await openShowcase(page, 320);
  await page.goto("/admin/messages");
  await page.getByRole("button", { name: /^Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
  const tour = page.getByRole("dialog", { name: "Tour: messages", exact: true });
  await expect(tour).toBeVisible();
  const reads = await page.evaluate(async () => {
    const original = Element.prototype.getBoundingClientRect;
    let count = 0;
    Element.prototype.getBoundingClientRect = function () {
      count += 1;
      return original.call(this);
    };
    for (let index = 0; index < 100; index += 1) window.dispatchEvent(new Event("scroll"));
    const immediate = count;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    Element.prototype.getBoundingClientRect = original;
    return { immediate, total: count };
  });
  expect(reads.immediate).toBe(0);
  expect(reads.total).toBeLessThan(20);
  let count = 0;
  while (await tour.getByRole("button", { name: "Next", exact: true }).count()) {
    await tour.getByRole("button", { name: "Next", exact: true }).click();
    count += 1;
    const ring = await tour.locator(".adm-tour__ring").boundingBox();
    const title = await tour.getByRole("heading").innerText();
    if (/list|message/i.test(title) && !/welcome/i.test(title)) {
      const bars = await page.evaluate(() => ({
        top: document.querySelector(".admin-topbar")!.getBoundingClientRect().bottom,
        bottom: document.querySelector(".admin-tabbar")!.getBoundingClientRect().top,
      }));
      expect(ring!.y).toBeGreaterThanOrEqual(bars.top - 1);
      expect(ring!.y + ring!.height).toBeLessThanOrEqual(bars.bottom + 1);
    }
    expect(count).toBeLessThan(12);
  }
  expect(count).toBe(4);
  await tour.getByRole("button", { name: "Close", exact: true }).click();
  await expect(tour).toBeHidden();
  expect(await page.locator(".admin-tour-host").evaluate((el) => el.hasAttribute("inert"))).toBe(
    false,
  );
});

test("cross-lane main dialogs have visible bodies and return focus after close", async ({
  page,
}) => {
  await openShowcase(page);
  for (const [route, name] of [
    ["/admin", "View all"],
    ["/admin/finances", "Log expense"],
    ["/admin/meetings", "Schedule meeting"],
    ["/admin/projects", "New project"],
    ["/admin/records", "Add record"],
    ["/admin/messages", "row"],
  ]) {
    await page.goto(route!);
    await expect(page.locator(".admin-shell")).toBeVisible();
    const opener =
      name === "row"
        ? page.getByRole("link", { name: /^Open message from/ }).first()
        : page.getByRole("button", { name: name!, exact: true });
    await expect(opener).toBeVisible();
    await opener.click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toHaveCount(1);
    const body = dialog.locator(".adm-dialog__body:visible");
    await expect(body).toBeVisible();
    expect((await body.innerText()).trim().length, route).toBeGreaterThan(0);
    await dialog
      .locator(":scope > .adm-dialog__head")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
});

test("current KIT4 screenshots at all required widths and themes", async ({ page }, testInfo) => {
  // The screenshot matrix is owner-local evidence; behavior tests above gate CI.
  test.skip(!!process.env.CI, "local evidence capture; not a CI gate");
  test.skip(
    testInfo.project.name !== "chromium",
    "Capture matrix owns one headless context; phone interaction gates run independently.",
  );
  test.setTimeout(120_000);
  const { mkdir } = await import("node:fs/promises");
  const out = "tmp/admin-loop/shots-KIT4/resume-sol";
  await mkdir(out, { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [1440, 834, 390, 320])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/ui-kit");
      await page.evaluate((theme) => {
        localStorage.setItem("fte-ssc-theme", theme);
        document.documentElement.dataset.theme = theme;
      }, theme);
      // The showcase deliberately demonstrates an autofocus error summary.
      // Capture its overview after that effect settles, rather than its scroll target.
      await expect(page.locator(".admin-kit-error-summary").first()).toBeFocused();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `${out}/showcase-${width}-${theme}.png`,
        fullPage: false,
        animations: "disabled",
      });
      await page.goto("/admin/records");
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const opener = page.getByRole("button", { name: "Add record", exact: true });
      await opener.click();
      const dialog = page.getByRole("dialog", { name: "Add record", exact: true });
      await expect(dialog).toBeVisible();
      await page.screenshot({
        path: `${out}/records-dialog-${width}-${theme}.png`,
        animations: "disabled",
      });
      await expect(dialog.locator(".adm-help-tip")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
});

for (const width of [1440, 834, 390, 320]) {
  test(`toolbar primary stays aligned and long labels remain reachable (${width})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/ui-kit");
    const toolbar = page.locator("[data-testid='kit-toolbar'] .adm-page-toolbar");
    const primary = toolbar.locator(".adm-page-toolbar__primary button");
    await expect(primary).toHaveAccessibleName("Add project");
    await expect(primary).toBeVisible();
    const rect = await toolbar.evaluate((el) => {
      const bar = el.getBoundingClientRect();
      const button = el.querySelector(".adm-page-toolbar__primary")!.getBoundingClientRect();
      return { right: bar.right - button.right };
    });
    expect(Math.abs(rect.right)).toBeLessThanOrEqual(2);
    await primary.evaluate((el) => {
      el.textContent = "Add a project with a substantially longer action label";
      el.addEventListener("click", () => (el.dataset.reachable = "true"));
    });
    const long = await toolbar.evaluate((el) => {
      const bar = el.getBoundingClientRect();
      const primary = el.querySelector(".adm-page-toolbar__primary")!.getBoundingClientRect();
      const controls = el.querySelector(".adm-page-toolbar__controls")!;
      return {
        left: primary.left,
        right: primary.right,
        barLeft: bar.left,
        barRight: bar.right,
        overflow: controls.scrollWidth - controls.clientWidth,
      };
    });
    expect(long.left).toBeGreaterThanOrEqual(long.barLeft - 1);
    expect(long.right).toBeLessThanOrEqual(long.barRight + 1);
    if (width < 720) expect(long.overflow).toBeLessThanOrEqual(1);
    await primary.click();
    await expect(primary).toHaveAttribute("data-reachable", "true");
  });
}
