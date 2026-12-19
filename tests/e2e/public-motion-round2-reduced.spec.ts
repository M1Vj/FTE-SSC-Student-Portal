import { test, expect } from "@playwright/test";

test("R2 shared overlays preserve focus and reduced-motion crossfade", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const item of [
    { route: "/", trigger: '[data-id="feedbackFab"]', surface: "#public-feedback-dialog" },
    { route: "/", trigger: ".funds-view-all", surface: ".funds-explorer-dialog" },
    { route: "/", trigger: ".record-open", surface: ".public-document-viewer-dialog" },
    {
      route: "/projects/project-basa",
      trigger: ".public-project-photo-trigger",
      surface: ".public-project-photo-dialog",
    },
    {
      route: "/board-team",
      trigger: ".officer-name-link:not([disabled])",
      surface: "#profileDialog",
    },
  ]) {
    await page.goto(item.route, { waitUntil: "networkidle" });
    const trigger = page.locator(item.trigger).first();
    await trigger.scrollIntoViewIfNeeded();
    await trigger.focus();
    await page.evaluate(() => {
      const native = Element.prototype.animate;
      Element.prototype.animate = function (...args: Parameters<Element["animate"]>) {
        const animation = native.apply(this, args);
        animation.pause();
        return animation;
      };
    });
    await trigger.evaluate((button: HTMLButtonElement) => button.click());
    const surface = page.locator(item.surface);
    await expect(surface).toBeVisible();
    await expect(surface).toHaveAttribute("data-morph-phase", "opening");
    const animations = await surface.evaluate((d) =>
      d.getAnimations({ subtree: true }).map((a) => ({
        duration: a.effect!.getTiming().duration,
        transformed: (a.effect as KeyframeEffect)
          .getKeyframes()
          .some((f) => f.transform && f.transform !== "none"),
      })),
    );
    expect(animations.length).toBeGreaterThan(0);
    expect(
      animations.every((a) => a.duration === 150),
      item.surface,
    ).toBe(true);
    expect(
      animations.every((a) => !a.transformed),
      item.surface,
    ).toBe(true);
    await surface.evaluate((d) => d.getAnimations({ subtree: true }).forEach((a) => a.finish()));
    await expect(surface).toHaveAttribute("data-morph-phase", "open");
    expect(await surface.evaluate((d) => d.contains(document.activeElement)), item.surface).toBe(
      true,
    );
    await page.keyboard.press("Escape");
    await expect(surface).toHaveAttribute("data-morph-phase", "closing");
    expect(
      await surface.evaluate((d) =>
        d.getAnimations({ subtree: true }).every((a) => a.effect!.getTiming().duration === 150),
      ),
    ).toBe(true);
    await surface.evaluate((d) => d.getAnimations({ subtree: true }).forEach((a) => a.finish()));
    await expect(surface).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  await page.goto("/", { waitUntil: "networkidle" });
  const filter = page.locator("#public-documents-scope");
  await filter.click();
  const picker = await filter.evaluate((s) => {
    const style = getComputedStyle(s, "::picker(select)");
    return { duration: style.transitionDuration, transform: style.transform };
  });
  expect(picker.duration).toContain("0.15s");
  expect(picker.transform).toBe("none");
  await page.keyboard.press("Escape");
});
