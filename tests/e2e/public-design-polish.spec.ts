import { expect, test } from "@playwright/test";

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
        expect(gap).toBeGreaterThanOrEqual(width === 390 ? 24 : 40);
      });

      test("Given feedback, labels have eight-pixel gaps and both actions match", async ({
        page,
      }) => {
        await page.goto("/");
        await page.locator("#feedback").click();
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
            await expect(header).toHaveCSS("background-color", "rgba(5, 22, 63, 0.94)");
            await expect(header).toHaveCSS("backdrop-filter", "none");
            await page.evaluate(() => scrollTo({ top: 1200, behavior: "instant" }));
            await expect(fab).toBeHidden();
            await expect(header).toHaveCSS(
              "background-color",
              theme === "light" ? "rgba(255, 255, 255, 0.94)" : "rgba(11, 20, 36, 0.94)",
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
