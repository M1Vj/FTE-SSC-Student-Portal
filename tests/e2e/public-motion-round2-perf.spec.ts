import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

// Functional diagnostics use fixture origins; production timings are measured separately.
test.skip(!!process.env.CI, "local evidence capture; not a CI gate");

test("R2 configured fixture origins under 4x CPU interaction and frame profile", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const results: unknown[] = [];
  const out = "tmp/admin-loop/shots-PUBM/round2";
  mkdirSync(out, { recursive: true });
  for (const base of (process.env.PUBM_R2_PERF_BASES ?? "http://localhost:3002").split(","))
    for (const width of [1440, 390])
      for (const route of ["/", "/projects", "/board-team"]) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          reducedMotion: "no-preference",
        });
        await context.addInitScript(() => {
          const data = {
            long: [] as number[],
            events: [] as { name: string; duration: number; id: number }[],
          };
          Object.assign(window, { pubmR2: data });
          new PerformanceObserver((list) =>
            list.getEntries().forEach((e) => data.long.push(e.duration)),
          ).observe({ type: "longtask", buffered: true });
          new PerformanceObserver((list) =>
            list.getEntries().forEach((e) => {
              const event = e as PerformanceEventTiming & { interactionId: number };
              if (event.interactionId)
                data.events.push({
                  name: event.name,
                  duration: event.duration,
                  id: event.interactionId,
                });
            }),
          ).observe({
            type: "event",
            durationThreshold: 16,
            buffered: true,
          } as PerformanceObserverInit);
        });
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await page.goto(base + route, { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        const scroll = await page.evaluate(async () => {
          const frames: number[] = [];
          let last = performance.now();
          const start = last;
          const max = document.documentElement.scrollHeight - innerHeight;
          await new Promise<void>((resolve) => {
            function tick(now: number) {
              frames.push(now - last);
              last = now;
              const p = Math.min(1, (now - start) / 2000);
              window.scrollTo(0, max * (p < 0.5 ? p * 2 : 2 - p * 2));
              if (p < 1) requestAnimationFrame(tick);
              else resolve();
            }
            requestAnimationFrame(tick);
          });
          return frames;
        });
        let carousel: { frames: number[]; events: unknown[] } | null = null;
        let stepMs = 0;
        if (route === "/") {
          await page.locator("#projectRail").scrollIntoViewIfNeeded();
          await page.evaluate(() => {
            const w = window as typeof window & {
              pubmR2: { events: unknown[] };
              pubmFrames: number[];
              pubmSample: boolean;
            };
            w.pubmR2.events = [];
            w.pubmFrames = [];
            w.pubmSample = true;
            let last = performance.now();
            const tick = (now: number) => {
              w.pubmFrames.push(now - last);
              last = now;
              if (w.pubmSample) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
          await page.locator("#nextBtn").click();
          const stepStart = Date.now();
          await page.waitForFunction(
            () => document.querySelector<HTMLElement>("#projectRail")?.dataset.moving !== "true",
          );
          stepMs = Date.now() - stepStart;
          carousel = await page.evaluate(() => {
            const w = window as typeof window & {
              pubmR2: { events: unknown[] };
              pubmFrames: number[];
              pubmSample: boolean;
            };
            w.pubmSample = false;
            return { frames: w.pubmFrames, events: w.pubmR2.events };
          });
        }
        await page.evaluate(
          () => ((window as typeof window & { pubmR2: { events: unknown[] } }).pubmR2.events = []),
        );
        await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
        await expect(page.locator('[data-id="feedbackFab"]')).toBeVisible();
        await page.locator('[data-id="feedbackFab"]').click();
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLElement>("#public-feedback-dialog")?.dataset.morphPhase ===
            "open",
        );
        const stats = await page.evaluate(
          () =>
            (window as typeof window & { pubmR2: { long: number[]; events: unknown[] } }).pubmR2,
        );
        results.push({
          base,
          width,
          route,
          scroll,
          carousel,
          stepMs,
          overlayEvents: stats.events,
          longTasks: stats.long,
        });
        // Round-3 review: the profile asserted only that it ran. These are the
        // budgets the owner's "the site lags" complaint needs, measured under 4x
        // CPU throttling. They are ceilings, not targets.
        const longTotal = stats.long.reduce((total, ms) => total + ms, 0);
        expect(longTotal, `${base}${route}@${width} long-task ms`).toBeLessThanOrEqual(3000);
        for (const event of stats.events as { name: string; duration: number }[])
          expect(event.duration, `${base}${route}@${width} ${event.name}`).toBeLessThanOrEqual(450);
        if (carousel) {
          // The August clock lasts 1000ms; allow one scheduling frame to settle.
          expect(stepMs, `${base}${route}@${width} carousel step`).toBeGreaterThanOrEqual(120);
          expect(stepMs, `${base}${route}@${width} carousel step`).toBeLessThanOrEqual(1050);
          expect(carousel.frames.length, "carousel frames").toBeGreaterThanOrEqual(8);
        }
        // The profile must contain actual scroll frames and a working overlay.
        expect(scroll.length).toBeGreaterThan(5);
        await expect(page.locator("#public-feedback-dialog")).toBeVisible();
        await context.close();
      }
  writeFileSync(
    `${out}/perf-${process.env.PUBM_R2_STAGE ?? "after"}.json`,
    JSON.stringify(results, null, 2),
  );
});
