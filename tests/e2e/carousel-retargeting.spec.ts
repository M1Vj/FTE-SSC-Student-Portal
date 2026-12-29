import { expect, test, type Page } from "@playwright/test";

async function ready(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto("/#projects", { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelector("#projects")!.scrollIntoView({ behavior: "instant" });
  });
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
}

for (const width of [1440, 390]) {
  test(`Given ${width}px, each rapid click retargets immediately and ends six projects ahead`, async ({
    page,
  }) => {
    await ready(page, width);
    const result = await page.evaluate(async () => {
      const rail = document.querySelector<HTMLElement>("#projectRail")!;
      const track = rail.querySelector<HTMLElement>(".project-showcase-track")!;
      const button = document.querySelector<HTMLButtonElement>("#nextBtn")!;
      const selections: string[] = [];
      const x = () => new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
      const frames: number[] = [];
      let sampling = true;
      const sample = () => {
        if (rail.dataset.moving === "true") frames.push(x());
        if (sampling) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
      const start = x();
      button.click();
      selections.push(
        rail.querySelector<HTMLElement>("article[data-active='true']")!.dataset.projectIndex!,
      );
      await new Promise(requestAnimationFrame);
      const first = x();
      for (let i = 1; i < 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        button.click();
        selections.push(
          rail.querySelector<HTMLElement>("article[data-active='true']")!.dataset.projectIndex!,
        );
      }
      const last = performance.now();
      while (rail.dataset.moving === "true") await new Promise(requestAnimationFrame);
      sampling = false;
      return {
        selections,
        frames,
        start,
        first,
        elapsed: performance.now() - last,
        step: rail.dataset.step,
      };
    });
    expect(result.selections).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(result.first).toBeLessThan(result.start);
    expect(result.elapsed).toBeLessThanOrEqual(1050);
    expect(result.step).toBe("6");
    for (let i = 1; i < result.frames.length; i++)
      expect(result.frames[i]).toBeLessThanOrEqual(result.frames[i - 1] + 0.1);
    await expect(page.locator("[data-project-status]")).toHaveText("Project 7 of 8");
  });
}

test("Given Next six times then Prev three times, motion reverses from the rendered position", async ({
  page,
}) => {
  await ready(page);
  const result = await page.evaluate(async () => {
    const rail = document.querySelector<HTMLElement>("#projectRail")!;
    const track = rail.firstElementChild!;
    for (let i = 0; i < 6; i++) {
      document.querySelector<HTMLButtonElement>("#nextBtn")!.click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const before = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
    document.querySelector<HTMLButtonElement>("#prevBtn")!.click();
    const after = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
    for (let i = 0; i < 2; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      document.querySelector<HTMLButtonElement>("#prevBtn")!.click();
    }
    while (rail.dataset.moving === "true") await new Promise(requestAnimationFrame);
    return { before, after, step: rail.dataset.step };
  });
  expect(Math.abs(result.after - result.before)).toBeLessThan(5);
  expect(result.step).toBe("3");
});

test("Given reduced motion, retargeted steps settle within 200 ms", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ready(page);
  const elapsed = await page.evaluate(async () => {
    const rail = document.querySelector<HTMLElement>("#projectRail")!;
    const start = performance.now();
    document.querySelector<HTMLButtonElement>("#nextBtn")!.click();
    while (rail.dataset.moving === "true") await new Promise(requestAnimationFrame);
    return performance.now() - start;
  });
  expect(elapsed).toBeLessThanOrEqual(200);
});

test("Given settled motion, the carousel requests no animation frames during two seconds idle", async ({
  page,
}) => {
  await ready(page);
  await page.locator("#nextBtn").click();
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
  const count = await page.evaluate(async () => {
    const native = requestAnimationFrame;
    let count = 0;
    window.requestAnimationFrame = (callback) => {
      if (new Error().stack?.includes("project-carousel-motion")) count++;
      return native(callback);
    };
    await new Promise((resolve) => setTimeout(resolve, 2000));
    window.requestAnimationFrame = native;
    return count;
  });
  expect(count).toBe(0);
});

test("Given focus on a control, arrows advance; given search focus, arrows edit text", async ({
  page,
}) => {
  await ready(page);
  await page.locator("#nextBtn").focus();
  await expect(page.locator("#nextBtn")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#projectRail")).toHaveAttribute("data-step", "1");
  await page.locator("#searchInput").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#projectRail")).toHaveAttribute("data-step", "1");
});

test("Given a drag, the track follows 1:1, cancels safely, and suppresses the release click", async ({
  page,
}) => {
  await ready(page, 390);
  const result = await page.locator("#projectRail").evaluate(async (rail) => {
    const track = rail.firstElementChild!;
    const x = () => new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
    const start = x();
    const pointer = (type: string, clientX: number, clientY: number) =>
      rail.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 9,
          button: 0,
          clientX,
          clientY,
        }),
      );
    pointer("pointerdown", 280, 100);
    pointer("pointermove", 230, 100);
    await new Promise(requestAnimationFrame);
    const first = x();
    pointer("pointermove", 180, 100);
    await new Promise(requestAnimationFrame);
    const second = x();
    pointer("pointercancel", 180, 100);
    const releaseClickAllowed = rail
      .querySelector("article[data-active='true'] a")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    return { start, first, second, releaseClickAllowed };
  });
  expect(result.first - result.start).toBeCloseTo(-50, 1);
  expect(result.second - result.first).toBeCloseTo(-50, 1);
  expect(result.releaseClickAllowed).toBe(false);
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
  await expect(page.locator("#projectRail")).toHaveAttribute("data-step", "0");
});

test("Given native phone swipes, horizontal intent advances and vertical intent scrolls the page", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 1000 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await ready(page, 390);
    const cdp = await context.newCDPSession(page);
    const rail = page.locator("#projectRail");
    const swipe = async (dx: number, dy: number) => {
      const bounds = await rail.boundingBox();
      const x = 280,
        y = bounds!.y + 100;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }],
        });
        await page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await swipe(-200, 0);
    await expect(rail).toHaveAttribute("data-step", "1");
    await expect(rail).toHaveAttribute("data-moving", "false");
    const before = await page.evaluate(() => scrollY);
    await swipe(0, -160);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 50);
    await expect(rail).toHaveAttribute("data-step", "1");
    await expect(page).toHaveURL(/\/#projects$/);
  } finally {
    await context.close();
  }
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`Given ${reducedMotion} and work earlier in a frame, fresh and retargeted clicks move on that frame`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await ready(page);
    const results = await page.evaluate(async () => {
      const track = document.querySelector<HTMLElement>(".project-showcase-track")!;
      const rail = document.querySelector<HTMLElement>("#projectRail")!;
      const button = document.querySelector<HTMLButtonElement>("#nextBtn")!;
      const x = () => new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
      const results: {
        before: number;
        first: number;
        elapsed: number | null;
        shared: boolean;
        animatedCards: number;
      }[] = [];
      for (let click = 0; click < 2; click++) {
        const result = await new Promise<(typeof results)[number]>((resolve) => {
          let before = 0;
          requestAnimationFrame(() => {
            before = x();
            // Simulate input arriving after earlier callbacks used part of this frame.
            const until = performance.now() + 4;
            while (performance.now() < until) {
              /* Test-only main-thread work. */
            }
            button.click();
          });
          requestAnimationFrame(() => {
            const animation = track.getAnimations().find((a) => a.constructor === Animation);
            const cards = [...rail.querySelectorAll<HTMLElement>("article")].flatMap((card) =>
              card.getAnimations().filter((a) => a.constructor === Animation),
            );
            resolve({
              before,
              first: x(),
              elapsed: animation ? Number(animation.currentTime) : null,
              shared: cards.every((card) => card.startTime === animation?.startTime),
              animatedCards: cards.length,
            });
          });
        });
        results.push(result);
      }
      while (rail.dataset.moving === "true") await new Promise(requestAnimationFrame);
      return results;
    });
    for (const result of results) {
      expect(result.first).toBeLessThan(result.before);
      if (reducedMotion === "reduce") {
        expect(result.elapsed).toBeNull();
        expect(result.animatedCards).toBe(0);
      } else {
        expect(result.elapsed).toBeGreaterThan(0);
        expect(result.shared).toBe(true);
        expect(result.animatedCards).toBeGreaterThan(0);
      }
    }
    await expect(page.locator("#projectRail")).toHaveAttribute("data-step", "2");
  });
}
