import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import ts from "typescript";

// Local CPU/trace profiles use host-calibrated budgets and archived sources.
test.skip(!!process.env.CI, "local evidence capture; not a CI gate");

declare global {
  interface Window {
    pubm: {
      long: number[];
      callbacks: Record<string, { ms: number; count: number }>;
      clicks: number[];
      frames: number[];
      sampling: boolean;
    };
  }
}

const defaultRoutes = [
  "/",
  "/projects",
  "/projects/project-basa",
  "/events",
  "/events/future-teachers-learning-day",
  "/funds",
  "/records",
  "/reports",
  "/board-team",
  "/feedback",
  "/contact",
  "/privacy",
  "/terms",
  "/access",
];
const routes = process.env.PUBM_PERF_ROUTES?.split(",") ?? defaultRoutes;
test("PUBM 4x CPU route and canvas baseline", async ({ browser, isMobile }) => {
  test.skip(isMobile, "This desktop canvas profile requires a fine pointer");
  test.setTimeout(600_000);
  const label = process.env.PUBM_PERF_LABEL ?? "before";
  const out = `tmp/admin-loop/shots-PUBM/perf-${label}`;
  mkdirSync(out, { recursive: true });
  const results: unknown[] = [];
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: width === 390 ? 3 : 1,
      reducedMotion: "no-preference",
    });
    await context.addInitScript(() => {
      const w = window as typeof window & {
        pubm: { long: number[]; callbacks: Record<string, { ms: number; count: number }> };
      };
      w.pubm = { long: [], callbacks: {}, clicks: [], frames: [], sampling: false };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.pubm.long.push(e.duration);
      }).observe({ type: "longtask", buffered: true });
      const native = window.requestAnimationFrame.bind(window);
      const owners = new WeakMap<FrameRequestCallback, string>();
      window.requestAnimationFrame = (cb) => {
        let owner = owners.get(cb);
        if (!owner) {
          owner =
            new Error().stack?.match(
              /(?:gradient-canvas|fluid-background|reference-ambient|abstract-background|abstract-hero|brand-backdrop|scroll-reveal|officers.engine)[^\n)]*/,
            )?.[0] ?? "other";
          owners.set(cb, owner);
        }
        const key = owner;
        return native((time) => {
          const start = performance.now();
          cb(time);
          const record = (w.pubm.callbacks[key] ??= { ms: 0, count: 0 });
          record.ms += performance.now() - start;
          record.count++;
        });
      };
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cdp.send("Performance.enable");
    for (const route of routes) {
      await page.goto(`http://localhost:3002${route}`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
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
          c.className = "abstract-background";
          document.body.append(c);
        });
        await page.addScriptTag({
          content: ts.transpileModule(`(()=>{${body}})()`, {
            compilerOptions: { target: ts.ScriptTarget.ES2022 },
          }).outputText,
        });
      }
      await page.waitForFunction(
        () => [...document.images].filter((i) => i.loading !== "lazy").every((i) => i.complete),
        null,
        { timeout: 15_000 },
      );
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 1000 });
      await cdp.send("Profiler.start");
      const traces: { name: string; dur?: number; args?: unknown }[] = [];
      const traceListener = (e: { value: unknown[] }) => traces.push(...(e.value as typeof traces));
      cdp.on("Tracing.dataCollected", traceListener);
      await cdp.send("Tracing.start", {
        categories: "devtools.timeline,v8",
        transferMode: "ReportEvents",
      });
      await page.evaluate(() => {
        window.pubm.long = [];
        window.pubm.callbacks = {};
      });
      const metricsBefore = await cdp.send("Performance.getMetrics");
      const scroll = await page.evaluate(async () => {
        const deltas: number[] = [];
        let last = 0;
        const max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
        await new Promise<void>((resolve) => {
          const start = performance.now();
          function tick(now: number) {
            if (last) deltas.push(now - last);
            last = now;
            const p = Math.min(1, (now - start) / 2000);
            window.scrollTo(0, max * (p < 0.5 ? p * 2 : (1 - p) * 2));
            if (p < 1) requestAnimationFrame(tick);
            else resolve();
          }
          requestAnimationFrame(tick);
        });
        return deltas;
      });
      const next = page.getByRole("button", { name: "Next project", exact: true });
      const clicks: number[] = [];
      const frames: number[] = [];
      if (await next.count()) {
        await next.scrollIntoViewIfNeeded();
        await page.evaluate(() => {
          window.pubm.clicks = [];
          window.pubm.frames = [];
          window.pubm.sampling = true;
          let last = 0;
          function tick(now: number) {
            if (last) window.pubm.frames.push(now - last);
            last = now;
            if (window.pubm.sampling) requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
          document.querySelector("#nextBtn")?.addEventListener("pointerdown", () => {
            const start = performance.now();
            requestAnimationFrame(() => window.pubm.clicks.push(performance.now() - start));
          });
        });
        for (let i = 0; i < 10; i++) {
          if (await next.isEnabled()) await next.click();
          await page.evaluate(async () => {
            const start = performance.now();
            await new Promise<void>((r) => {
              function t(now: number) {
                if (now - start >= 450) r();
                else requestAnimationFrame(t);
              }
              requestAnimationFrame(t);
            });
          });
        }
        const data = await page.evaluate(() => {
          window.pubm.sampling = false;
          return { clicks: window.pubm.clicks, frames: window.pubm.frames };
        });
        clicks.push(...data.clicks);
        frames.push(...data.frames);
      }
      const state = await page.evaluate(() => ({
        ...window.pubm,
        canvases: [...document.querySelectorAll("canvas")].map((c) => ({
          class: c.className,
          width: c.width,
          height: c.height,
          cssWidth: c.clientWidth,
          cssHeight: c.clientHeight,
        })),
      }));
      const metricsAfter = await cdp.send("Performance.getMetrics");
      const profile = await cdp.send("Profiler.stop");
      const complete = new Promise<void>((r) => cdp.once("Tracing.tracingComplete", () => r()));
      await cdp.send("Tracing.end");
      await complete;
      cdp.removeListener("Tracing.dataCollected", traceListener);
      const summarize = (values: number[]) => {
        const a = [...values].sort((a, b) => a - b);
        return {
          count: a.length,
          avg: a.reduce((s, v) => s + v, 0) / (a.length || 1),
          p95: a[Math.min(a.length - 1, Math.floor(a.length * 0.95))] ?? null,
        };
      };
      const tasks = (m: typeof metricsBefore) =>
        m.metrics.find((m) => m.name === "TaskDuration")?.value ?? 0;
      const row = {
        route,
        width,
        longTasks: {
          count: state.long.length,
          totalMs: state.long.reduce((s: number, v: number) => s + v, 0),
        },
        scroll: summarize(scroll),
        carousel: summarize(frames),
        nextLatency: summarize(clicks),
        taskMs: (tasks(metricsAfter) - tasks(metricsBefore)) * 1000,
        callbacks: state.callbacks,
        canvases: state.canvases,
      };
      results.push(row);
      expect(state.canvases.length, `${route} ${width}: responsive canvas budget`).toBe(
        width < 768 ? 0 : 1,
      );
      expect(row.longTasks.totalMs, `${route} ${width}: long-task total under 2500ms`).toBeLessThan(
        2500,
      );
      if (row.nextLatency.count > 0) {
        expect(row.nextLatency.p95, `${route} ${width}: Next p95 under 250ms`).not.toBeNull();
        expect(row.nextLatency.p95 ?? 1e9).toBeLessThan(250);
      }
      if (row.carousel.count > 0) {
        expect(row.carousel.p95, `${route} ${width}: carousel frame p95 under 80ms`).not.toBeNull();
        expect(row.carousel.p95 ?? 1e9).toBeLessThan(80);
      }
      const slug = route.replace(/\W+/g, "_");
      writeFileSync(`${out}/${width}${slug}-cpu.json`, JSON.stringify(profile));
      writeFileSync(
        `${out}/${width}${slug}-trace.json`,
        JSON.stringify(
          traces.filter(
            (e) =>
              e.dur &&
              [
                "FunctionCall",
                "FireAnimationFrame",
                "Layout",
                "Paint",
                "UpdateLayoutTree",
              ].includes(e.name),
          ),
        ),
      );
      writeFileSync(`${out}/summary.json`, JSON.stringify(results, null, 2));
      console.log(
        JSON.stringify({
          route,
          width,
          longTasks: row.longTasks,
          scroll: row.scroll,
          carousel: row.carousel,
          nextLatency: row.nextLatency,
          taskMs: row.taskMs,
        }),
      );
    }
    await context.close();
  }
});
