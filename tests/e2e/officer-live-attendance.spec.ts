import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { fixturePublicBoardRepository } from "../../src/domain/public-board-fixture";
import type { PublicBoardReady } from "../../src/domain/public-board";
import { testTempPath } from "../fixtures/temporary-directory";

let bundle: string;
const screenshotDirectory = testTempPath("fte-orc/r18/PROJ/shots");
let originalBundle: string | undefined;
test.beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const viteRequire = createRequire(require.resolve("vitest/package.json"));
  const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href);
  const buildHarness = async (original: boolean) => {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      // The E2E server uses NODE_ENV=development; this isolated bundle uses
      // production React and must compile JSX with the matching runtime.
      esbuild: { jsxDev: false },
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
      plugins: original
        ? [
            {
              name: "offatt-original",
              load(id: string) {
                const files = [
                  "src/components/public/officer-directory.tsx",
                  "src/components/public/officers/officers.engine.ts",
                ];
                const file = files.find((file) => id === resolve(file));
                return file
                  ? execFileSync("rtk", ["proxy", "git", "show", `HEAD:${file}`], {
                      encoding: "utf8",
                    })
                  : undefined;
              },
            },
          ]
        : [],
      build: {
        write: false,
        lib: {
          entry: resolve("tests/e2e/helpers/offatt-fixture.tsx"),
          name: "OffattHarness",
          formats: ["iife"],
        },
      },
      resolve: { alias: { "@": resolve("src") } },
    });
    const output = Array.isArray(result) ? result[0].output : result.output;
    return output.find((file: { type: string }) => file.type === "chunk").code;
  };
  bundle = await buildHarness(Boolean(process.env.OFFATT_ORIGINAL));
  if (process.env.OFFATT_SHOTS_TAG === "after") originalBundle = await buildHarness(true);
});

function liveBoard(board: PublicBoardReady, mode: string): PublicBoardReady {
  if (mode === "mixed") {
    const { publication } = liveBoard(board, "legacy");
    const [emptyOfficer] = publication.people;
    const [appointment] = publication.appointments;
    if (!emptyOfficer || !appointment)
      throw new Error("Expected a fixture officer and appointment");
    const recordedOfficer = { ...emptyOfficer, id: "recorded-officer", name: "Officer Y" };
    return {
      ...board,
      publication: {
        ...publication,
        people: [emptyOfficer, recordedOfficer],
        appointments: [
          { ...appointment, position: "President", sortOrder: 1 },
          {
            ...appointment,
            id: "recorded-officer-appointment",
            personId: recordedOfficer.id,
            position: "Vice President",
            sortOrder: 2,
          },
        ],
        officerAttendanceDetailsAvailable: true,
        attendance: publication.attendance.map((row) => ({
          ...row,
          personId: recordedOfficer.id,
        })),
        officerAttendance: [
          { personId: emptyOfficer.id, heldCount: 0, attendedCount: 0 },
          { personId: recordedOfficer.id, heldCount: 1, attendedCount: 0 },
        ],
      },
    };
  }
  const person = board.publication.people[0];
  const scenarioStatuses =
    mode === "split"
      ? [...Array(8).fill("Present"), "Late", "Excused", "Unexcused", "Unexcused"]
      : mode === "unrecorded"
        ? Array(8).fill(undefined)
        : undefined;
  const meetings =
    mode === "details" || mode === "legacy" || scenarioStatuses
      ? Array.from(
          { length: scenarioStatuses?.length ?? (mode === "legacy" ? 1 : 8) },
          (_, index) => ({
            id: `M-${scenarioStatuses ? index + 1 : 8 - index}`,
            termId: board.term.id,
            date: `2026-09-${String(scenarioStatuses ? index + 1 : 8 - index).padStart(2, "0")}`,
            type: "Regular",
            title: `Council session ${scenarioStatuses ? index + 1 : 8 - index}`,
          }),
        )
      : [];
  return {
    ...board,
    publication: {
      ...board.publication,
      people: [{ ...person, name: "President X" }],
      appointments: board.publication.appointments.filter((row) => row.personId === person.id),
      meetings,
      attendance: meetings.map((meeting, index) => ({
        id: `${meeting.id}-${person.id}`,
        termId: board.term.id,
        meetingId: meeting.id,
        personId: person.id,
        status: scenarioStatuses
          ? scenarioStatuses[index]
          : mode === "legacy"
            ? "Unexcused"
            : index < 4
              ? undefined
              : index === 4
                ? "Late"
                : "Present",
      })),
      officerAttendance: [
        {
          personId: person.id,
          heldCount:
            scenarioStatuses?.length ??
            (mode === "aggregate5" ? 6 : mode === "empty" ? 0 : mode === "legacy" ? 1 : 8),
          attendedCount:
            mode === "split"
              ? 9
              : mode === "aggregate5"
                ? 5
                : mode === "unrecorded" || mode === "empty" || mode === "legacy"
                  ? 0
                  : 4,
        },
      ],
    },
  };
}

for (const width of [1440, 390]) {
  for (const theme of ["light", "dark"] as const) {
    for (const mode of [
      "details",
      "legacy",
      "missing",
      "empty",
      "mixed",
      "split",
      "unrecorded",
      "aggregate5",
    ]) {
      test(`${mode} at ${width} ${theme}`, async ({ browser }) => {
        test.skip(
          mode === "mixed" && Boolean(process.env.OFFATT_ORIGINAL || originalBundle),
          "Mixed attendance checks apply to the current card version only.",
        );
        const context = await browser.newContext({
          viewport: { width, height: width === 390 ? 844 : 900 },
          hasTouch: width === 390,
          isMobile: width === 390,
          reducedMotion: "reduce",
          colorScheme: theme,
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => {
          if (message.type() === "error") errors.push(message.text());
        });
        try {
          await page.goto("/");
          const styles = await page
            .locator('link[rel="stylesheet"]')
            .evaluateAll((links) => links.map((link) => link.outerHTML).join(""));
          const fontStyle = await page.locator("html").getAttribute("style");
          await page.route("**/offatt-harness", (route) =>
            route.fulfill({
              contentType: "text/html",
              body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><div class="public-experience reference-shell"><main id="main-content"><div id="offatt-root"></div></main></div></body></html>`,
            }),
          );
          const board = await fixturePublicBoardRepository.getPublicBoard();
          if (board.state !== "ready") throw new Error("Expected fixture board");
          const openProfile = async (script: string) => {
            await page.goto("/offatt-harness");
            expect(await page.evaluate(() => innerWidth)).toBe(width);
            await page.evaluate((style) => {
              if (style) document.documentElement.setAttribute("style", style);
            }, fontStyle);
            await page.addScriptTag({ content: script });
            expect(errors).toEqual([]);
            await page.evaluate(
              (value) => {
                (
                  window as unknown as {
                    OffattHarness: { mount: (board: PublicBoardReady) => void };
                  }
                ).OffattHarness.mount(value);
              },
              liveBoard(board, mode),
            );
            const card = page.locator(".officer-card.is-active");
            if (
              process.env.OFFATT_SHOTS_TAG &&
              ["split", "unrecorded", "aggregate5", "empty"].includes(mode)
            ) {
              await card.scrollIntoViewIfNeeded();
              await mkdir(screenshotDirectory, { recursive: true });
              await page.screenshot({
                path: `${screenshotDirectory}/after-card-${mode}-${width}-${theme}.png`,
              });
            }
            await card.locator(".officer-name-link").click();
            const dialog = page.locator("#profileDialog");
            await expect(dialog).toBeVisible();
            await expect(dialog).toHaveAttribute("data-morph-phase", "open");
            await page.evaluate(() => document.fonts.ready);
            await dialog.locator("#dialogMetricToggle").scrollIntoViewIfNeeded();
          };
          const shots = process.env.OFFATT_SHOTS_TAG;
          const capture = async (state: string, tag = shots) => {
            if (!shots) return;
            await mkdir(screenshotDirectory, { recursive: true });
            await page.screenshot({
              path: `${screenshotDirectory}/${tag}-${mode}-${width}-${theme}-${state}.png`,
            });
          };
          if (originalBundle) {
            await openProfile(originalBundle);
            await expect(page.locator("button#dialogMetricToggle")).toBeDisabled();
            await capture("closed", "before");
          }
          await openProfile(bundle);
          const dialog = page.locator("#profileDialog");
          const card = page.locator(".officer-card.is-active");
          if (mode === "mixed") {
            const emptyCard = page.locator(".officer-card").filter({ hasText: "President X" });
            const recordedCard = page.locator(".officer-card").filter({ hasText: "Officer Y" });
            await expect(emptyCard).toHaveAttribute("aria-current", "true");
            await expect(emptyCard.locator(".attendance-row")).toHaveCount(0);
            await expect(dialog.locator("#dialogAttendanceCount")).toHaveText("0 held meetings");
            await dialog.locator("#dialogClose").click();
            await expect(emptyCard.locator(".officer-name-link")).toBeFocused();

            await page.getByRole("button", { name: "Next officer" }).click();
            await expect(recordedCard).toHaveAttribute("aria-current", "true");
            await expect(emptyCard.locator(".attendance-row")).toHaveCount(0);
            await expect(recordedCard.locator(".attendance-row")).toHaveAttribute(
              "aria-hidden",
              "false",
            );
            await expect(recordedCard.locator(".attendance-row")).not.toHaveCSS("opacity", "0");
            await expect(recordedCard.locator(".attendance-legend > span")).toHaveText(
              "Unexcused 1 · 100%",
            );
            await recordedCard.locator(".officer-name-link").click();
            await expect(dialog).toBeVisible();
            await expect(dialog.locator("#dialogAttendanceCount")).toHaveText("1 held meeting");
            await dialog.locator("#dialogClose").click();
            await expect(recordedCard.locator(".officer-name-link")).toBeFocused();

            await page.getByRole("button", { name: "Previous officer" }).click();
            await expect(emptyCard).toHaveAttribute("aria-current", "true");
            await expect(emptyCard.locator(".attendance-row")).toHaveCount(0);
            await expect(recordedCard.locator(".attendance-row")).toHaveAttribute(
              "aria-hidden",
              "true",
            );
            await expect(recordedCard.locator(".attendance-row")).toHaveCSS("opacity", "0");
            expect(errors).toEqual([]);
            return;
          }
          if (!process.env.OFFATT_ORIGINAL) {
            await expect(card.locator(".attendance-row")).toHaveCount(mode === "empty" ? 0 : 1);
            if (mode === "legacy") {
              await expect(card.locator(".attendance-legend > span")).toHaveText(
                "Unexcused 1 · 100%",
              );
            }
          }
          if (["split", "unrecorded", "aggregate5", "empty"].includes(mode))
            await capture("closed");
          if (["split", "unrecorded", "aggregate5"].includes(mode)) {
            const labels =
              mode === "split"
                ? ["Present 9 · 75%", "Excused 1 · 8%", "Unexcused 2 · 17%"]
                : mode === "unrecorded"
                  ? ["Not recorded 8 · 100%"]
                  : ["Present 5 · 83%", "Not recorded 1 · 17%"];
            await expect(dialog.locator(".attendance-legend > span")).toHaveText(labels);
            await expect(
              page.locator(".officer-card.is-active .attendance-legend > span"),
            ).toHaveText(labels);
            const widths =
              mode === "split"
                ? ["75%", "8%", "17%"]
                : mode === "unrecorded"
                  ? ["100%"]
                  : ["83%", "17%"];
            expect(
              await dialog
                .locator(".attendance-stacked-bar > span")
                .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).style.width)),
            ).toEqual(widths);
            await expect(dialog.locator(".attendance-stacked-bar")).toHaveAttribute(
              "aria-hidden",
              "true",
            );
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await dialog.locator("#dialogClose").click();
            await expect(page.locator(".officer-card.is-active .officer-name-link")).toBeFocused();
            expect(errors).toEqual([]);
            return;
          }
          if (mode === "details" || mode === "legacy") {
            const toggle = dialog.locator("button#dialogMetricToggle");
            await expect(toggle).toBeEnabled();
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await expect(dialog.locator("#dialogAttendanceCount")).toHaveText(
              mode === "legacy" ? "1 held meeting" : "8 held meetings",
            );
            await expect(dialog.locator(".attendance-legend > span")).toHaveText(
              mode === "legacy"
                ? ["Unexcused 1 · 100%"]
                : ["Present 4 · 50%", "Not recorded 4 · 50%"],
            );
            if (width === 390) await toggle.tap();
            else await toggle.click();
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            await expect(dialog.locator("#attendanceList > li")).toHaveCount(
              mode === "legacy" ? 1 : 8,
            );
            const rows = dialog.locator("#attendanceList > li");
            await expect(rows.first()).toContainText("8 Sep 2026");
            await expect(rows.first()).toContainText("Regular");
            await expect(rows.first()).toContainText("Council session 8");
            if (mode === "legacy") {
              await expect(rows.first().locator(".status-pill")).toHaveText("Unexcused");
            } else {
              await expect(rows.first().locator(".status-pill")).toHaveText("Not recorded");
              await expect(rows.locator(".status-pill", { hasText: /^Not recorded$/ })).toHaveCount(
                4,
              );
              await expect(rows.locator(".status-pill", { hasText: /^Present$/ })).toHaveCount(3);
              await expect(rows.locator(".status-pill", { hasText: /^Late$/ })).toHaveCount(1);
              await expect(rows.locator(".status-pill", { hasText: /^Unexcused$/ })).toHaveCount(0);
              await expect(rows.last().locator(".status-pill")).toHaveText("Present");
            }
            await rows.first().scrollIntoViewIfNeeded();
            await expect(rows.first()).toBeVisible();
            await capture("expanded");
            await toggle.focus();
            await page.keyboard.press("Enter");
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await page.keyboard.press("Space");
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            await expect(toggle).toBeFocused();
          } else {
            const metric = dialog.locator("#dialogMetricToggle");
            await expect(metric).toHaveJSProperty("tagName", "DIV");
            await expect(metric.locator("svg")).toHaveCount(0);
            await expect(metric).not.toHaveAttribute("aria-expanded");
            await expect(dialog.locator("#attendancePanel")).toBeHidden();
            await expect(dialog.locator("#dialogAttendanceCount")).toHaveText(
              mode === "empty" ? "0 held meetings" : "8 held meetings",
            );
          }
          if (mode === "empty" && !process.env.OFFATT_ORIGINAL) {
            await dialog.locator("#dialogClose").click();
            await expect(card.locator(".officer-name-link")).toBeFocused();
          }
          expect(errors).toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
  }
}
