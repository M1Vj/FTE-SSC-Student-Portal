import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test.describe(`public shell fixes at ${width}`, () => {
    test.use({
      viewport: { width, height: width === 390 ? 844 : 900 },
      hasTouch: width === 390,
      isMobile: width === 390,
    });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("fte-ssc-theme", "dark"));
      await page.goto("/");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
    });

    test("pointer glow is absent until fine-pointer entry and fades at its last position", async ({
      page,
    }) => {
      await page.evaluate(() => scrollTo({ top: 1100, behavior: "instant" }));
      const surface = page.locator(".public-header-surface");
      const opacity = () =>
        surface.evaluate((node) => Number(getComputedStyle(node, "::before").opacity));
      await expect.poll(opacity).toBe(0);
      if (width === 1440) {
        await page.mouse.move(400, 42);
        await expect.poll(opacity).toBeGreaterThan(0);
        const position = await page
          .locator(".public-site-header")
          .evaluate((node) => node.style.getPropertyValue("--header-x"));
        expect(parseFloat(position)).toBeCloseTo(27.78, 0);
        await page.mouse.move(1400, 500);
        await expect.poll(opacity).toBe(0);
        expect(
          await page
            .locator(".public-site-header")
            .evaluate((node) => node.style.getPropertyValue("--header-x")),
        ).toBe(position);
      } else {
        await page.locator(".public-brand").tap();
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
        await page.evaluate(() => scrollTo({ top: 1100, behavior: "instant" }));
        await expect.poll(opacity).toBe(0);
      }
    });

    test("home logo never mounts a pending overlay at top, scrolled or funds hash", async ({
      page,
    }) => {
      for (const state of ["scrolled", "top", "funds"]) {
        await page.goto(state === "funds" ? "/#funds" : "/");
        await page.locator('[data-public-shell-ready="true"]').waitFor();
        if (state === "scrolled")
          await page.evaluate(() => scrollTo({ top: 1300, behavior: "instant" }));
        await page.evaluate(() => {
          (window as Window & { mountedLoader?: boolean }).mountedLoader = false;
          new MutationObserver(() => {
            if (document.querySelector(".public-loader--portal"))
              (window as Window & { mountedLoader?: boolean }).mountedLoader = true;
          }).observe(document.body, { childList: true, subtree: true });
        });
        if (width === 390) await page.locator(".public-brand").tap();
        else await page.locator(".public-brand").click();
        await expect.poll(() => page.evaluate(() => scrollY), { timeout: 1500 }).toBe(0);
        await page.waitForTimeout(3000);
        await expect(page.locator(".public-loader--portal")).toHaveCount(0);
        expect(
          await page.evaluate(() => (window as Window & { mountedLoader?: boolean }).mountedLoader),
        ).toBe(false);
        expect(new URL(page.url()).hash).toBe("");
        const theme = await page.locator("html").getAttribute("data-theme");
        for (const visualTheme of ["light", "dark"]) {
          await page.locator("html").evaluate((node, value) => {
            node.dataset.theme = value;
          }, visualTheme);
          await page.screenshot({
            path: test.info().outputPath(`home-${state}-${width}-${visualTheme}.png`),
          });
        }
        await page.locator("html").evaluate((node, value) => {
          node.dataset.theme = value!;
        }, theme);
        const previousTheme = await page.locator("html").getAttribute("data-theme");
        await page.getByRole("button", { name: /^Switch to (light|dark) theme$/ }).click();
        await expect(page.locator("html")).toHaveAttribute(
          "data-theme",
          previousTheme === "dark" ? "light" : "dark",
        );
      }
    });

    test("handled home section links cancel pending progress before scrolling", async ({
      page,
    }) => {
      await page.evaluate(() => {
        const observed = { cancelled: false, mountedLoader: false };
        Object.assign(window, { sectionProgress: observed });
        window.addEventListener("fte-route-navigation-cancel", () => {
          observed.cancelled = true;
        });
        new MutationObserver(() => {
          if (document.querySelector(".public-loader--portal")) observed.mountedLoader = true;
        }).observe(document.body, { childList: true, subtree: true });
      });
      if (width === 390) await page.getByRole("button", { name: "Menu", exact: true }).tap();
      const navigation = page.locator(width === 390 ? "#public-mobile-menu" : ".public-nav");
      await navigation.locator('a[href$="#funds"]').click();
      await expect(page).toHaveURL(/#funds$/);
      await page.waitForTimeout(3000);
      await expect(page.locator(".public-loader--portal")).toHaveCount(0);
      expect(
        await page.evaluate(
          () =>
            (
              window as Window & {
                sectionProgress?: { cancelled: boolean; mountedLoader: boolean };
              }
            ).sectionProgress,
        ),
      ).toEqual({ cancelled: true, mountedLoader: false });
    });

    test("project logo still navigates home and clears progress", async ({ page }) => {
      await page.goto("/projects/project-basa");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      await page.locator(".public-brand").click();
      await expect(page).toHaveURL(/\/\?term=/);
      await expect(page.locator(".public-loader--portal")).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    });

    test("held project story Link shows progress and clears after route resolution", async ({
      page,
    }) => {
      const story = page
        .locator('.project-showcase-card[data-active="true"]:not([inert]) .project-card-title-link')
        .first();
      const destination = new URL((await story.getAttribute("href"))!, page.url()).pathname;
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const pattern = `**${destination}*`;
      await page.route(pattern, async (route) => {
        await held;
        await route.continue();
      });
      try {
        await story.click();
        await expect(page.locator(".public-loader--portal")).toBeVisible();
        for (const theme of ["light", "dark"]) {
          await page.locator("html").evaluate((node, value) => {
            node.dataset.theme = value;
          }, theme);
          await page.screenshot({
            path: test.info().outputPath(`held-story-${width}-${theme}.png`),
          });
        }
      } finally {
        release();
        await page.unrouteAll({ behavior: "wait" });
      }
      await expect.poll(() => new URL(page.url()).pathname).toBe(destination);
      await expect(page.locator(".public-loader--portal")).toHaveCount(0);
    });

    test("footer brand remains a genuine Link with held-route progress", async ({ page }) => {
      await page.goto("/projects/project-basa");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const pattern = "**/?term=*";
      await page.route(pattern, async (route) => {
        await held;
        await route.continue();
      });
      try {
        await page.locator(".public-footer-brand").click();
        await expect(page.locator(".public-loader--portal")).toBeVisible();
      } finally {
        release();
        await page.unrouteAll({ behavior: "wait" });
      }
      await expect(page).toHaveURL(/\/\?term=/);
      await expect(page.locator(".public-loader--portal")).toHaveCount(0);
    });

    test("held genuine logo navigation shows delayed progress and clears on arrival", async ({
      page,
    }) => {
      await page.goto("/projects/project-basa");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const pattern = "**/?term=*";
      await page.route(pattern, async (route) => {
        await held;
        await route.continue();
      });
      try {
        await page.locator(".public-brand").click();
        await expect(page.locator(".public-loader--portal")).toBeVisible();
      } finally {
        release();
        await page.unrouteAll({ behavior: "wait" });
      }
      await expect(page).toHaveURL(/\/\?term=/);
      await expect(page.locator(".public-loader--portal")).toHaveCount(0);
    });

    test("footer plays a timed stagger once and keeps feedback parking", async ({ page }) => {
      const footer = page.locator(".public-footer");
      await expect(footer).toHaveAttribute("data-footer-reveal", "armed");
      const initial = await footer.evaluate((node) => ({
        opacity: Number(getComputedStyle(node).opacity),
        y: new DOMMatrix(getComputedStyle(node).transform).m42,
      }));
      expect(initial.opacity).toBeCloseTo(0.72, 2);
      expect(initial.y).toBeCloseTo(48, 0);
      await footer.evaluate((node) => node.scrollIntoView({ block: "end", behavior: "instant" }));
      await expect(footer).toHaveAttribute("data-footer-reveal", "revealed");
      const timings = await footer.evaluate((node) =>
        [
          node,
          node.querySelector(".public-footer-kicker")!,
          ...node.querySelectorAll(".reveal-line > span"),
          node.querySelector(".public-footer-bottom")!,
        ].map((el) => el.getAnimations().map((a) => a.effect!.getTiming())),
      );
      expect(timings.map((group) => group[0]?.delay)).toEqual([0, 120, 200, 300, 420]);
      expect(timings.map((group) => group[0]?.duration)).toEqual([760, 420, 640, 640, 420]);
      await expect(footer).toHaveCSS("opacity", "1");
      await expect(footer).toHaveCSS("transform", "none");
      await expect(page.locator("body")).toHaveAttribute("data-footer-in-view", "true");
      await page.waitForTimeout(1000);
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      await expect(page.locator("body")).not.toHaveAttribute("data-footer-in-view");
      await footer.evaluate((node) => node.scrollIntoView({ block: "end", behavior: "instant" }));
      expect(
        await footer.evaluate(
          (node) =>
            node
              .getAnimations({ subtree: true })
              .filter((animation) => animation.playState === "running").length,
        ),
      ).toBe(0);
      await expect(footer).toHaveCSS("opacity", "1");
    });

    test("reduced motion leaves footer final and glow transitions disabled", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.reload();
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      const footer = page.locator(".public-footer");
      await expect(footer).toHaveCSS("opacity", "1");
      expect(
        await footer.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).isIdentity),
      ).toBe(true);
      expect(await footer.evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0);
      await page.evaluate(() => scrollTo({ top: 1300, behavior: "instant" }));
      await page.locator(".public-brand").click();
      await expect.poll(() => page.evaluate(() => scrollY), { timeout: 1500 }).toBe(0);
      await expect(page.locator(".public-loader--portal")).toHaveCount(0);
      expect(
        await page
          .locator(".public-header-surface")
          .evaluate((node) => getComputedStyle(node, "::before").transitionDuration),
      ).toBe("0s");
    });

    test("a footer already in view at hydration reveals immediately", async ({ page }) => {
      await page.setViewportSize({ width, height: 12000 });
      await page.goto("/contact");
      expect(
        await page
          .locator(".public-footer")
          .evaluate((node) => node.getBoundingClientRect().bottom < innerHeight),
      ).toBe(true);
      await expect(page.locator(".public-footer")).toHaveAttribute(
        "data-footer-reveal",
        /revealed|complete/,
      );
      await expect(page.locator(".public-footer")).toHaveAttribute(
        "data-footer-reveal",
        "complete",
      );
      await expect(page.locator(".public-footer")).toHaveCSS("opacity", "1");
    });

    test("footer is fully visible without JavaScript", async ({ browser }) => {
      const context = await browser.newContext({
        javaScriptEnabled: false,
        viewport: { width, height: 900 },
      });
      const page = await context.newPage();
      try {
        await page.goto("http://localhost:3002/");
        const footer = page.locator(".public-footer");
        await expect(footer).not.toHaveAttribute("data-footer-reveal");
        await expect(footer).toHaveCSS("opacity", "1");
        await expect(footer).toHaveCSS("transform", "none");
        await expect(footer.locator(".public-footer-kicker")).toHaveCSS("opacity", "1");
        await expect(footer.locator(".reveal-line > span").first()).toHaveCSS("transform", "none");
      } finally {
        await context.close();
      }
    });
  });
}
