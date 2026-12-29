import { expect, test, type Locator, type Page } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";
const pastTerm = "ay-2025-2026-second-semester";
type Theme = "light" | "dark";
type Input = "mouse" | "touch";
type Activation = {
  key: string;
  time: number;
  phase: string | null;
  trusted: boolean;
};
type ObservedWindow = Window & { themeAcceptanceEvents: Activation[] };

async function point(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const position = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
  const failure = await locator.evaluate((element, position) => {
    const hit = document.elementFromPoint(position.x, position.y);
    if (hit !== null && (element === hit || element.contains(hit))) return null;
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const phase = document.documentElement.getAttribute("data-theme-transition");
    const moving = element.closest("#projectRail")?.getAttribute("data-moving");
    const shorten = (value: string | null) => value?.slice(0, 80) ?? null;
    const describe = (node: Element) => {
      const { position, zIndex, opacity, pointerEvents } = getComputedStyle(node);
      return {
        tagName: shorten(node.tagName),
        id: shorten(node.id),
        classNames: Array.from(node.classList).slice(0, 3).map(shorten),
        testId: shorten(node.getAttribute("data-testid")),
        role: shorten(node.getAttribute("role")),
        position,
        zIndex,
        opacity,
        pointerEvents,
      };
    };
    const hitAncestors = [];
    for (let ancestor = hit?.parentElement; ancestor && hitAncestors.length < 3;) {
      hitAncestors.push(describe(ancestor));
      ancestor = ancestor.parentElement;
    }
    return {
      point: position,
      targetRect: { left, top, right, bottom },
      insideTarget:
        position.x >= left && position.x < right && position.y >= top && position.y < bottom,
      hit: !hit ? "none" : hit.closest("#projects") ? "other-projects-element" : "outside-projects",
      hitElement: hit ? describe(hit) : null,
      hitAncestors,
      hitStack: document.elementsFromPoint(position.x, position.y).slice(0, 5).map(describe),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scroll: { x: window.scrollX, y: window.scrollY },
      themeTransition: phase === "reveal" || phase === "fade" ? phase : null,
      carouselMoving: moving == null ? null : moving === "true",
    };
  }, position);
  expect(
    failure === null,
    failure ? `Coordinate hit test missed the target: ${JSON.stringify(failure)}` : undefined,
  ).toBe(true);
  return position;
}

async function inputAt(page: Page, position: { x: number; y: number }, input: Input) {
  if (input === "touch") await page.touchscreen.tap(position.x, position.y);
  else await page.mouse.click(position.x, position.y);
}

async function observe(page: Page, theme: Theme, withoutViewTransition = false) {
  await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: theme });
  await page.addInitScript(
    ({ initial, withoutViewTransition }) => {
      localStorage.setItem("fte-ssc-theme", initial);
      if (withoutViewTransition)
        Object.defineProperty(document, "startViewTransition", {
          value: undefined,
          configurable: true,
        });
      const events: Activation[] = [];
      (window as unknown as ObservedWindow).themeAcceptanceEvents = events;
      document.addEventListener(
        "click",
        (event) => {
          const control = (event.target as Element | null)?.closest("a,button");
          if (!control) return;
          const key = control.matches(".public-theme-toggle")
            ? "theme"
            : control.matches(".public-menu-trigger")
              ? "menu"
              : control.matches(".term-selector-trigger")
                ? "semester"
                : control.matches(".term-selector-option")
                  ? "option"
                  : control.matches('header a[href$="#projects"]')
                    ? "projects"
                    : control.matches("main a[href]")
                      ? "content"
                      : "other";
          events.push({
            key,
            time: performance.now(),
            phase: document.documentElement.getAttribute("data-theme-transition"),
            trusted: event.isTrusted,
          });
        },
        true,
      );
    },
    { initial: theme, withoutViewTransition },
  );
}

async function ready(page: Page, theme: Theme, scrolled: boolean) {
  await page.goto(`/?term=${currentTerm}`);
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await expect(page.locator(".public-theme-toggle")).toHaveAccessibleName(
    `Switch to ${theme === "light" ? "dark" : "light"} theme`,
  );
  await page.evaluate(() => document.fonts.ready);
  await positionHeader(page, scrolled);
}

async function positionHeader(page: Page, scrolled: boolean) {
  // The previous section activation starts a native smooth scroll. Finish that
  // setup movement before positioning the next scenario; interrupting it can
  // leave a compositor scroll delta after the instant scrollTo below.
  await page.evaluate(async () => {
    let previous = window.scrollY;
    let stableFrames = 0;
    while (stableFrames < 3) {
      await new Promise(requestAnimationFrame);
      const current = window.scrollY;
      stableFrames = current === previous ? stableFrames + 1 : 0;
      previous = current;
    }
  });
  await page.evaluate(
    (scrolled) => window.scrollTo({ top: scrolled ? 560 : 0, behavior: "instant" }),
    scrolled,
  );
  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  if (scrolled) {
    await expect(header).toHaveAttribute("data-scrolled", "true");
  } else {
    await expect(header).not.toHaveAttribute("data-scrolled");
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
}

async function resetEvents(page: Page) {
  await page.evaluate(() => {
    (window as unknown as ObservedWindow).themeAcceptanceEvents.length = 0;
  });
}

async function once(page: Page, key: string, duringReveal: boolean) {
  const events = await page.evaluate(
    (key) =>
      (window as unknown as ObservedWindow).themeAcceptanceEvents.filter((e) => e.key === key),
    key,
  );
  expect(events).toHaveLength(1);
  expect(events[0].trusted).toBe(true);
  expect(events[0].time).toBeGreaterThan(0);
  if (duringReveal) expect(events[0].phase).toBe("reveal");
  else expect(events[0].phase).toBeNull();
}

async function revealThenActivate(page: Page, target: Locator, input: Input) {
  // Capture the original target's coordinate before the theme activation.
  // No locator actionability wait, retry, forced click or synthetic replay
  // is inserted between the two real input actions.
  const targetPoint = await point(target);
  const togglePoint = await point(page.locator(".public-theme-toggle"));
  await resetEvents(page);
  await inputAt(page, togglePoint, input);
  await inputAt(page, targetPoint, input);
  await once(page, "theme", false);
}

async function settled(page: Page) {
  await expect(page.locator("html")).not.toHaveAttribute("data-theme-transition");
  await expect(page.locator(".brand-backdrop")).toHaveCount(1);
}

async function projectsFocused(page: Page, term = currentTerm) {
  await expect(page).toHaveURL(new RegExp(`term=${term}#projects$`));
  await expect
    .poll(() =>
      page.locator("#projects").evaluate((section) => section.contains(document.activeElement)),
    )
    .toBe(true);
}

for (const width of [1188, 502]) {
  test.describe(`issue 117 at ${width}x761`, () => {
    test.use({ viewport: { width, height: 761 }, hasTouch: width === 502 });
    for (const initial of ["light", "dark"] as const) {
      for (const scrolled of [false, true]) {
        test(`${initial} to ${initial === "light" ? "dark" : "light"}, ${scrolled ? "scrolled" : "top"}: original navigation and semester activations`, async ({
          page,
        }) => {
          const input = width === 502 ? "touch" : "mouse";
          await observe(page, initial);
          await ready(page, initial, scrolled);
          if (width === 1188) {
            const projects = page.locator('.public-nav a[href$="#projects"]');
            await revealThenActivate(page, projects, input);
            await once(page, "projects", true);
            await projectsFocused(page);
            await settled(page);
            await resetEvents(page);
            await inputAt(page, await point(projects), input);
            await once(page, "projects", false);
            await projectsFocused(page);
          } else {
            const menu = page.getByRole("button", { name: "Menu", exact: true });
            await revealThenActivate(page, menu, input);
            await once(page, "menu", true);
            await expect(menu).toHaveAttribute("aria-expanded", "true");
            await page.keyboard.press("Escape");
            await expect(menu).toHaveAttribute("aria-expanded", "false");
            await expect(menu).toBeFocused();
            await settled(page);
            await resetEvents(page);
            await inputAt(page, await point(menu), input);
            await once(page, "menu", false);
            const projects = page.locator('#public-mobile-menu a[href$="#projects"]');
            await expect(projects).toBeVisible();
            // This later content selection is outside the reveal-input check.
            // Its coordinate must come from the fully opened menu, rather than
            // a link still morphing away from the menu trigger.
            await expect(page.locator("#public-mobile-menu")).toHaveAttribute(
              "data-morph-phase",
              "open",
            );
            await inputAt(page, await point(projects), input);
            await once(page, "projects", false);
            await projectsFocused(page);
          }

          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            initial === "light" ? "dark" : "light",
          );
          await positionHeader(page, scrolled);
          const semester = page.locator(".term-selector-trigger");
          await revealThenActivate(page, semester, input);
          await once(page, "semester", true);
          await expect(page.locator("html")).toHaveAttribute("data-theme", initial);
          await expect(semester).toHaveAttribute("aria-expanded", "true");
          await expect(page.getByRole("listbox")).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(semester).toHaveAttribute("aria-expanded", "false");
          await expect(semester).toBeFocused();
          expect(new URL(page.url()).searchParams.get("term")).toBe(currentTerm);
          await settled(page);

          await resetEvents(page);
          await inputAt(page, await point(semester), input);
          await once(page, "semester", false);
          const historical = page
            .getByRole("group", { name: "AY 2025–26", exact: true })
            .getByRole("option")
            .filter({ hasText: "Second Semester" });
          await expect(historical).toBeVisible();
          // Historical selection prepares the next content-link scenario.
          // Let the popover's entrance/active-option scrolling settle here;
          // reveal-time controls above and content below still use raw input.
          await historical.click();
          await once(page, "option", false);
          await expect(page.locator("#hero")).toHaveAttribute("data-term", pastTerm);
          await expect(page.locator(".term-selector-trigger")).toBeFocused();
          expect(new URL(page.url()).searchParams.get("term")).toBe(pastTerm);

          const boardUrl = page.url();
          const content = page.locator(
            '#projects [data-active="true"]:not([inert]) .project-card-title-link',
          );
          await content.scrollIntoViewIfNeeded();
          const href = await content.getAttribute("href");
          expect(href).toContain(`term=${pastTerm}`);
          const destination = new URL(href!, page.url()).href;
          await revealThenActivate(page, content, input);
          await expect(page).toHaveURL(destination);
          await once(page, "content", true);
          await page.goBack();
          await expect(page).toHaveURL(boardUrl);
          await settled(page);
          await content.scrollIntoViewIfNeeded();
          await resetEvents(page);
          await inputAt(page, await point(content), input);
          await expect(page).toHaveURL(destination);
          await once(page, "content", false);
          expect(new URL(page.url()).searchParams.get("term")).toBe(pastTerm);
        });
      }
    }
  });
}

test("issue 117 content link keeps its original activation during reveal and Back/Forward", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1188, height: 761 });
  await observe(page, "dark");
  await ready(page, "dark", true);
  const content = page.locator(
    '#projects [data-active="true"]:not([inert]) .project-card-title-link',
  );
  await content.scrollIntoViewIfNeeded();
  await expect(content).toBeVisible();
  const href = await content.getAttribute("href");
  expect(href).toContain(`term=${currentTerm}`);
  await revealThenActivate(page, content, "mouse");
  await expect(page).toHaveURL(new URL(href!, "http://localhost:3002").href);
  await once(page, "content", true);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`term=${currentTerm}$`));
  await settled(page);
  await content.scrollIntoViewIfNeeded();
  await resetEvents(page);
  await inputAt(page, await point(content), "mouse");
  await once(page, "content", false);
  await expect(page).toHaveURL(new URL(href!, "http://localhost:3002").href);
  await page.goBack();
  await page.goForward();
  await expect(page).toHaveURL(new URL(href!, "http://localhost:3002").href);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(".brand-backdrop")).toHaveCount(1);
});

test("issue 117 keyboard and repeated toggles preserve focus without View Transition support", async ({
  page,
}) => {
  await page.setViewportSize({ width: 502, height: 761 });
  await observe(page, "light", true);
  await ready(page, "light", false);
  expect(await page.evaluate(() => typeof document.startViewTransition)).toBe("undefined");
  const toggle = page.locator(".public-theme-toggle");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.keyboard.press("Tab");
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeFocused();
  await settled(page);
  expect(new URL(page.url()).searchParams.get("term")).toBe(currentTerm);
});

test("issue 136 delayed route overlay clears after immediate Back so project links remain clickable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1188, height: 761 });
  await observe(page, "dark");
  await ready(page, "dark", true);
  const boardUrl = page.url();
  const content = page.locator(
    '#projects [data-active="true"]:not([inert]) .project-card-title-link',
  );
  await content.scrollIntoViewIfNeeded();
  await expect(content).toBeVisible();
  const href = await content.getAttribute("href");
  expect(href).toContain(`term=${currentTerm}`);
  const destination = new URL(href!, page.url());

  // Hold the project story fetch past the 150 ms overlay reveal threshold so
  // the portal loader mounts, then navigate Back immediately on arrival.
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${destination.pathname}*`, async (route) => {
    await held;
    await route.continue();
  });
  try {
    await revealThenActivate(page, content, "mouse");
    await expect(page.locator(".public-loader--portal")).toBeVisible();
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }

  await expect(page).toHaveURL(destination.href);
  await page.goBack();
  await expect(page).toHaveURL(boardUrl);
  await settled(page);
  await content.scrollIntoViewIfNeeded();
  await resetEvents(page);
  await inputAt(page, await point(content), "mouse");
  await expect(page).toHaveURL(destination.href);
  await once(page, "content", false);
  await expect(page.locator(".public-loader--portal")).toHaveCount(0);
});

test("mobile keyboard selection restores focus after a reduced-motion semester change", async ({
  page,
}) => {
  await page.setViewportSize({ width: 502, height: 761 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/?term=${currentTerm}#projects`);
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  const semester = page.locator(".term-selector-trigger");
  await semester.focus();
  await page.keyboard.press("ArrowDown");
  const listbox = page.getByRole("listbox", { name: "Semester", exact: true });
  await expect(listbox).toBeFocused();
  await page.keyboard.press("End");
  const historical = listbox
    .getByRole("group", { name: "AY 2025–26", exact: true })
    .getByRole("option", { name: "Second Semester Past term", exact: true });
  await expect(historical).toHaveAttribute("data-active", "true");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hero")).toHaveAttribute("data-term", pastTerm);
  await expect(page).toHaveURL(`/?term=${pastTerm}#projects`);
  await expect(semester).toBeFocused();
  await expect(semester).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(page.locator(".public-theme-toggle")).toBeFocused();
});
