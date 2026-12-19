import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { fixturePublicBoardRepository } from "../../src/domain/public-board-fixture";
import { testTempPath } from "../fixtures/temporary-directory";

let bundles: Record<string, string>;
test.beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const viteRequire = createRequire(require.resolve("vitest/package.json"));
  const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href);
  bundles = {};
  for (const phase of process.env.PROJ_STATUS_SHOTS ? ["before", "after"] : ["after"]) {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
        "process.env": "{}",
      },
      plugins:
        phase === "before"
          ? [
              {
                name: "original-project",
                load(id: string) {
                  return id === resolve("src/components/public/project-details.tsx")
                    ? execFileSync(
                        "rtk",
                        ["proxy", "git", "show", "HEAD:src/components/public/project-details.tsx"],
                        { encoding: "utf8" },
                      )
                    : undefined;
                },
              },
            ]
          : [],
      build: {
        write: false,
        lib: {
          entry: resolve("tests/e2e/helpers/project-structure-fixture.tsx"),
          name: "ProjectFixture",
          formats: ["iife"],
        },
      },
      resolve: {
        alias: {
          "@": resolve("src"),
          "next/image": resolve("tests/e2e/helpers/project-image-fixture.ts"),
        },
      },
    });
    const output = Array.isArray(result) ? result[0].output : result.output;
    bundles[phase] = output.find((file: { type: string }) => file.type === "chunk").code;
  }
});

for (const width of [1440, 390])
  for (const theme of ["light", "dark"] as const) {
    test(`all status structures at ${width} ${theme}`, async ({ browser }) => {
      const board = await fixturePublicBoardRepository.getPublicBoard();
      if (board.state !== "ready") throw new Error("Expected fixture board");
      const project = board.publication.projects.find((project) => project.details)!;
      const context = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 900 },
        isMobile: width === 390,
        hasTouch: width === 390,
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.goto("/");
        const styles = await page
          .locator('link[rel="stylesheet"]')
          .evaluateAll((links) => links.map((link) => link.outerHTML).join(""));
        const fontStyle = await page.locator("html").getAttribute("style");
        await page.route("**/project-fixture", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><main class="public-experience reference-shell"><article class="public-project-story" data-project-story-page><div id="project-fixture-root"></div></article></main></body></html>`,
          }),
        );
        for (const [phase, bundle] of Object.entries(bundles))
          for (const status of ["Completed", "Ongoing", "Proposed"] as const) {
            const statusProject =
              board.publication.projects.find(
                (project) => project.status === status && project.details,
              ) ?? project;
            await page.goto("/project-fixture");
            await page.evaluate((style) => {
              if (style) document.documentElement.setAttribute("style", style);
            }, fontStyle);
            await page.addScriptTag({ content: bundle });
            expect(errors).toEqual([]);
            await page.evaluate(
              (project) =>
                (
                  window as unknown as { ProjectFixture: { mount: (project: unknown) => void } }
                ).ProjectFixture.mount(project),
              {
                ...statusProject,
                status,
                details: { ...statusProject.details!, photos: [], documents: [] },
              },
            );
            const headings = page.locator(".public-project-details > section > h2");
            await expect
              .poll(async () => ({
                error: await page.locator("body").getAttribute("data-fixture-error"),
                headings: await headings.count(),
              }))
              .toEqual({ error: null, headings: phase === "before" ? 10 : 8 });
            await expect(headings.first()).toBeVisible();
            if (phase === "before") await expect(headings.first()).not.toHaveText("Rationale");
            if (phase === "after") {
              await expect(headings).toHaveText([
                "Rationale",
                "Objectives",
                "Status",
                "Timeline",
                "Budget",
                status === "Proposed"
                  ? "Expected results"
                  : status === "Ongoing"
                    ? "Progress reported"
                    : "Reported results",
                "Evidence",
                "Record details",
              ]);
              const labels = await page
                .locator('[aria-labelledby="project-budget-title"] dt')
                .allTextContents();
              expect(labels.slice(0, 3)).toEqual([
                "Budget planned",
                status === "Proposed"
                  ? "Planning allocation"
                  : status === "Ongoing"
                    ? "Progress spend"
                    : "Reported spend",
                status === "Proposed" ? "Planning spend share" : "Spend share",
              ]);
              const statusSection = page.locator(
                '[aria-labelledby="project-implementation-title"]',
              );
              const owner = statusSection.locator(".public-project-progress-facts");
              const sectionBox = await statusSection.boundingBox();
              const ownerBox = await owner.boundingBox();
              expect(ownerBox!.x + ownerBox!.width).toBeLessThanOrEqual(
                sectionBox!.x + sectionBox!.width,
              );
              expect(ownerBox!.width).toBeGreaterThan(120);
            }
            if (process.env.PROJ_STATUS_SHOTS) {
              const directory = testTempPath("fte-orc/r18/PROJ/shots");
              await mkdir(directory, { recursive: true });
              await page.evaluate(() => document.fonts.ready);
              await page.screenshot({
                path: `${directory}/${phase}-project-${status.toLowerCase()}-${width}-${theme}.png`,
                fullPage: true,
              });
            }
          }
      } finally {
        await context.close();
      }
    });
  }
