import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

for (const width of [1440, 390]) {
  for (const theme of ["light", "dark"] as const) {
    test.describe(`${width}px ${theme}`, () => {
      test.use({ viewport: { width, height: 844 }, hasTouch: width === 390 });
      test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      });

      test("Given public pages, titles and breadcrumbs share the container edge and scale", async ({
        page,
      }) => {
        test.setTimeout(60_000);
        let titleSize: string | undefined;
        for (const path of [
          "/projects",
          "/projects/project-basa",
          "/events",
          "/events/future-teachers-learning-day",
          "/contact",
        ]) {
          await page.goto(path);
          const geometry = await page.locator("h1").evaluate((title) => {
            const main = document.querySelector("[data-public-main]")!;
            const edge =
              main.getBoundingClientRect().left +
              parseFloat(
                getComputedStyle(main.closest(".reference-shell")!).getPropertyValue(
                  "--section-edge",
                ),
              );
            const breadcrumb =
              document.querySelector('[aria-label="Breadcrumb"]') ??
              document.querySelector(".public-contact-page > .event-back");
            return {
              edge,
              title: title.getBoundingClientRect().left,
              breadcrumb: breadcrumb?.getBoundingClientRect().left,
              size: getComputedStyle(title).fontSize,
              overflow: document.documentElement.scrollWidth - innerWidth,
            };
          });
          expect(Math.abs(geometry.title - geometry.edge), path).toBeLessThanOrEqual(1);
          expect(Math.abs(geometry.breadcrumb! - geometry.edge), path).toBeLessThanOrEqual(1);
          titleSize ??= geometry.size;
          expect(geometry.size, path).toBe(titleSize);
          expect(geometry.overflow, path).toBeLessThanOrEqual(1);
          if (path === "/contact")
            expect(
              await page
                .locator(".public-information-hero")
                .evaluate((el) => el.getBoundingClientRect().width),
            ).toBeLessThanOrEqual(720);
        }
      });

      test("Given an event story, dividers have even padding and related events stays a section heading", async ({
        page,
      }) => {
        await page.goto("/events/future-teachers-learning-day");
        const sections = await page
          .locator(".event-article-prose section")
          .evaluateAll((elements) =>
            elements.map((el) => {
              const cs = getComputedStyle(el),
                rect = el.getBoundingClientRect();
              return {
                top: cs.paddingTop,
                bottom: cs.paddingBottom,
                border: cs.borderTopWidth,
                headingGap: el.querySelector("h2")!.getBoundingClientRect().top - rect.top,
              };
            }),
          );
        expect(sections.length).toBeGreaterThan(1);
        for (const section of sections) {
          expect(section.top).toBe(width === 390 ? "40px" : "64px");
          expect(section.bottom).toBe(section.top);
          expect(section.border).toBe("1px");
          expect(section.headingGap).toBeGreaterThanOrEqual(parseFloat(section.top));
        }
        await expect(page.locator(".event-article-related h2")).toHaveCSS("font-size", "28px");
        await expect(page.locator(".event-article-facts")).toHaveCSS("border-top-width", "0px");
        await expect(page.locator(".event-article-facts")).toHaveCSS("border-bottom-width", "0px");
      });

      test("Given home, documents controls and the Projects toolbar match shared controls", async ({
        page,
      }) => {
        await page.goto("/");
        await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
        const icon = page.locator(".public-documents-search-icon");
        await expect(icon).toHaveCSS("width", "18px");
        await expect(icon).toHaveCSS("height", "18px");
        await expect(icon).toHaveAttribute("aria-hidden", "true");
        if (width === 390) {
          await expect(page.locator("#public-documents-scope")).toHaveCSS("font-size", "15px");
          await expect(page.locator("#public-documents-search")).toHaveCSS("font-size", "15px");
          await expect(page.locator("#docSortTrigger")).toHaveCSS("font-size", "15px");
        }
        const gap = await page
          .locator(".project-showcase-heading")
          .evaluate(
            (el) =>
              document.querySelector(".project-showcase-toolbar")!.getBoundingClientRect().top -
              el.getBoundingClientRect().bottom,
          );
        // Every section keeps the same distance between its heading and its content.
        const shared = await page.locator(".reference-shell").evaluate((el) => {
          const probe = document.createElement("div");
          probe.style.height = "var(--section-title-gap)";
          el.append(probe);
          const height = probe.getBoundingClientRect().height;
          probe.remove();
          return height;
        });
        expect(shared).toBeGreaterThanOrEqual(24);
        expect(gap).toBeCloseTo(shared, 0);
      });

      test("Given feedback, labels have eight-pixel gaps and both actions match", async ({
        page,
      }) => {
        await page.goto("/");
        await (await showFeedbackLauncher(page)).click();
        const dialog = page.locator("#public-feedback-dialog");
        await expect(dialog).toHaveAttribute("data-morph-phase", "open");
        const gaps = await dialog.evaluate((el) => {
          const legend = el.querySelector("legend")!,
            select = el.querySelector("select")!;
          return [
            select.getBoundingClientRect().top - legend.getBoundingClientRect().bottom,
            ...[...el.querySelectorAll(".feedback-field")].map(
              (field) =>
                field.querySelector("input,textarea")!.getBoundingClientRect().top -
                field.querySelector("span")!.getBoundingClientRect().bottom,
            ),
          ];
        });
        for (const gap of gaps) expect(gap).toBeCloseTo(8, 0);
        await expect(dialog.locator("select")).toHaveCSS("height", "48px");
        for (const action of ["Cancel", "Send feedback"]) {
          await expect(dialog.getByRole("button", { name: action, exact: true })).toHaveCSS(
            "height",
            width === 390 ? "44px" : "40px",
          );
          await expect(dialog.getByRole("button", { name: action, exact: true })).toHaveCSS(
            "font-size",
            "14px",
          );
        }
        await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(dialog).toBeHidden();
        await expect(page.locator("#feedback")).toBeFocused();
        if (width === 390) {
          await page.evaluate(() => scrollTo({ top: 1200, behavior: "instant" }));
          await expect(page.locator("#feedback")).toBeHidden();
        }
      });

      if (width === 390)
        for (const reducedMotion of ["reduce", "no-preference"] as const) {
          test(`Given a phone, the header is opaque and feedback hides down, returns up and at page end (${reducedMotion})`, async ({
            page,
          }) => {
            await page.emulateMedia({ reducedMotion });
            await page.goto("/");
            const header = page.locator(".public-header-surface"),
              fab = page.locator("#feedback");
            await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
            await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
            await expect(header).toHaveCSS("background-color", "rgb(5, 22, 63)");
            await expect(header).toHaveCSS("backdrop-filter", "none");
            await page.evaluate(() => scrollTo({ top: 1200, behavior: "instant" }));
            await expect(fab).toBeHidden();
            await expect(header).toHaveCSS(
              "background-color",
              theme === "light" ? "rgb(255, 255, 255)" : "rgb(12, 27, 49)",
            );
            await expect(header).toHaveCSS("backdrop-filter", "none");
            if (reducedMotion === "reduce") {
              await expect(fab).toHaveCSS("transition-duration", "0s");
              await expect(fab).toHaveCSS("translate", "none");
            } else {
              const durations = await fab.evaluate((el) =>
                getComputedStyle(el).transitionDuration.split(",").map(parseFloat),
              );
              expect(Math.max(...durations)).toBeLessThanOrEqual(0.2);
            }
            await page.evaluate(() => scrollTo({ top: 1000, behavior: "instant" }));
            await expect(fab).toBeVisible();
            await page.evaluate(() =>
              scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
            );
            await expect(fab).toBeVisible();
            await expect(fab).not.toHaveAttribute("data-scroll-hidden");
            await expect(fab).toHaveAccessibleName("Suggestions & feedback");
            await fab.click();
            await expect(page.locator("#public-feedback-dialog")).toBeVisible();
          });
        }
    });
  }
}

for (const width of [320, 390, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test.describe(`Home typography at ${width}px in ${theme}`, () => {
      test.use({ viewport: { width, height: 844 }, hasTouch: width < 768 });

      test("Given normal and long copy, settled headings fit and visible text clears the feedback button", async ({
        page,
      }) => {
        const initial = theme === "light" ? "dark" : "light";
        await page.emulateMedia({ colorScheme: initial, reducedMotion: "reduce" });
        await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), initial);
        await page.goto("/");
        await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-theme", initial);
        await page
          .locator(
            "header.public-site-header:not(.public-navigation-fallback) .public-theme-toggle",
          )
          .click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator("html")).not.toHaveAttribute("data-theme-transition");
        await expect
          .poll(() => page.evaluate(() => localStorage.getItem("fte-ssc-theme")))
          .toBe(theme);
        await expect(page.locator(".public-loader--portal:popover-open")).toHaveCount(0);
        const headings = page.locator(
          "#hero-title, #services-title, #projects-heading, #funds-title, #documents-title, #officers-title",
        );
        await expect(headings).toHaveCount(6);
        // On phones the button waits until the service tiles have scrolled past.
        if (width < 768) await expect(page.locator("#feedback")).toBeHidden();

        const pageColor = await page.evaluate(() => {
          const probe = document.createElement("span");
          probe.style.backgroundColor = "var(--ds-surface-page)";
          document.body.append(probe);
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        });
        await expect(page.locator("[data-brand-backdrop]")).toHaveCSS(
          "background-color",
          pageColor,
        );
        await expect(page.locator("[data-brand-backdrop]")).toHaveCSS("background-image", "none");

        for (const copy of ["normal", "long"] as const) {
          if (copy === "long") {
            // Exercise the configured copy slots without writing shared site settings.
            await page.evaluate(() => {
              const lines = document.querySelectorAll("#hero-title .line");
              const phrases = [
                ["InterdepartmentalCollaboration", "across our college."],
                ["Student", "representatives working together."],
              ];
              lines.forEach((line, index) => {
                const [word, continuation] = phrases[index];
                line.querySelector(".word")!.textContent = word;
                line.querySelector(".continuation")!.textContent = continuation;
              });
              document
                .querySelector("#hero-title")!
                .setAttribute("aria-label", phrases.flat().join(" "));
              document.querySelector(".home-hero-lede")!.textContent =
                "Follow the student council’s projects and spending, browse published documents and find upcoming events for your semester.";
              for (const title of document.querySelectorAll(
                "#projects-heading, #funds-title, #documents-title, #officers-title",
              )) {
                title.append(
                  " for student representatives across the College of Teacher Education",
                );
              }
            });
          }
          await page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            );
          });
          const geometry = await headings.evaluateAll((elements) =>
            elements.map((element) => {
              const style = getComputedStyle(element);
              const rect = element.getBoundingClientRect();
              return {
                id: element.id,
                spokenOnly: element.classList.contains("sr-only"),
                leading: Number(
                  (parseFloat(style.lineHeight) / parseFloat(style.fontSize)).toFixed(4),
                ),
                overflow: Math.max(
                  element.scrollWidth - element.clientWidth,
                  -rect.left,
                  rect.right - innerWidth,
                ),
              };
            }),
          );
          for (const { id, leading, overflow, spokenOnly } of geometry) {
            // The services heading is only spoken while the tiles overlap the hero.
            if (spokenOnly) {
              expect(id).toBe("services-title");
              continue;
            }
            expect(leading, `${copy} #${id}`).toBeGreaterThanOrEqual(1.08);
            expect(overflow, `${copy} #${id}`).toBeLessThanOrEqual(1);
          }
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            copy,
          ).toBeLessThanOrEqual(1);
          if (width < 768) {
            const visibleOverlaps = () =>
              page.locator("#feedback").evaluate((fab) => {
                if (!fab.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
                  return [];
                const box = fab.getBoundingClientRect();
                const overlaps: string[] = [];
                for (const element of document.querySelectorAll(
                  "#hero-title, .home-hero-lede, .event-topline, .event-title, .event-hero-summary, #services-title, .service-tiles, .service-followup",
                )) {
                  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                  const range = document.createRange();
                  while (walker.nextNode()) {
                    const node = walker.currentNode;
                    if (
                      !node.textContent?.trim() ||
                      node.parentElement?.closest(".sr-only, [aria-hidden=true]")
                    )
                      continue;
                    range.selectNodeContents(node);
                    if (
                      [...range.getClientRects()].some(
                        (rect) =>
                          rect.left < box.right &&
                          rect.right > box.left &&
                          rect.top < box.bottom &&
                          rect.bottom > box.top,
                      )
                    )
                      overlaps.push(element.id || element.className);
                  }
                }
                return overlaps;
              });
            // Scrolling up is what brings the button back, so walk up from below
            // the tiles: wherever it shows, it must not sit on the text there.
            await showFeedbackLauncher(page);
            for (let top = await page.evaluate(() => scrollY); top > 0; top -= 120) {
              await page.evaluate(
                (y) => scrollTo({ top: Math.max(0, y), behavior: "instant" }),
                top,
              );
              await expect.poll(visibleOverlaps, { message: `${copy} at ${top}` }).toEqual([]);
            }
            await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
            await expect(page.locator("#feedback")).toBeHidden();
          }
          if (copy === "normal") {
            // A tile is named by its visible label; its line and status describe it.
            for (const tile of await page.locator(".service-tile").all()) {
              await expect(tile).toHaveAccessibleName(
                await tile.locator(".service-tile-name").innerText(),
              );
              await expect(tile).toHaveAccessibleDescription(
                new RegExp(`^${await tile.locator(".service-tile-line").innerText()}`),
              );
            }
            const scan = await new AxeBuilder({ page })
              .exclude(".public-brand")
              .exclude(".public-footer-brand")
              .exclude(".term-selector-trigger")
              .exclude("button[data-metric]")
              .exclude("button[data-funds-category]")
              .exclude(".funds-csv-trigger")
              .exclude(".service-tile")
              .withRules(["label-content-name-mismatch"])
              .analyze();
            expect(scan.violations).toEqual([]);
          }
        }
      });
    });
  }
}
