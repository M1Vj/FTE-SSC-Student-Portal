import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

test("R2 native filter pickers share public motion and retain keyboard selection", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const out = "tmp/admin-loop/shots-PUBM/round2/pickers";
  mkdirSync(out, { recursive: true });
  const evidence: unknown[] = [];
  for (const theme of ["light", "dark"]) {
    await page.addInitScript((theme) => localStorage.setItem("fte-ssc-theme", theme), theme);
    for (const item of [
      { id: "public-documents-scope", trigger: null },
      { id: "funds-explorer-category", trigger: ".funds-view-all" },
      { id: "feedbackType", trigger: '[data-id="feedbackFab"]' },
    ]) {
      await page.goto("/", { waitUntil: "networkidle" });
      if (item.id === "feedbackType") await showFeedbackLauncher(page);
      if (item.trigger) {
        await page.locator(item.trigger).click();
        await page.waitForFunction(() =>
          [...document.querySelectorAll("dialog[open]")].every(
            (d) => d.getAttribute("data-morph-phase") === "open",
          ),
        );
      }
      const select = page.locator(`#${item.id}`);
      await select.scrollIntoViewIfNeeded();
      const original = await select.inputValue();
      await select.click();
      await page.waitForFunction((id) => document.getElementById(id)?.matches(":open"), item.id);
      const timing = await select.evaluate((s) => {
        const style = getComputedStyle(s, "::picker(select)");
        return {
          duration: style.transitionDuration,
          ease: style.transitionTimingFunction,
          appearance: getComputedStyle(s).appearance,
        };
      });
      evidence.push({ id: item.id, theme, timing });
      expect(timing.duration).toContain("0.34s");
      expect(timing.ease).toContain("cubic-bezier(0.2, 0, 0, 1)");
      for (const phase of ["open", "close"]) {
        if (phase === "close") await select.press("Escape");
        for (let i = 0; i < 6; i++) {
          await select.evaluate(
            (s, i) =>
              s.getAnimations({ subtree: true }).forEach((a) => {
                a.pause();
                const timing = a.effect!.getTiming();
                a.currentTime = ((Number(timing.duration) + Number(timing.delay)) * i) / 5;
              }),
            i,
          );
          await page.evaluate(async () => {
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
          });
          await page.screenshot({
            path: `${out}/${info.project.name}-${theme}-${item.id}-${phase}-${i}.png`,
          });
        }
        if (phase === "open") {
          const opacity = await select
            .locator("option")
            .first()
            .evaluate((option) => Number(getComputedStyle(option).opacity));
          expect(opacity, `${item.id} final content frame`).toBeGreaterThanOrEqual(0.99);
        }
        await select.evaluate((s) => s.getAnimations({ subtree: true }).forEach((a) => a.finish()));
      }
      if (item.trigger) await expect(page.locator("dialog[open]")).toBeVisible();
      await select.focus();
      await page.keyboard.press("Space");
      await page.waitForFunction((id) => document.getElementById(id)?.matches(":open"), item.id);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(select).not.toHaveValue(original);
      await expect(select).toBeFocused();
    }
  }
  writeFileSync(`${out}/${info.project.name}-timings.json`, JSON.stringify(evidence, null, 2));
});
