import { expect, test, type Page } from "@playwright/test";

const active = (page: Page) => page.locator('#projectRail article[data-active="true"]');
test("focused disclosure buttons describe summary and public metadata with an accurate state", async ({
  page,
}) => {
  await ready(page);
  const toggle = active(page).locator(".project-card-disclosure");
  await toggle.focus();
  const summary = (await active(page).locator(".card-summary").innerText()).trim();
  await expect(toggle).toHaveAccessibleDescription(
    new RegExp(summary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  await expect(toggle).toHaveAccessibleDescription(/Amount.*Timeline.*Committee/);
  const title = (await active(page).locator(".card-title").innerText()).replace("↗", "").trim();
  await expect(toggle).toHaveAccessibleName(`${title}, details`);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: '#projectRail article[data-active="true"] .project-card-disclosure',
  });
  const { nodes } = await session.send("Accessibility.getPartialAXTree", { nodeId });
  expect(nodes[0].description?.value).toContain(summary);
  expect(nodes[0].role?.value).toBe("button");
  expect(nodes[0].properties?.find((property) => property.name === "expanded")?.value.value).toBe(
    false,
  );
  await session.detach();
  await hidden(page);
  const descriptions = await page
    .locator("#projectRail article:not([inert])")
    .evaluateAll((cards) =>
      cards.map((card) => ({
        name: card.querySelector(".project-card-disclosure")?.getAttribute("aria-label"),
        controls: (
          card.querySelector(".project-card-disclosure")?.getAttribute("aria-controls") ?? ""
        )
          .split(" ")
          .every((id) => !!document.getElementById(id)),
      })),
    );
  expect(descriptions.length).toBeGreaterThan(0);
  for (const card of descriptions) {
    expect(card.name).toMatch(/, details$/);
    expect(card.controls).toBe(true);
  }
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).not.toHaveAccessibleDescription(/Press Enter to show details/);
});
for (const width of [1440, 390]) {
  test(`Given ${width}px, the step uses real widths without horizontal scaling`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await ready(page);
    const samples = await page.evaluate(async () => {
      const rail = document.querySelector<HTMLElement>("#projectRail")!;
      const cards = [...rail.querySelectorAll<HTMLElement>("article")];
      const baseline = cards.map((card) => card.getBoundingClientRect().width);
      document.querySelector<HTMLButtonElement>("#nextBtn")!.click();
      const animationProperties = cards.flatMap((card) =>
        card
          .getAnimations()
          .map((a) =>
            (a.effect as KeyframeEffect).getKeyframes().map((frame) => Object.keys(frame)),
          ),
      );
      const frames: { widths: number[]; scales: number[] }[] = [];
      do {
        await new Promise(requestAnimationFrame);
        frames.push({
          widths: cards.map((card) => card.getBoundingClientRect().width),
          scales: cards.map((card) => new DOMMatrixReadOnly(getComputedStyle(card).transform).a),
        });
      } while (rail.dataset.moving === "true");
      return { baseline, frames, animationProperties };
    });
    for (const frame of samples.frames)
      expect(frame.scales.every((scale) => scale === 1)).toBe(true);
    const morphs = samples.animationProperties.filter((keys) =>
      keys.some((properties) => properties.includes("width")),
    );
    if (width === 1440) {
      expect(morphs).toHaveLength(2);
      expect(
        samples.frames.some((frame) =>
          frame.widths.some(
            (w, i) =>
              Math.abs(w - samples.baseline[i]) > 2 &&
              Math.abs(w - samples.frames.at(-1)!.widths[i]) > 2,
          ),
        ),
      ).toBe(true);
    } else expect(morphs).toHaveLength(0);
  });
}
async function ready(page: Page) {
  await page.goto("/#projects", { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelector("#projects")!.scrollIntoView({ behavior: "instant" });
  });
  await expect(page.locator(".project-showcase-track")).toHaveAttribute(
    "data-motion-ready",
    "true",
  );
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
}
async function hidden(page: Page) {
  await expect(active(page)).toHaveAttribute("data-details-open", "false");
  for (const selector of [".card-summary", ".card-details"]) {
    const content = active(page).locator(selector);
    if (await content.count()) {
      await expect(content).toHaveAttribute("aria-hidden", "true");
      await expect(content).toHaveAttribute("inert", "");
      await expect.poll(() => content.evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
    }
  }
}

for (const width of [1440, 390]) {
  test(`Given ${width}px, click toggles info and hover/focus leave it hidden`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await ready(page);
    await active(page).hover({ position: { x: 80, y: 110 } });
    await hidden(page);
    await active(page).locator(".project-card-disclosure").focus();
    await hidden(page);
    await active(page).click({ position: { x: 80, y: 110 } });
    await expect(active(page)).toHaveAttribute("data-details-open", "true");
    await expect(active(page).locator(".card-details")).toHaveAttribute("aria-hidden", "false");
    await expect(active(page).locator(".card-details")).not.toHaveAttribute("inert");
    await active(page).click({ position: { x: 80, y: 110 } });
    await hidden(page);
  });
}

test("Given card keyboard focus, Enter/Space toggle and Escape hides", async ({ page }) => {
  await ready(page);
  await active(page).locator(".project-card-disclosure").focus();
  await page.keyboard.press("Enter");
  await expect(active(page)).toHaveAttribute("data-details-open", "true");
  await page.keyboard.press("Space");
  await hidden(page);
  await page.keyboard.press("Space");
  await expect(active(page)).toHaveAttribute("data-details-open", "true");
  await page.keyboard.press("Escape");
  await hidden(page);
});

for (const action of ["button", "arrow", "wheel", "card", "swipe"]) {
  test(`Given open info, moving by ${action} selects with info hidden`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await ready(page);
    await active(page).click({ position: { x: 80, y: 110 } });
    if (action === "button") await page.locator("#nextBtn").click();
    if (action === "arrow") await page.keyboard.press("ArrowRight");
    if (action === "wheel")
      await page
        .locator("#projectRail")
        .evaluate((e) =>
          e.dispatchEvent(
            new WheelEvent("wheel", { deltaX: 150, bubbles: true, cancelable: true }),
          ),
        );
    if (action === "card")
      await page
        .locator('#projectRail article[data-project-index="1"]:not([inert])')
        .click({ position: { x: 80, y: 110 } });
    if (action === "swipe") {
      const b = await active(page).boundingBox();
      await page.mouse.move(b!.x + 280, b!.y + 100);
      await page.mouse.down();
      await page.mouse.move(b!.x + 40, b!.y + 100, { steps: 8 });
      await page.mouse.up();
    }
    await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
    await expect(page.locator("#projectRail")).toHaveAttribute("data-step", "1");
    await hidden(page);
  });
}

test("Given an active title link, click navigates without toggling info", async ({ page }) => {
  await ready(page);
  await page.evaluate(() => {
    window.sessionStorage.removeItem("carousel-title-state");
    document.addEventListener("click", () =>
      sessionStorage.setItem(
        "carousel-title-state",
        document.querySelector<HTMLElement>('#projectRail article[data-active="true"]')!.dataset
          .detailsOpen!,
      ),
    );
  });
  await active(page).locator(".project-card-title-link").click();
  await expect(page).toHaveURL(/\/projects\/project-basa/);
  expect(await page.evaluate(() => sessionStorage.getItem("carousel-title-state"))).toBe("false");
});

test("Given touch emulation, taps toggle and a swipe does not open info", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 1000 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await ready(page);
    await active(page).tap({ position: { x: 80, y: 110 } });
    await expect(active(page)).toHaveAttribute("data-details-open", "true");
    await active(page).tap({ position: { x: 80, y: 110 } });
    await hidden(page);
    const cdp = await context.newCDPSession(page),
      b = await active(page).boundingBox();
    const x = b!.x + 280,
      y = b!.y + 100;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x - i * 25, y }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
    await hidden(page);
  } finally {
    await context.close();
  }
});

test("Given a private story title, hover and focus never underline it", async ({ page }) => {
  await ready(page);
  await page.locator("#nextBtn").click();
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
  const text = active(page).locator(".project-card-title-text");
  const bounds = await text.boundingBox();
  await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  await active(page).locator(".project-card-disclosure").focus();
  await expect
    .poll(() => text.evaluate((e) => getComputedStyle(e).textDecorationColor))
    .toBe("rgba(0, 0, 0, 0)");
});

for (const width of [1440, 390])
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`Given ${width}px and ${reducedMotion}, every title keeps its target line count through a full cycle`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion });
      await ready(page);
      const steps = await page.evaluate(async () => {
        const rail = document.querySelector<HTMLElement>("#projectRail")!;
        const cards = [...rail.querySelectorAll<HTMLElement>("article")];
        const titles = cards.map((card) => card.querySelector<HTMLElement>(".card-title")!);
        const layers = cards.flatMap((card) => [
          ...card.querySelectorAll<HTMLElement>(".card-title-layer, .card-details"),
        ]);
        const lines = () =>
          titles.map((title) =>
            Math.round(
              title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight),
            ),
          );
        const count = new Set(cards.map((card) => card.dataset.projectIndex)).size;
        const results = [];
        for (let step = 0; step < count; step++) {
          const beforeLines = lines();
          const beforeWidths = cards.map((card) => card.getBoundingClientRect().width);
          document.querySelector<HTMLButtonElement>("#nextBtn")!.click();
          const growing = cards.map(
            (card, i) => parseFloat(card.style.width) > beforeWidths[i] + 1,
          );
          const pins = layers.map((layer) => layer.style.width);
          const targetTitleWidths = titles.map(
            (title) => title.parentElement!.getBoundingClientRect().width,
          );
          const frames = [lines()];
          let pinsStable = true;
          do {
            await new Promise(requestAnimationFrame);
            frames.push(lines());
            if (rail.dataset.moving === "true")
              pinsStable &&= layers.every((layer, i) => layer.style.width === pins[i]);
          } while (rail.dataset.moving === "true");
          results.push({
            beforeLines,
            growing,
            frames,
            pinsStable,
            pinnedLayers: pins.filter(Boolean).length,
            targetTitleWidths,
            restingTitleWidths: titles.map(
              (title) => title.parentElement!.getBoundingClientRect().width,
            ),
            released: layers.every((layer) => layer.style.width === ""),
          });
        }
        return results;
      });
      for (const step of steps) {
        expect(step.frames.length).toBeGreaterThan(1);
        for (const frame of step.frames) {
          expect(frame).toEqual(step.frames.at(-1));
          for (let i = 0; i < frame.length; i++)
            if (step.growing[i]) expect(frame[i]).toBeLessThanOrEqual(step.beforeLines[i]);
        }
        expect(step.pinsStable).toBe(true);
        expect(step.released).toBe(true);
        for (let i = 0; i < step.targetTitleWidths.length; i++)
          expect(Math.abs(step.targetTitleWidths[i] - step.restingTitleWidths[i])).toBeLessThan(
            0.1,
          );
        if (width === 1440) expect(step.pinnedLayers).toBeGreaterThanOrEqual(2);
      }
    });
  }

test("Given a mid-step retarget, title layers take the new target once and release at settle", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page);
  const segments = await page.evaluate(async () => {
    const rail = document.querySelector<HTMLElement>("#projectRail")!;
    const titles = [...rail.querySelectorAll<HTMLElement>("article .card-title")];
    const lines = () =>
      titles.map((title) =>
        Math.round(
          title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight),
        ),
      );
    const results: { frames: number[][]; targetLines: number[] }[] = [];
    const targets: number[][] = [];
    for (const input of ["#nextBtn", "#nextBtn", "#prevBtn", "#prevBtn"]) {
      document.querySelector<HTMLButtonElement>(input)!.click();
      while (rail.dataset.moving === "true") await new Promise(requestAnimationFrame);
      targets.push(lines());
    }
    for (const [input, duration] of [
      ["#nextBtn", 100],
      ["#nextBtn", 100],
      ["#prevBtn", 1100],
    ] as const) {
      document.querySelector<HTMLButtonElement>(input)!.click();
      const targetLines = targets[results.length];
      const frames = [lines()];
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        frames.push(lines());
      } while (rail.dataset.moving === "true" && performance.now() - start < duration);
      results.push({ frames, targetLines });
    }
    return results;
  });
  for (const { frames, targetLines } of segments) {
    expect(frames.length).toBeGreaterThan(1);
    expect(targetLines.every((count) => Number.isInteger(count) && count > 0)).toBe(true);
    for (const frame of frames) expect(frame).toEqual(targetLines);
  }
  await expect(page.locator('#projectRail .card-title-layer[style*="width"]')).toHaveCount(0);
});

test("Given a drag that interrupts a step, old text pins release before the drag and repin on release", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page);
  const result = await page.evaluate(async () => {
    const rail = document.querySelector<HTMLElement>("#projectRail")!;
    const pins = () =>
      [...rail.querySelectorAll<HTMLElement>(".card-title-layer, .card-details")].filter(
        (layer) => layer.style.width,
      ).length;
    document.querySelector<HTMLButtonElement>("#nextBtn")!.click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const duringStep = pins();
    const pointer = (type: string, x: number) =>
      rail.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 21,
          button: 0,
          clientX: x,
          clientY: 100,
        }),
      );
    pointer("pointerdown", 300);
    pointer("pointermove", 275);
    const duringDrag = pins();
    pointer("pointercancel", 275);
    const afterRelease = pins();
    while (rail.dataset.moving === "true") await new Promise(requestAnimationFrame);
    return { duringStep, duringDrag, afterRelease, settled: pins() };
  });
  expect(result.duringStep).toBeGreaterThanOrEqual(2);
  expect(result.duringDrag).toBe(0);
  expect(result.afterRelease).toBeGreaterThanOrEqual(2);
  expect(result.settled).toBe(0);
});

test("Given moving pinned layers, resize and carousel disposal release their widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page);
  await page.locator("#nextBtn").evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('#projectRail .card-title-layer[style*="width"]')).not.toHaveCount(0);
  await page.setViewportSize({ width: 1000, height: 1000 });
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
  await expect(page.locator('#projectRail .card-title-layer[style*="width"]')).toHaveCount(0);
  await page.locator("#nextBtn").evaluate((button: HTMLButtonElement) => button.click());
  const pinned = await page
    .locator('#projectRail .card-title-layer[style*="width"]')
    .first()
    .elementHandle();
  expect(pinned).not.toBeNull();
  await page.locator('.filter-btn[data-filter="completed"]').click();
  await expect.poll(() => pinned!.evaluate((layer) => layer.style.width)).toBe("");
});
