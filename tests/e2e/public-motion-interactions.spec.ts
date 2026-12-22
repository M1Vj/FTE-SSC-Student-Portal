import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import ts from "typescript";
import AxeBuilder from "@axe-core/playwright";

const shotDir = "tmp/admin-loop/shots-PUBM";
test("P1 ambient render budget and offscreen/hidden/reduced pause", async ({ page, isMobile }) => {
  test.skip(isMobile, "Ambient canvas runs only on fine-pointer desktop devices");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const native = CanvasRenderingContext2D.prototype.fillRect;
    const counts = { draws: 0 };
    Object.defineProperty(window, "pubmDraws", { value: counts });
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
      if (
        this.canvas.id === "fluid-bg" &&
        this.globalCompositeOperation === "source-over" &&
        x === 0 &&
        y === 0 &&
        w === this.canvas.width &&
        h === this.canvas.height
      )
        counts.draws++;
      native.call(this, x, y, w, h);
    };
  });
  await ready(page);
  if (!process.env.CI && process.env.PUBM_OLD_FLUID === "true") {
    const original = readFileSync(
      process.env.PUBM_ORIGINAL_FLUID ?? "tmp/admin-loop/baselines/fluid-background.tsx",
      "utf8",
    );
    const body = original
      .slice(
        original.indexOf("    const canvas = canvasRef.current;"),
        original.lastIndexOf("  }, []);"),
      )
      .replace(
        "const canvas = canvasRef.current;",
        'const canvas = document.getElementById("fluid-bg") as HTMLCanvasElement;',
      );
    await page.locator("#fluid-bg").evaluate((c) => c.remove());
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      const c = document.createElement("canvas");
      c.id = "fluid-bg";
      Object.assign(c.style, {
        position: "fixed",
        inset: "0",
        width: "100vw",
        height: "100vh",
        opacity: "0",
        pointerEvents: "none",
      });
      document.body.append(c);
    });
    const script = ts.transpileModule(`(()=>{${body}})()`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    await page.addScriptTag({ content: script });
  }
  const sample = () =>
    page.evaluate(async () => {
      const count = () =>
        (window as typeof window & { pubmDraws: { draws: number } }).pubmDraws.draws;
      const before = count(),
        start = performance.now();
      for (let i = 0; i < 30; i++) await new Promise(requestAnimationFrame);
      return { draws: count() - before, elapsed: performance.now() - start };
    });
  expect((await sample()).draws).toBe(0);
  await page.mouse.move(1200, 820);
  const active = await sample();
  expect(active.draws).toBeGreaterThan(0);
  expect(active.draws).toBeLessThanOrEqual(Math.ceil(active.elapsed / (1000 / 30)) + 1);
  await page.locator("#nextBtn").evaluate((button: HTMLButtonElement) => button.click());
  const inputBudget = await page.evaluate(async () => {
    const counts = (window as typeof window & { pubmDraws: { draws: number } }).pubmDraws;
    const before = counts.draws;
    for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame);
    return counts.draws - before;
  });
  expect(inputBudget).toBe(0);
  // Control input cancels ambient motion; only new pointer input may restart it.
  expect((await sample()).draws).toBe(0);
  await page.locator("#fluid-bg").evaluate((c) => {
    (c as HTMLElement).style.transform = "translateY(200vh)";
  });
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  });
  expect((await sample()).draws).toBe(0);
  await page.locator("#fluid-bg").evaluate((c) => {
    (c as HTMLElement).style.transform = "";
  });
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect((await sample()).draws).toBe(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  });
  expect((await sample()).draws).toBe(0);
});
async function settled(page: Page) {
  await page.waitForFunction(
    () => document.querySelector("#projectRail")?.getAttribute("data-moving") !== "true",
  );
}
async function ready(page: Page, route = "/") {
  await page.goto(route, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
}
test("P2 infinite steps preserve direction, doubles, wheel and swipe", async ({ page }) => {
  test.setTimeout(120_000);
  await ready(page);
  const rail = page.locator("#projectRail");
  await rail.scrollIntoViewIfNeeded();
  const count = await rail.locator('article:not([aria-hidden="true"])').count();
  expect(count).toBeGreaterThan(1);
  const initial = Number(await rail.getAttribute("data-step"));
  for (const direction of [1, -1]) {
    for (let i = 0; i < 3 * count + 2; i++) {
      const previous = Number(await rail.getAttribute("data-step"));
      await page
        .getByRole("button", {
          name: direction === 1 ? "Next project" : "Previous project",
          exact: true,
        })
        .evaluate((b: HTMLButtonElement) => b.click());
      await expect(rail).toHaveAttribute("data-step", String(previous + direction));
      const travel = await rail.locator(".project-showcase-track").evaluate((t) => {
        const transition = t
          .getAnimations()
          .find((a) => a instanceof CSSTransition && a.transitionProperty === "transform");
        const frames = (transition?.effect as KeyframeEffect | null)?.getKeyframes();
        return frames ? frames.map((f) => new DOMMatrix(String(f.transform)).m41) : [];
      });
      if (travel.length) expect((travel.at(-1)! - travel[0]) * direction).toBeLessThan(0);
      await settled(page);
      const state = await rail.evaluate((r) => ({
        step: r.getAttribute("data-step"),
        liveCount: r.querySelectorAll('article:not([aria-hidden="true"])').length,
        totalCount: r.querySelectorAll("article").length,
        moving: r.getAttribute("data-moving"),
        active: r.querySelector('[data-active="true"]')?.getAttribute("data-project-index"),
      }));
      await expect(
        rail.locator('article[data-active="true"]'),
        JSON.stringify({ initialCount: count, direction, i, previous, state }),
      ).toHaveAttribute(
        "data-project-index",
        String((((previous + direction) % count) + count) % count),
      );
    }
  }
  expect(Number(await rail.getAttribute("data-step"))).toBe(initial);
  await page.locator("#nextBtn").evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(rail).toHaveAttribute("data-step", String(initial + 2));
  await settled(page);
  await rail.dispatchEvent("wheel", { deltaX: 100, deltaY: 0, deltaMode: 0 });
  await expect(rail).toHaveAttribute("data-step", String(initial + 3));
  await settled(page);
  await rail.dispatchEvent("pointerdown", {
    pointerId: 42,
    pointerType: "touch",
    button: 0,
    clientX: 240,
    clientY: 200,
  });
  await rail.dispatchEvent("pointermove", {
    pointerId: 42,
    pointerType: "touch",
    clientX: 100,
    clientY: 204,
  });
  await rail.dispatchEvent("pointerup", {
    pointerId: 42,
    pointerType: "touch",
    clientX: 100,
    clientY: 204,
  });
  await expect(rail).toHaveAttribute("data-step", String(initial + 4));
  await settled(page);
  expect(await rail.locator('article[aria-hidden="true"]:not([inert])').count()).toBe(0);
  expect(await rail.locator('article[aria-hidden="true"][tabindex="0"]').count()).toBe(0);
  await expect(page.locator("[data-project-status]")).toHaveText(
    `Project ${((initial + 4) % count) + 1} of ${count}`,
  );
});

test("P3 natural full-width copy and top-right metadata do not overlap", async ({ page }, info) => {
  await ready(page);
  for (const width of [1440, 1024, 834, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.locator("#projectRail").scrollIntoViewIfNeeded();
    await page.locator('#projectRail article[data-active="true"]').evaluate((c: HTMLElement) => {
      if (c.dataset.detailsOpen !== "true") c.click();
    });
    await settled(page);
    const boxes = await page.locator('#projectRail article[data-active="true"]').evaluate((c) => {
      const title = c.querySelector<HTMLElement>(".card-title-layer")!;
      const meta = c.querySelector<HTMLElement>(".card-details")!;
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
      };
      return {
        card: box(c),
        title: box(title),
        meta: box(meta),
        right: c.getBoundingClientRect().right - title.getBoundingClientRect().right,
      };
    });
    expect(boxes.right).toBeLessThanOrEqual(24);
    expect(boxes.title.width).toBeGreaterThan(boxes.card.width - 50);
    expect(boxes.title.top).toBeGreaterThanOrEqual(boxes.meta.bottom);
    expect(boxes.meta.right).toBeLessThanOrEqual(boxes.card.right);
    mkdirSync(shotDir, { recursive: true });
    await page
      .locator("#projects")
      .screenshot({ path: `${shotDir}/${info.project.name}-layout-${width}.png` });
  }
});

test("P4 every visible card resolves its own hit target during and after motion", async ({
  page,
}) => {
  await ready(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const rail = page.locator("#projectRail");
  await rail.scrollIntoViewIfNeeded();
  for (let cycle = 0; cycle < 4; cycle++) {
    const candidates = await rail.evaluate((r) => {
      const viewport = r.getBoundingClientRect();
      return [...r.querySelectorAll<HTMLElement>("article")].flatMap((c) => {
        const b = c.getBoundingClientRect();
        const x = b.left + b.width / 2,
          y = b.top + b.height / 2;
        if (x < viewport.left || x > viewport.right || y < 0 || y > innerHeight) return [];
        const hit = document.elementFromPoint(x, y)?.closest("article");
        return [
          {
            index: Number(c.dataset.projectIndex),
            active: c.dataset.active === "true",
            own: hit === c,
            x,
            y,
          },
        ];
      });
    });
    expect(candidates.length).toBeGreaterThan(1);
    expect(candidates.every((c) => c.own)).toBe(true);
    const next = candidates.find((c) => !c.active)!;
    const beforeStep = Number(await rail.getAttribute("data-step"));
    const count = await rail.locator('article:not([aria-hidden="true"])').count();
    const currentIndex = ((beforeStep % count) + count) % count;
    const forward = (((next.index - currentIndex) % count) + count) % count;
    const shortest = forward > count / 2 ? forward - count : forward;
    await page.mouse.click(next.x, next.y);
    await settled(page);
    await expect(rail).toHaveAttribute("data-step", String(beforeStep + shortest));
    await expect(rail.locator('article[data-active="true"]')).toHaveAttribute(
      "data-project-index",
      String(next.index),
    );
    await rail.locator('article[data-active="true"]').evaluate((c: HTMLElement) => c.click());
    await expect(rail.locator('article[data-active="true"]')).toHaveAttribute(
      "data-details-open",
      "true",
    );
    await page.locator("#nextBtn").evaluate((b: HTMLButtonElement) => b.click());
    // Sample while the track is still moving, then immediately once it settles.
    const hits = await rail.evaluate(async (r) => {
      const outcomes: boolean[] = [];
      for (let i = 0; i < 10; i++) {
        await new Promise(requestAnimationFrame);
        const v = r.getBoundingClientRect();
        for (const c of r.querySelectorAll<HTMLElement>("article")) {
          const b = c.getBoundingClientRect(),
            x = b.left + b.width / 2,
            y = b.top + b.height / 2;
          if (x > v.left && x < v.right && y > 0 && y < innerHeight)
            outcomes.push(document.elementFromPoint(x, y)?.closest("article") === c);
        }
      }
      return outcomes;
    });
    expect(hits.every(Boolean)).toBe(true);
    await settled(page);
  }
});

async function freezeMotion(page: Page) {
  await page.evaluate(() => {
    const native = Element.prototype.animate;
    Element.prototype.animate = function (...args: Parameters<Element["animate"]>) {
      const a = native.apply(this, args);
      a.pause();
      a.currentTime = 0;
      return a;
    };
  });
}
async function frames(page: Page, selector: string, prefix: string) {
  mkdirSync(shotDir, { recursive: true });
  for (let i = 0; i < 6; i++) {
    await page.locator(selector).evaluate((d, i) => {
      for (const a of d.getAnimations({ subtree: true })) {
        const duration = Number(a.effect?.getTiming().duration) || 340;
        a.currentTime = (duration * i) / 5;
      }
    }, i);
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    await page.screenshot({ path: `${shotDir}/${prefix}-${i}.png` });
  }
}
async function finishAnimations(page: Page, selector: string) {
  await page.locator(selector).evaluate((d) => {
    for (const a of d.getAnimations({ subtree: true })) a.finish();
  });
}

for (const kind of ["feedback", "admin"] as const) {
  test(`P5 ${kind} FLIP starts at trigger, same duration, interrupted reverse, focus and Escape`, async ({
    page,
  }, info) => {
    await ready(page);
    if (kind === "admin" && info.project.name !== "chromium")
      await page.getByRole("button", { name: "Menu", exact: true }).click();
    const trigger =
      kind === "feedback"
        ? page.locator('[data-id="feedbackFab"]')
        : page.locator(".public-admin-login-trigger:visible").first();
    const selector =
      kind === "feedback" ? "#public-feedback-dialog" : "dialog.public-admin-login-dialog[open]";
    await trigger.focus();
    const from = await trigger.boundingBox();
    expect(from).not.toBeNull();
    await freezeMotion(page);
    await trigger.evaluate((b: HTMLButtonElement) => b.click());
    const dialog = page.locator(selector);
    const start = await dialog.boundingBox();
    expect(start).not.toBeNull();
    const phone = (page.viewportSize()?.width ?? 0) <= 640;
    const expectedOrigin = phone
      ? await dialog.evaluate((node, trigger) => {
          const animation = node.getAnimations()[0];
          const time = animation.currentTime;
          animation.currentTime = Number(animation.effect!.getTiming().duration);
          const final = node.getBoundingClientRect();
          animation.currentTime = time;
          return {
            x: final.x,
            y: final.y + Math.max(24, trigger.y - final.y),
            width: final.width * 0.96,
            height: final.height * 0.96,
          };
        }, from!)
      : from!;
    for (const key of ["x", "y", "width", "height"] as const)
      expect(Math.abs(start![key] - expectedOrigin[key])).toBeLessThanOrEqual(2);
    const opening = await dialog.evaluate((d) =>
      d.getAnimations().map((a) => Number(a.effect?.getTiming().duration)),
    );
    expect(opening).toContain(340);
    expect(
      await dialog
        .locator(":scope > :first-child")
        .evaluate((c) => Number(getComputedStyle(c).opacity)),
    ).toBe(0);
    await frames(page, selector, `${info.project.name}-${kind}-open`);
    await finishAnimations(page, selector);
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    expect(
      await dialog
        .locator(":scope > :first-child")
        .evaluate((c) => Number(getComputedStyle(c).opacity)),
    ).toBeGreaterThanOrEqual(0.9);
    const focusables = dialog.locator(
      "button:not([disabled]),input:not([disabled]):visible,select,textarea,a[href]",
    );
    await focusables.last().focus();
    await page.keyboard.press("Tab");
    await expect(focusables.first()).toBeFocused();
    await page.keyboard.press("Escape");
    const closing = await dialog.evaluate((d) =>
      d.getAnimations().map((a) => Number(a.effect?.getTiming().duration)),
    );
    expect(closing).toContain(340);
    await frames(page, selector, `${info.project.name}-${kind}-close`);
    await finishAnimations(page, selector);
    await expect(page.locator(selector)).toHaveCount(kind === "feedback" ? 1 : 0);
    if (kind === "feedback") await expect(dialog).not.toBeVisible();
    const returnTarget =
      kind === "admin" && info.project.name !== "chromium"
        ? page.getByRole("button", { name: "Menu", exact: true })
        : trigger;
    await expect(returnTarget).toBeFocused();
    // Reopen and reverse before the content reveal, preserving the current rect.
    if (kind === "admin" && info.project.name !== "chromium")
      await page.getByRole("button", { name: "Menu", exact: true }).click();
    await trigger.evaluate((b: HTMLButtonElement) => b.click());
    await dialog.evaluate((d) => {
      for (const a of d.getAnimations({ subtree: true })) a.currentTime = 90;
    });
    // Content gate: still hidden at 90ms of a 340ms open (brief P5 last-40%).
    expect(
      await dialog
        .locator(":scope > :first-child")
        .evaluate((c) => Number(getComputedStyle(c).opacity)),
    ).toBe(0);
    const mid = await dialog.boundingBox();
    await dialog.dispatchEvent("cancel");
    const reverse = await dialog.boundingBox();
    for (const key of ["x", "y", "width", "height"] as const)
      expect(Math.abs(mid![key] - reverse![key])).toBeLessThanOrEqual(2);
    await finishAnimations(page, selector);
    await expect(page.locator(selector)).toHaveCount(kind === "feedback" ? 1 : 0);
    await expect(returnTarget).toBeFocused();
    // A completed first open must not poison the origin: the second open
    // starts at the trigger rect again (lost-FLIP regression).
    if (kind === "admin" && info.project.name !== "chromium")
      await page.getByRole("button", { name: "Menu", exact: true }).click();
    await trigger.focus();
    await trigger.evaluate((b: HTMLButtonElement) => b.click());
    const reopen = await dialog.boundingBox();
    expect(reopen).not.toBeNull();
    for (const key of ["x", "y", "width", "height"] as const)
      expect(Math.abs(reopen![key] - expectedOrigin[key])).toBeLessThanOrEqual(2);
    await finishAnimations(page, selector);
  });
}

test("P6 surface and photo morph separately without face distortion; equal reverse and focus", async ({
  page,
}, info) => {
  await ready(page, "/board-team");
  const trigger = page.locator(".officer-name-link:not([disabled])").first();
  await trigger.scrollIntoViewIfNeeded();
  await freezeMotion(page);
  const card = trigger.locator("xpath=ancestor::article");
  // The card has no box of its own, so the profile grows out of the portrait.
  const photoFrom = await card.locator(".portrait-wrap").boundingBox();
  await trigger.evaluate((b: HTMLButtonElement) => b.click());
  const dialog = page.locator("#profileDialog");
  const surface = dialog.locator(".officer-morph-surface");
  const photo = dialog.locator(".officer-morph-photo");
  await expect(surface).toHaveCount(1);
  await expect(photo).toHaveCount(1);
  const start = await surface.boundingBox();
  for (const key of ["x", "y", "width", "height"] as const)
    expect(Math.abs(start![key] - photoFrom![key])).toBeLessThanOrEqual(2);
  const opening = await surface.evaluate((s) =>
    Number(s.getAnimations()[0].effect?.getTiming().duration),
  );
  const samples = await photo.evaluate(async (p) => {
    const a = p.getAnimations()[0],
      duration = Number(a.effect!.getTiming().duration);
    const rows = [];
    for (let i = 0; i < 10; i++) {
      a.currentTime = (duration * i) / 9;
      await new Promise(requestAnimationFrame);
      const r = p.getBoundingClientRect();
      rows.push({ x: r.x, y: r.y, width: r.width, height: r.height });
    }
    return rows;
  });
  for (const r of samples)
    expect(Math.abs(r.width / r.height / (samples[0].width / samples[0].height) - 1)).toBeLessThan(
      0.01,
    );
  expect(Math.abs(samples[0].width / photoFrom!.width - 1)).toBeLessThan(0.01);
  const slot = await dialog.locator(".dialog-photo").boundingBox();
  const crop = await photo.evaluate((p) => {
    const r = p.getBoundingClientRect(),
      s = getComputedStyle(p),
      scale = new DOMMatrix(s.transform).a;
    const inset = s.clipPath
      .slice(s.clipPath.indexOf("(") + 1)
      .split("round")[0]
      .trim()
      .split(/\s+/)
      .map(parseFloat);
    const values =
      inset.length === 1
        ? [inset[0], inset[0], inset[0], inset[0]]
        : inset.length === 2
          ? [inset[0], inset[1], inset[0], inset[1]]
          : inset.length === 3
            ? [inset[0], inset[1], inset[2], inset[1]]
            : inset;
    const [top, right, bottom, left] = values;
    return {
      x: r.x + left * scale,
      y: r.y + top * scale,
      width: r.width - (left + right) * scale,
      height: r.height - (top + bottom) * scale,
    };
  });
  for (const key of ["x", "y", "width", "height"] as const)
    expect(Math.abs(crop[key] - slot![key])).toBeLessThanOrEqual(2);
  await frames(page, "#profileDialog", `${info.project.name}-officer-open`);
  await finishAnimations(page, "#profileDialog");
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  const axe = await new AxeBuilder({ page }).include("#profileDialog").analyze();
  expect(axe.violations).toEqual([]);
  await page.keyboard.press("Escape");
  expect(
    await surface.evaluate((s) => Number(s.getAnimations()[0].effect?.getTiming().duration)),
  ).toBe(opening);
  await frames(page, "#profileDialog", `${info.project.name}-officer-close`);
  await finishAnimations(page, "#profileDialog");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  writeFileSync(
    `${shotDir}/${info.project.name}-photo-samples.json`,
    JSON.stringify(samples, null, 2),
  );
});

test("Reduced motion uses 150ms popup crossfades and stops ambient loops", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ready(page);
  await freezeMotion(page);
  await page.locator('[data-id="feedbackFab"]').evaluate((b: HTMLButtonElement) => b.click());
  const dialog = page.locator("#public-feedback-dialog");
  const keys = await dialog.evaluate((d) =>
    d.getAnimations().map((a) => ({
      duration: a.effect?.getTiming().duration,
      frames: (a.effect as KeyframeEffect).getKeyframes(),
    })),
  );
  expect(keys.some((a) => a.duration === 150)).toBe(true);
  expect(keys.every((a) => a.frames.every((f) => f.transform === undefined))).toBe(true);
  await finishAnimations(page, "#public-feedback-dialog");
  await dialog.dispatchEvent("cancel");
  expect(
    await dialog.evaluate((d) => d.getAnimations().map((a) => a.effect?.getTiming().duration)),
  ).toContain(150);
  await finishAnimations(page, "#public-feedback-dialog");
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (!(await page.locator(".public-admin-login-trigger:visible").count())) await menu.click();
  await page
    .locator(".public-admin-login-trigger:visible")
    .first()
    .evaluate((b: HTMLButtonElement) => b.click());
  const admin = page.locator(".public-admin-login-dialog[open]");
  expect(
    await admin.evaluate((d) => d.getAnimations().map((a) => a.effect?.getTiming().duration)),
  ).toContain(150);
  await finishAnimations(page, ".public-admin-login-dialog[open]");
  await admin.dispatchEvent("cancel");
  expect(
    await admin.evaluate((d) => d.getAnimations().map((a) => a.effect?.getTiming().duration)),
  ).toContain(150);
  await finishAnimations(page, ".public-admin-login-dialog[open]");
  await ready(page, "/board-team");
  await freezeMotion(page);
  const officer = page.locator(".officer-name-link:not([disabled])").first();
  await officer.scrollIntoViewIfNeeded();
  await officer.evaluate((b: HTMLButtonElement) => b.click());
  const profile = page.locator("#profileDialog");
  expect(await profile.locator(".officer-morph-photo,.officer-morph-surface").count()).toBe(0);
  const reducedKeys = await profile.evaluate((d) =>
    d.getAnimations({ subtree: true }).map((a) => ({
      duration: a.effect?.getTiming().duration,
      frames: (a.effect as KeyframeEffect).getKeyframes(),
    })),
  );
  expect(reducedKeys.length).toBeGreaterThan(0);
  expect(reducedKeys.every((a) => a.duration === 150)).toBe(true);
  expect(reducedKeys.every((a) => a.frames.every((f) => f.transform === undefined))).toBe(true);
  await finishAnimations(page, "#profileDialog");
  await profile.dispatchEvent("cancel");
  expect(
    await profile.evaluate((d) =>
      d.getAnimations({ subtree: true }).map((a) => a.effect?.getTiming().duration),
    ),
  ).toContain(150);
  await finishAnimations(page, "#profileDialog");
  await expect(officer).toBeFocused();
});
