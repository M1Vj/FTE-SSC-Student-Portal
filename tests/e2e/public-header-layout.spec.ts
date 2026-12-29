import { expect, test } from "@playwright/test";

// FTE-COMP-01: cover both sides of the narrow and desktop grid boundaries,
// including the reported semester/theme collision at 502 × 757.
for (const width of [480, 481, 502, 640, 820, 1120, 1121]) {
  for (const top of [0, 400]) {
    test(`semester controls stay independent at ${width}px, scroll ${top}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 757 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/events?term=ay-2026-2027-first-semester");
      const header = page.locator("header.public-site-header");
      const semester = header.locator(".term-selector-trigger");
      const theme = page.locator("html");
      const listbox = page.getByRole("listbox");
      await expect(header).toHaveAttribute("data-public-shell-ready", "true");
      await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), top);
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(top);

      await expect
        .poll(() =>
          header.evaluate((el) => {
            const controls = [
              ...el.querySelectorAll<HTMLElement>(
                ".public-brand, .public-nav a, .term-selector-trigger, .public-theme-toggle, .public-access-link, .public-menu-trigger",
              ),
            ]
              .map((node) => ({ node, rect: node.getBoundingClientRect() }))
              .filter(({ rect }) => rect.width > 0 && rect.height > 0);
            return controls.every(({ node, rect }, index) => {
              const inViewport = rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0;
              const hitsSelf = node.contains(
                document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
              );
              const nonoverlapping = controls.slice(index + 1).every(({ rect: other }) => {
                const overlapWidth =
                  Math.min(rect.right, other.right) - Math.max(rect.left, other.left);
                const overlapHeight =
                  Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top);
                return overlapWidth <= 0 || overlapHeight <= 0;
              });
              return inViewport && hitsSelf && nonoverlapping;
            });
          }),
        )
        .toBe(true);

      const originalTheme = await theme.getAttribute("data-theme");
      const semesterBox = await semester.boundingBox();
      expect(semesterBox).not.toBeNull();
      // A raw center click must open the semester itself; locator.click's
      // actionability retry must not hide another control intercepting it.
      await page.mouse.click(
        semesterBox!.x + semesterBox!.width / 2,
        semesterBox!.y + semesterBox!.height / 2,
      );
      await expect(listbox).toBeVisible();
      await expect(semester).toHaveAttribute("aria-expanded", "true");
      await expect(theme).toHaveAttribute("data-theme", originalTheme!);
      await expect(listbox.getByRole("option", { selected: true })).toHaveCount(1);

      const alternative = listbox.getByRole("option", { selected: false }).first();
      const selectedLabel = await alternative.locator(".term-selector-option-label").innerText();
      await alternative.click();
      await expect(listbox).toBeHidden();
      await expect(page).toHaveURL(/\/\?term=(?!ay-2026-2027-first-semester(?:&|$))[^&]+$/);
      await expect(semester.locator(".term-selector-name-token")).toHaveText(selectedLabel);
      await expect(theme).toHaveAttribute("data-theme", originalTheme!);
      await semester.click();
      await expect(listbox.getByRole("option", { selected: true })).toHaveCount(1);
      await expect(
        listbox.getByRole("option", { selected: true }).locator(".term-selector-option-label"),
      ).toHaveText(selectedLabel);
      await page.keyboard.press("Escape");

      const selectedUrl = page.url();
      await header.locator(".public-theme-toggle").click();
      await expect(theme).not.toHaveAttribute("data-theme", originalTheme!);
      await expect(semester).toHaveAttribute("aria-expanded", "false");
      await expect(listbox).toBeHidden();
      await expect(page).toHaveURL(selectedUrl);
    });
  }
}

test("dark header paint stays on the transformed surface in both states", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Mobile memory policy uses a solid header surface");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("fte-ssc-theme", "dark"));
  await page.goto("/projects");
  const header = page.locator(".public-site-header");
  await expect(header).toHaveAttribute("data-public-shell-ready", "true");
  for (const top of [0, 400]) {
    await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), top);
    await page.waitForTimeout(300);
    expect(await header.evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
    expect(await header.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      "rgba(0, 0, 0, 0)",
    );
    expect(
      await header
        .locator(".public-header-surface")
        .evaluate((el) => getComputedStyle(el).backgroundImage),
    ).toContain("rgba(8, 20, 38, 0.97)");
  }
});

test("the header has no outline over the hero at the top and regains it once scrolled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const header = page.locator(".public-site-header");
  await expect(header).toHaveAttribute("data-public-shell-ready", "true");
  const surfaceBorder = () =>
    header.locator(".public-header-surface").evaluate((el) => getComputedStyle(el).borderTopColor);
  await expect(header).toHaveAttribute("data-over-hero", "true");
  expect(await surfaceBorder()).toBe("rgba(0, 0, 0, 0)");
  await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
  await expect(header).toHaveAttribute("data-over-hero", "true");
  await expect.poll(surfaceBorder).toBe("rgba(255, 255, 255, 0.16)");
});

for (const width of [1440, 1120, 820, 390]) {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`header threshold crossings keep layout and hit targets at ${width}, ${reducedMotion}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion });
      await page.goto("/projects");
      const header = page.locator("header.public-site-header");
      await expect(header).toHaveAttribute("data-public-shell-ready", "true");
      if (reducedMotion === "reduce") {
        const durations = await header
          .locator(".public-header-surface, .public-brand, .public-nav, .public-header-actions")
          .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).transitionDuration));
        expect(durations).toEqual(["0s", "0s", "0s", "0s"]);
      }
      await page.waitForTimeout(700);
      const boxes = await header.evaluate((el) => {
        const nodes = [
          el as HTMLElement,
          ...(el as HTMLElement).querySelectorAll<HTMLElement>(
            ".public-header-inner, .public-brand, .public-nav, .public-header-actions",
          ),
        ];
        return nodes.map((node) => [
          node.offsetLeft,
          node.offsetTop,
          node.offsetWidth,
          node.offsetHeight,
        ]);
      });
      const result = await header.evaluate(async (el) => {
        const sources: string[] = [];
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { sources: { node?: Node }[] };
            for (const { node } of shift.sources)
              if (node instanceof Element && (node === el || el.contains(node)))
                sources.push(node.className);
          }
        });
        observer.observe({ type: "layout-shift" });
        for (const y of [400, 0, 400, 0, 400]) {
          scrollTo({ top: y, behavior: "instant" });
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        observer.disconnect();
        const nodes = [
          el as HTMLElement,
          ...(el as HTMLElement).querySelectorAll<HTMLElement>(
            ".public-header-inner, .public-brand, .public-nav, .public-header-actions",
          ),
        ];
        return {
          sources,
          boxes: nodes.map((node) => [
            node.offsetLeft,
            node.offsetTop,
            node.offsetWidth,
            node.offsetHeight,
          ]),
          hitTargets: [
            ...el.querySelectorAll<HTMLElement>(
              ".public-brand, .public-nav a, .term-selector-trigger, .public-theme-toggle, .public-access-link, .public-menu-trigger",
            ),
          ]
            .filter((node) => node.getBoundingClientRect().width > 0)
            .map((node) => {
              const r = node.getBoundingClientRect();
              return node.contains(
                document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
              );
            }),
          running: nodes
            .flatMap((node) => node.getAnimations())
            .filter((animation) => animation.playState === "running").length,
        };
      });
      expect(result.boxes).toEqual(boxes);
      expect(result.sources).toEqual([]);
      expect(result.hitTargets.every(Boolean)).toBe(true);
      expect(result.running).toBe(0);
      for (const y of [400, 0]) {
        await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y);
        await page.waitForTimeout(300);
        const theme = await page.locator("html").getAttribute("data-theme");
        await header.locator(".public-theme-toggle").click();
        await expect(page.locator("html")).not.toHaveAttribute("data-theme", theme!);
        await header.locator(".term-selector-trigger").click();
        await expect(page.getByRole("listbox")).toBeVisible();
        await page.keyboard.press("Escape");
        if (width < 1121) {
          await header.locator(".public-menu-trigger").click();
          await expect(header.locator("[data-public-menu]")).toBeVisible();
          if (width <= 480) {
            await header.locator(".public-mobile-admin-trigger").click();
            await expect(page.getByRole("dialog", { name: "Admin sign in" })).toBeVisible();
            await page.keyboard.press("Escape");
            continue;
          }
          await page.keyboard.press("Escape");
        }
        await header.locator(".public-access-link").click();
        await expect(page.getByRole("dialog", { name: "Admin sign in" })).toBeVisible();
        await page.keyboard.press("Escape");
      }
      if (width > 1120) {
        const links = await header.locator(".public-nav a").evaluateAll((nodes) =>
          nodes.map((node) => {
            const link = node as HTMLAnchorElement;
            return { label: link.textContent!.trim(), href: link.href, hash: link.hash };
          }),
        );
        for (const y of [0, 400]) {
          for (const { label, href, hash } of links) {
            await page.goto("/projects");
            await expect(header).toHaveAttribute("data-public-shell-ready", "true");
            await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y);
            await page.waitForTimeout(300);
            await header
              .locator(".public-nav")
              .getByRole("link", { name: label, exact: true })
              .click();
            await expect(page).toHaveURL(href);
            if (hash) {
              await expect(page.locator(hash)).toBeInViewport();
            } else {
              await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
            }
          }
        }
      }
      for (const y of [0, 400]) {
        await page.goto("/projects");
        await expect(header).toHaveAttribute("data-public-shell-ready", "true");
        await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y);
        await page.waitForTimeout(300);
        await header.locator(".public-brand-mark").click();
        await expect(page).toHaveURL(/\/\?term=/);
      }
    });
  }
}

for (const width of [1440, 390])
  test(`legacy redirects land once before the board becomes visible at ${width}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const hash = location.hash.slice(1);
      const id = ["records", "reports"].includes(hash) ? "documents" : hash;
      const samples: {
        y: number;
        visible: boolean;
        correct: boolean;
        concealedOpacity: string | null;
      }[] = [];
      Object.assign(window, { __landingSamples: samples });
      const end = performance.now() + 6000;
      const tick = () => {
        const shell = document.querySelector(".reference-shell");
        const r = document.getElementById(id)?.getBoundingClientRect();
        samples.push({
          y: scrollY,
          visible: !!shell && getComputedStyle(shell).visibility === "visible",
          correct: !!r && r.top >= 76 && r.top < innerHeight,
          concealedOpacity:
            shell && document.documentElement.dataset.initialSectionHash
              ? getComputedStyle(shell).opacity
              : null,
        });
        if (performance.now() < end) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    for (const [route, section] of [
      ["funds", "funds"],
      ["records", "documents"],
      ["reports", "documents"],
      ["board-team", "officers"],
    ]) {
      const response = await page.goto(`/${route}?term=ay-2025-2026-second-semester`);
      expect(response?.request().redirectedFrom()).not.toBeNull();
      await expect(page.locator("html")).not.toHaveAttribute("data-initial-section-hash");
      await page.waitForTimeout(2000);
      await expect(page.locator(`#${section}`)).toBeInViewport();
      const samples = await page.evaluate(
        () =>
          (
            window as unknown as {
              __landingSamples: {
                y: number;
                visible: boolean;
                correct: boolean;
                concealedOpacity: string | null;
              }[];
            }
          ).__landingSamples,
      );
      const visible = samples.filter((sample) => sample.visible);
      expect(visible.length).toBeGreaterThan(0);
      expect(visible.every((sample) => sample.correct)).toBe(true);
      expect(
        samples.every(
          (sample) => sample.concealedOpacity === null || sample.concealedOpacity === "0",
        ),
      ).toBe(true);
      expect(
        samples.filter((sample, i) => i && Math.abs(sample.y - samples[i - 1].y) > 1),
      ).toHaveLength(1);
    }
  });

for (const width of [390, 820]) {
  test(`native navigation remains usable when scripts fail at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/_next/static/**/*.js", (route) => route.abort());
    await page.goto("/");
    const header = page.locator("header.public-site-header");
    const projects = header.getByRole("link", { name: "Projects", exact: true });
    await expect(projects).toBeVisible();
    await projects.click({ timeout: 10_000 });
    await expect(page).toHaveURL(/#projects$/);
    await expect(page.locator("#projects")).toBeInViewport();
  });
}

test("a deep link remains readable when client bundles fail", async ({ page }) => {
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.goto("/funds");
  await expect
    .poll(() => page.locator("html").getAttribute("data-initial-section-hash"), {
      timeout: 12_000,
    })
    .toBeNull();
  await expect(page.locator("#funds")).toBeInViewport();
  await expect(page.locator(".reference-shell")).toBeVisible();
});
