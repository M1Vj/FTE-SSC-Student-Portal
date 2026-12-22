import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixturePublicBoardRepository } from "../../src/domain/public-board-fixture";
import type { PublicBoardReady } from "../../src/domain/public-board";

let bundle: string;
test.beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const viteRequire = createRequire(require.resolve("vitest/package.json"));
  const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href);
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: resolve("tests/e2e/helpers/officer-disposal-fixture.tsx"),
        name: "OfficerDisposal",
        formats: ["iife"],
      },
    },
    resolve: { alias: { "@": resolve("src") } },
  });
  const output = Array.isArray(result) ? result[0].output : result.output;
  bundle = output.find((file: { type: string }) => file.type === "chunk").code;
});

test("publication disposal retires a queued disclosure scroll on a reused panel (#105)", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await request.get("/");
  expect(response.ok()).toBe(true);
  const styles = (await response.text()).match(/<link\b[^>]*rel="stylesheet"[^>]*>/g)?.join("");
  expect(styles).toBeTruthy();
  await page.route("**/officer-disposal-fixture", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head>${styles}</head><body><main class="public-experience reference-shell"><div id="officer-disposal-root"></div></main></body></html>`,
    }),
  );
  await page.goto("/officer-disposal-fixture");
  await page.addScriptTag({ content: bundle });
  const board = await fixturePublicBoardRepository.getPublicBoard();
  if (board.state !== "ready") throw new Error("Expected fixture board");
  const refresh = await page.evaluateHandle((board) => {
    const harness = window as unknown as {
      OfficerDisposal: { mount: (board: PublicBoardReady) => () => void };
    };
    return harness.OfficerDisposal.mount(board);
  }, board);
  const opener = page.locator("#officersRail .officer-card[data-index='0'] .officer-name-link");
  await opener.click();
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  const pending = await page.evaluateHandle(() => {
    const panel = document.querySelector<HTMLElement>("#profileDialog .dialog-panel")!;
    const request = window.requestAnimationFrame;
    const cancel = window.cancelAnimationFrame;
    const scroll = panel.scrollTo;
    const queued: FrameRequestCallback[] = [];
    const cancelled: number[] = [];
    let scrolls = 0;
    window.requestAnimationFrame = (callback) => {
      queued.push(callback);
      return 999999;
    };
    window.cancelAnimationFrame = (id) => {
      cancelled.push(id);
      cancel(id);
    };
    panel.scrollTo = () => scrolls++;
    try {
      document.querySelector<HTMLButtonElement>("#dialogMetricToggle")!.click();
    } finally {
      window.requestAnimationFrame = request;
    }
    return {
      panel,
      queued,
      cancelled,
      scrolls: () => scrolls,
      restore: () => {
        window.cancelAnimationFrame = cancel;
        panel.scrollTo = scroll;
      },
    };
  });
  try {
    // Update the real component's publication prop without remounting its DOM.
    // This invokes its actual effect cleanup, then initializes the next engine.
    await refresh.evaluate((render) => render());
    await expect(dialog).toBeHidden();
    await opener.click();
    await expect(dialog).toBeVisible();
    const result = await pending.evaluate((state) => {
      const toggle = document.querySelector<HTMLButtonElement>("#dialogMetricToggle")!;
      const request = window.requestAnimationFrame;
      // Hold the new engine's frame too, so only the retired callback is released.
      window.requestAnimationFrame = () => 999998;
      try {
        toggle.click();
      } finally {
        window.requestAnimationFrame = request;
      }
      const before = state.scrolls();
      state.queued.forEach((callback) => callback(performance.now()));
      return {
        samePanel: state.panel === document.querySelector("#profileDialog .dialog-panel"),
        expanded: toggle.getAttribute("aria-expanded"),
        queued: state.queued.length,
        cancelled: state.cancelled,
        scrolls: state.scrolls() - before,
      };
    });
    expect(result.samePanel).toBe(true);
    expect(result.expanded).toBe("true");
    expect(result.queued).toBe(1);
    expect(result.scrolls).toBe(0);
    expect(result.cancelled).toContain(999999);
  } finally {
    await pending.evaluate((state) => state.restore());
    await pending.dispose();
    await refresh.dispose();
  }
});
