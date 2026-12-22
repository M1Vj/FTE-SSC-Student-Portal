import { expect, test, type Page } from "@playwright/test";

async function ready(page: Page) {
  await page.goto("/?term=ay-2026-2027-first-semester#projects");
  await page.evaluate(async () => {
    await document.fonts.ready;
    document
      .querySelector("#projectRail")
      ?.scrollIntoView({ behavior: "instant", block: "center" });
    await Promise.all(
      Array.from(document.querySelectorAll<HTMLImageElement>("#projectRail img"))
        .filter((image) => image.complete)
        .map((image) => image.decode().catch(() => undefined)),
    );
  });
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
  await expect(page.locator(".project-showcase-track")).toHaveAttribute(
    "data-motion-ready",
    "true",
  );
}

for (const width of [320, 390, 834, 1440]) {
  test(`Given ${width}px, pinning height preserves the natural info-open envelope`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await ready(page);
    const geometry = await page.evaluate(() => {
      const track = document.querySelector<HTMLElement>(".project-showcase-track")!;
      const elements = Array.from(track.querySelectorAll<HTMLElement>("article"));
      const active = track.querySelector<HTMLElement>('article[data-active="true"]')!;
      active.click();
      const pinned = elements.map((e) => e.getBoundingClientRect().height);
      const height = track.style.getPropertyValue("--project-card-height");
      track.style.removeProperty("--project-card-height");
      track.removeAttribute("data-motion-ready");
      const natural = elements.map((e) => e.getBoundingClientRect().height);
      track.style.setProperty("--project-card-height", height);
      track.dataset.motionReady = "true";
      return { pinned, natural };
    });
    expect(geometry.pinned.every((height) => height === Math.max(...geometry.natural))).toBe(true);
    if (width === 320) expect(geometry.pinned[0]).toBeCloseTo(536.95, 1);
    if (width === 390) expect(geometry.pinned[0]).toBeCloseTo(450.05, 1);
  });

  test(`Given ${width}px, Next preserves every card height in every frame`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await ready(page);
    const samples = await page.evaluate(async () => {
      const rail = document.querySelector<HTMLElement>("#projectRail")!;
      const cards = Array.from(rail.querySelectorAll<HTMLElement>("article"));
      const baseline = cards.map((card) => card.offsetHeight);
      const frames: number[][] = [];
      document.querySelector<HTMLButtonElement>("#nextBtn")!.click();
      await new Promise<void>((resolve) => {
        const tick = () => {
          frames.push(cards.map((card) => card.offsetHeight));
          if (rail.dataset.moving === "true") requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      return { baseline, frames };
    });
    expect(samples.frames.length).toBeGreaterThan(5);
    for (const frame of samples.frames) expect(frame).toEqual(samples.baseline);
    expect(new Set(samples.baseline).size).toBe(1);
  });
}

test("Given an active project, only title hover and title keyboard focus show the event underline", async ({
  page,
}) => {
  // P25 reference: the home page event card directly above the project rail.
  const decoration = (element: Element) => {
    const s = getComputedStyle(element);
    return {
      line: s.textDecorationLine,
      thickness: s.textDecorationThickness,
      offsetEm:
        Math.round((parseFloat(s.textUnderlineOffset) / parseFloat(s.fontSize)) * 100) / 100,
      transition: s.transition,
      visible: s.textDecorationColor === s.color,
    };
  };
  await page.goto("/");
  await ready(page);
  const event = page.locator(".event-hero-story").first();
  await expect(event).toBeVisible();
  await event.scrollIntoViewIfNeeded();
  await page.keyboard.press("Tab");
  await event.focus();
  await expect(event).toBeFocused();
  await expect.poll(() => event.evaluate(decoration)).toMatchObject({ visible: true });
  const reference = await event.evaluate(decoration);
  const card = page.locator('#projectRail article[data-active="true"]');
  const title = card
    .locator(".project-card-title-link > span:first-child, .project-card-title-text")
    .first();
  await card.evaluate((element) =>
    element.scrollIntoView({ behavior: "instant", block: "center" }),
  );
  await card.hover();
  await expect.poll(() => title.evaluate(decoration)).toMatchObject({ visible: false });
  await title.hover();
  await expect.poll(() => title.evaluate(decoration)).toEqual(reference);
  await page.mouse.move(0, 0);
  await page.keyboard.press("Tab");
  await card.locator(".project-card-disclosure").focus();
  await expect(card.locator(".project-card-disclosure")).toBeFocused();
  await expect.poll(() => title.evaluate(decoration)).toMatchObject({ visible: false });
  await card.locator(".project-card-title-link").focus();
  await expect.poll(() => title.evaluate(decoration)).toEqual(reference);
});

for (const theme of ["light", "dark"]) {
  test(`Given no portrait in ${theme}, initials remain centred opening and closing`, async ({
    page,
  }) => {
    await page.addInitScript((theme) => localStorage.setItem("fte-ssc-theme", theme), theme);
    // Exercise the component's real missing-image fallback without changing fixture data.
    await page.route("**/mock/officers/**", (route) => route.abort());
    await page.goto("/#officers");
    const source = page.locator("#officersRail .officer-card[data-index='0']");
    await source.evaluate((card) => card.scrollIntoView({ behavior: "instant", block: "center" }));
    await expect(source.locator(".officer-initials")).toBeVisible();
    const samples = await page.evaluate(async () => {
      const frames: { phase: string; dx: number; dy: number }[] = [];
      const dialog = document.querySelector<HTMLDialogElement>("#profileDialog")!;
      const sample = () => {
        const photo = dialog.querySelector<HTMLElement>(".officer-morph-photo");
        const initials = photo?.querySelector<HTMLElement>(".officer-initials");
        if (!photo || !initials) return;
        const range = document.createRange();
        range.selectNodeContents(initials);
        const text = range.getBoundingClientRect(),
          bounds = photo.getBoundingClientRect();
        const clip = getComputedStyle(photo)
          .clipPath.match(/inset\(([^)]*)\)/)?.[1]
          .split(" round ")[0]
          .split(" ")
          .map(parseFloat) ?? [0, 0, 0, 0];
        const scale = bounds.width / photo.offsetWidth;
        const [top, right = top, bottom = top, left = right] = clip;
        frames.push({
          phase: dialog.dataset.morphPhase!,
          dx:
            text.x + text.width / 2 - (bounds.x + bounds.width / 2 + ((left - right) * scale) / 2),
          dy:
            text.y +
            text.height / 2 -
            (bounds.y + bounds.height / 2 + ((top - bottom) * scale) / 2),
        });
      };
      document
        .querySelector<HTMLButtonElement>(
          "#officersRail .officer-card[data-index='0'] .officer-name-link",
        )!
        .click();
      await new Promise<void>((resolve) => {
        const tick = () => {
          sample();
          if (dialog.dataset.morphPhase === "opening") requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      document.querySelector<HTMLButtonElement>("#dialogClose")!.click();
      await new Promise<void>((resolve) => {
        const tick = () => {
          sample();
          if (dialog.open) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      return frames;
    });
    for (const phase of ["opening", "closing"]) {
      const frames = samples.filter((sample) => sample.phase === phase);
      expect(frames.length).toBeGreaterThan(5);
      for (const frame of frames) {
        expect(Math.abs(frame.dx)).toBeLessThanOrEqual(2);
        expect(Math.abs(frame.dy)).toBeLessThanOrEqual(2);
      }
    }
  });
}
