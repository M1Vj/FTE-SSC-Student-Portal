import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`Given 1x CPU at ${width}px, Next and scroll stay within frame/task budgets`, async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: width === 390,
      deviceScaleFactor: width === 390 ? 2 : 1,
    });
    try {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await page.goto("http://localhost:3002/#projects", { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        await document.fonts.ready;
        document
          .querySelector("#projectRail")!
          .scrollIntoView({ behavior: "instant", block: "center" });
        await Promise.all(
          Array.from(document.querySelectorAll<HTMLImageElement>("#projectRail img"))
            .filter((image) => image.complete)
            .map((image) => image.decode().catch(() => undefined)),
        );
      });
      const results = await page.evaluate(async () => {
        const results: {
          action: string;
          frames: number;
          p95: number;
          max: number;
          long: number[];
        }[] = [];
        const rail = document.querySelector<HTMLElement>("#projectRail")!;
        for (const action of ["Next ×5", "page scroll", "rail scroll"]) {
          const gaps: number[] = [],
            long: number[] = [];
          const observer = new PerformanceObserver((list) =>
            list.getEntries().forEach((entry) => long.push(entry.duration)),
          );
          observer.observe({ type: "longtask" });
          let last = 0,
            raf = 0;
          const tick = (time: number) => {
            if (last) gaps.push(time - last);
            last = time;
            raf = requestAnimationFrame(tick);
          };
          raf = requestAnimationFrame(tick);
          const settle = async () => {
            do {
              await new Promise(requestAnimationFrame);
            } while (rail.dataset.moving === "true");
          };
          if (action === "Next ×5") {
            for (let i = 0; i < 5; i++) {
              document.querySelector<HTMLButtonElement>("#nextBtn")!.click();
              await settle();
            }
          } else if (action === "page scroll") {
            const start = scrollY;
            for (let i = 0; i < 60; i++) {
              scrollTo({
                top: start + Math.sin((i / 60) * Math.PI * 2) * 250,
                behavior: "instant",
              });
              await new Promise(requestAnimationFrame);
            }
          } else {
            for (let i = 0; i < 5; i++) {
              rail.dispatchEvent(
                new WheelEvent("wheel", {
                  deltaX: 160,
                  deltaY: 0,
                  bubbles: true,
                  cancelable: true,
                }),
              );
              await settle();
            }
          }
          await new Promise(requestAnimationFrame);
          cancelAnimationFrame(raf);
          observer.takeRecords().forEach((entry) => long.push(entry.duration));
          observer.disconnect();
          const sorted = gaps.sort((a, b) => a - b);
          results.push({
            action,
            frames: gaps.length,
            p95: sorted[Math.floor(sorted.length * 0.95)],
            max: Math.max(...gaps),
            long,
          });
        }
        return results;
      });
      await testInfo.attach(`performance-${width}`, {
        body: JSON.stringify(results),
        contentType: "application/json",
      });
      for (const result of results) {
        expect(result.frames, result.action).toBeGreaterThan(20);
        expect(result.p95, result.action).toBeLessThan(20);
        expect(result.max, result.action).toBeLessThanOrEqual(50);
        expect(
          result.long.filter((duration) => duration > 50),
          result.action,
        ).toEqual([]);
      }
    } finally {
      await context.close();
    }
  });
}
