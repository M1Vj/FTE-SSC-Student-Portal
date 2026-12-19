import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { prepareAdmin } from "./helpers/admin";

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext({ ...testInfo.project.use, baseURL: "http://localhost:3002" });
  page = await context.newPage();
  await prepareAdmin(page);
  await adminLogin(page);
});

test.afterAll(async () => {
  await context?.close();
});

// F9: shared page isolation — every test starts from the same baseline so a
// mid-file failure cannot leak theme, viewport, or motion preference into
// the next test. Tests that need dark/reduce set their own afterwards.
test.beforeEach(async () => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin");
  await page.evaluate(() => {
    window.localStorage.setItem("fte-ssc-theme", "light");
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i) ?? "";
      if (key.startsWith("fte-admin-tour:")) window.localStorage.removeItem(key);
    }
  });
});

for (const width of [1440, 390]) {
  test(`dialog closes with an exit beat and restores focus at ${width}px`, async () => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/ui-kit");
    const trigger = page.getByTestId("kit-open-dialog");
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Add project" });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => {
      const dialog = document.querySelector<HTMLDialogElement>("dialog.adm-dialog[open]")!;
      const observation = { names: [] as string[], opacity: "", completed: false };
      (window as Window & { closeObservation?: typeof observation }).closeObservation = observation;
      const observer = new MutationObserver(() => {
        if (dialog.open && dialog.classList.contains("is-closing")) {
          observation.names.push(
            ...dialog.getAnimations().map((animation) => (animation as CSSAnimation).animationName),
          );
          observation.opacity = getComputedStyle(dialog).opacity;
        }
        if (!dialog.open || !dialog.isConnected) {
          observation.completed = true;
          observer.disconnect();
        }
      });
      observer.observe(dialog, { attributes: true, attributeFilter: ["class", "open"] });
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    const observed = await page.evaluate(
      () => (window as Window & { closeObservation?: { names: string[] } }).closeObservation,
    );
    expect(observed?.names).toContain("admin-motion-out");
    await expect(trigger).toBeFocused();
  });

  test(`reduced motion removes animation and closing delays at ${width}px`, async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/ui-kit");
    const trigger = page.getByTestId("kit-open-dialog");
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Add project" });
    await expect(dialog).toBeVisible();
    const motion = await dialog.evaluate((element) => ({
      animation: getComputedStyle(element).animationName,
      transition: getComputedStyle(element).transitionDuration,
      backdropAnimation: getComputedStyle(element, "::backdrop").animationName,
    }));
    expect(motion).toEqual({ animation: "none", transition: "0s", backdropAnimation: "none" });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(
      await page.evaluate(
        () =>
          document.getAnimations().filter((animation) => {
            const target = (animation.effect as KeyframeEffect | null)?.target;
            return target instanceof Element && target.closest(".admin-shell");
          }).length,
      ),
    ).toBe(0);
  });
}

test("kit controls have bounded feedback transitions", async () => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit");
  for (const control of [
    page.locator(".admin-shell .adm-btn").first(),
    page.getByTestId("kit-open-dialog"),
  ]) {
    const motion = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        properties: style.transitionProperty.split(",").map((value) => value.trim()),
        durations: style.transitionDuration
          .split(",")
          .map((value) => parseFloat(value) * (value.trim().endsWith("ms") ? 1 : 1000)),
      };
    });
    // v3 ART §6: buttons time background/border in 120ms; :active is an
    // instant translateY(1px), so transform is NOT a timed property.
    expect(motion.properties).toContain("background-color");
    expect(motion.properties).toContain("border-color");
    expect(motion.properties).not.toContain("transform");
    expect(motion.properties).not.toContain("all");
    expect(motion.durations.every((duration) => duration > 0 && duration <= 240)).toBe(true);
  }
});

test("reopening during dismissal cancels the stale close and keeps modal focus", async () => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/admin/ui-kit");
  const trigger = page.getByTestId("kit-open-dialog");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Add project" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  // Reopen from the parent control while the native modal still owns focus.
  await trigger.evaluate((element) => (element as HTMLButtonElement).click());
  await expect(dialog).not.toHaveClass(/is-closing/);
  await expect(dialog).toBeVisible();
  // Settle on the animation system (no running dialog animations and focus
  // inside), never on a wall-clock sleep.
  await expect
    .poll(
      async () =>
        dialog.evaluate(
          (element) =>
            element.getAnimations().filter((a) => a.playState === "running").length === 0 &&
            element.contains(document.activeElement),
        ),
      { timeout: 5000 },
    )
    .toBe(true);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("popover exit stays visual while removing its controls from interaction", async () => {
  const pageErrors: string[] = [];
  const collectError = (error: Error) => pageErrors.push(error.message);
  page.on("pageerror", collectError);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit");
  const trigger = page.getByRole("button", { name: "Sort: Newest", exact: true });
  await trigger.click();
  const panel = page.locator(".adm-popover__panel").filter({ hasText: "Oldest" });
  await expect(panel).toBeVisible();
  await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(".adm-popover__panel")!;
    const observations: Array<{ animation: string; inert: boolean; expanded: string | null }> = [];
    (window as Window & { popoverExit?: typeof observations }).popoverExit = observations;
    const observer = new MutationObserver(() => {
      if (!panel.isConnected) {
        observer.disconnect();
        return;
      }
      if (panel.classList.contains("admin-motion-exit")) {
        observations.push({
          animation: getComputedStyle(panel).animationName,
          inert: panel.inert,
          expanded: panel
            .parentElement!.querySelector("[data-popover-trigger]")!
            .getAttribute("aria-expanded"),
        });
      }
    });
    observer.observe(panel.parentElement!, { subtree: true, attributes: true, childList: true });
  });
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(panel).toHaveCount(0);
  const observations = await page.evaluate(
    () =>
      (
        window as Window & {
          popoverExit?: Array<{ animation: string; inert: boolean; expanded: string | null }>;
        }
      ).popoverExit,
  );
  expect(observations).toContainEqual({
    animation: "adm-pop-out",
    inert: true,
    expanded: "false",
  });
  page.off("pageerror", collectError);
  expect(pageErrors).toEqual([]);
});

test("popover reopening cancels dismissal and reduced motion remains immediate", async () => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/admin/ui-kit");
  const trigger = page.getByRole("button", { name: "Account menu" });
  await trigger.click();
  await page.keyboard.press("Escape");
  await trigger.evaluate((element) => (element as HTMLButtonElement).click());
  const panel = page.locator(".adm-popover__panel").filter({ hasText: "Sign out" });
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute("inert", "");
  // The reopened panel must stay interactive past the exit beat: settle on
  // the animation system (no running animations, fully opaque, trigger
  // still expanded).
  await expect
    .poll(
      async () =>
        panel.evaluate(
          (element) =>
            element.getAnimations().filter((a) => a.playState === "running").length === 0 &&
            getComputedStyle(element).opacity === "1",
        ),
      { timeout: 5000 },
    )
    .toBe(true);
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await trigger.click();
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("outside dismissal preserves the clicked control's focus", async () => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit");
  const trigger = page.getByRole("button", { name: "Sort: Newest", exact: true });
  await trigger.click();
  const panel = page.locator(".adm-popover__panel").filter({ hasText: "Oldest" });
  await expect(page.getByRole("menuitemradio", { name: "Newest" })).toBeFocused();
  const search = page.getByRole("search", { name: "Showcase filters" }).getByRole("searchbox", {
    name: "Search projects",
  });
  await search.click();
  await expect(search).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("menuitemradio", { name: "Oldest" })).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  await expect(search).toBeFocused();
});

test("the sidebar marker is static in full motion", async () => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records");
  const current = page.locator('.admin-nav-item[aria-current="page"]');
  await expect(current).toBeVisible();
  const marker = await current.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    return { position: style.position, width: style.width, transition: style.transitionDuration };
  });
  expect(marker).toEqual({ position: "absolute", width: "3px", transition: "0s" });
});

test("v3 reduced motion freezes dialogs, popovers and the nav indicator", async () => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records");
  const current = page.locator('.admin-nav-item[aria-current="page"]');
  await expect(current).toBeVisible();
  const indicator = await current.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    return { width: style.width, transition: style.transitionDuration };
  });
  expect(indicator.width).toBe("3px");
  expect(indicator.transition).toBe("0s");
  await page.goto("/admin/ui-kit");
  const trigger = page.getByTestId("kit-open-dialog");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Add project" });
  await expect(dialog).toBeVisible();
  const frozen = await page.evaluate(() => ({
    dialogAnimations: document
      .querySelector("dialog.adm-dialog[open]")!
      .getAnimations()
      .filter((a) => a.playState === "running").length,
    shellAnimations: document
      .querySelector(".admin-shell")!
      .getAnimations({ subtree: true })
      .filter((a) => a.playState === "running").length,
  }));
  expect(frozen.dialogAnimations).toBe(0);
  expect(frozen.shellAnimations).toBe(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
