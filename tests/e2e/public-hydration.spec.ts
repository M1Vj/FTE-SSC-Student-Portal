import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { buildDocumentActionsBundle } from "./helpers/document-actions-harness";
import { actionFixtureRecord, actionFixtureTerm } from "../fixtures/document-actions";
const inventory = JSON.parse(
  readFileSync(new URL("../../src/domain/withheld-document-assets.json", import.meta.url), "utf8"),
) as { files: Array<{ urlPath: string }> };

const term = "ay-2026-2027-first-semester";
const base = process.env.HYD_PRODUCTION_ORIGIN ?? "http://localhost:3002";
if (!["http://localhost:3002", "http://localhost:3007"].includes(base))
  throw new Error("HYD only exercises the shared sandbox and its local production build.");
const routes = [
  "/",
  "/projects",
  `/projects/project-basa?term=${term}`,
  "/events",
  `/events/future-teachers-learning-day?term=${term}`,
  `/?term=${term}#funds`,
];

async function ready(page: Page, timeout = 5_000) {
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible({ timeout });
  await page.evaluate(() => document.fonts.ready);
}

let documentActionsBundle: string;
const actionFixturePath = "/__test/document-actions";

async function openSyntheticDocument(page: Page) {
  // Read the real application styles/fonts before moving to a local-only harness.
  // The actual-page hydration and withheld-record tests remain separate below.
  await page.goto(`${base}/?term=${term}#documents`);
  await ready(page);
  const styles = await page
    .locator('link[rel="stylesheet"], style')
    .evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(""));
  const attributes = await page.locator("html").evaluate((node) => ({
    theme: node.getAttribute("data-theme"),
    className: node.getAttribute("class") ?? "",
    style: node.getAttribute("style"),
  }));
  const externalRequests: string[] = [];
  await page.route("https://documents.example.invalid/**", async (route) => {
    externalRequests.push(route.request().url());
    await route.abort();
  });
  await page.route(`${base}${actionFixturePath}**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><main class="public-experience reference-shell"><div id="document-actions-fixture-root"></div></main></body></html>`,
    }),
  );
  await page.goto(`${base}${actionFixturePath}?term=${actionFixtureTerm.slug}`);
  await page.locator("html").evaluate((node, attributes) => {
    if (attributes.theme) node.setAttribute("data-theme", attributes.theme);
    if (attributes.style) node.setAttribute("style", attributes.style);
    node.setAttribute("class", attributes.className);
  }, attributes);
  await page.addScriptTag({ content: documentActionsBundle });
  await page.evaluate(() => {
    (
      window as unknown as { DocumentActionsFixture: { mount: () => void } }
    ).DocumentActionsFixture.mount();
  });
  const trigger = page.getByRole("button", {
    name: `View document for ${actionFixtureRecord.title}`,
    exact: true,
  });
  await expect(trigger).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-fixture-error");
  await page.evaluate(() => document.fonts.ready);
  await trigger.click();
  const dialog = page.locator("dialog.public-document-viewer-dialog[open]");
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  await expect(dialog.getByRole("link", { name: /^Open original file/ })).toHaveAttribute(
    "href",
    actionFixtureRecord.filePath!,
  );
  await expect(dialog.getByRole("link", { name: /Download file/ })).toHaveAttribute(
    "href",
    actionFixtureRecord.filePath!,
  );
  await expect(dialog.locator("iframe")).toHaveCount(0);
  expect(externalRequests).toEqual([]);
  return { dialog, externalRequests };
}

async function shot(page: Page, name: string) {
  const directory = "tmp/admin-loop/shots-HYD";
  await mkdir(directory, { recursive: true });
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => {
          const timing = animation.effect?.getComputedTiming();
          return timing && Number.isFinite(timing.endTime) && animation.playState === "running";
        })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
  await page.screenshot({ path: `${directory}/${name}.png`, caret: "initial" });
}

async function decoration(target: Locator) {
  return target.evaluate((node) => {
    const s = getComputedStyle(node);
    return {
      line: s.textDecorationLine,
      thickness: s.textDecorationThickness,
      offset:
        Math.round((parseFloat(s.textUnderlineOffset) / parseFloat(s.fontSize)) * 10000) / 10000,
      offsetToken: s.getPropertyValue("--public-card-title-underline-offset").trim(),
      transition: s.transition,
      visible: s.textDecorationColor === s.color,
    };
  });
}

test.describe("HYD public hydration and owner actions", () => {
  test.use({ colorScheme: "dark" });
  test.beforeAll(async () => {
    documentActionsBundle = await buildDocumentActionsBundle();
  });
  test.beforeEach(async ({ page }, info) => {
    const theme = info.title.includes("visual light") ? "light" : "dark";
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((preference) => {
      localStorage.setItem("fte-ssc-theme", preference);
      localStorage.setItem("theme", preference);
    }, theme);
  });

  for (const route of routes) {
    test(`dark preference hydrates without errors: ${route}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (/hydration|hydrated|#418/i.test(message.text())) errors.push(message.text());
      });
      page.on("pageerror", (error) => {
        errors.push(error.message);
      });
      const response = await page.goto(`${base}${route}`);
      expect(response?.status()).toBe(200);
      await ready(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(
        page.getByRole("button", { name: "Switch to light theme", exact: true }),
      ).toBeVisible();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      expect(errors).toEqual([]);
    });
  }

  test("scroll reveals leave independently hydrating boundaries untouched on a slow CPU", async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const errors: string[] = [];
    page.on("console", (message) => {
      if (/hydration|hydrated|#418/i.test(message.text())) errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      const probe = window as typeof window & {
        revealWrites: string[];
        revealAnimationCount: number;
        revealScanCount: number;
      };
      probe.revealWrites = [];
      probe.revealAnimationCount = 0;
      probe.revealScanCount = 0;
      const querySelectorAll = Document.prototype.querySelectorAll;
      Document.prototype.querySelectorAll = function (this: Document, selectors: string) {
        const matches = querySelectorAll.call(this, selectors);
        // ScrollReveal marks itself ready before its deferred first scan. Count the
        // real scan after its synchronous work, even when no animation is eligible.
        if (
          this === document &&
          selectors === ".public-sections > section" &&
          document.documentElement.hasAttribute("data-scroll-reveal-ready")
        ) {
          queueMicrotask(() => {
            probe.revealScanCount += 1;
          });
        }
        return matches;
      } as typeof querySelectorAll;
      const setAttribute = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        if (name === "data-reveal" || name === "data-revealed")
          probe.revealWrites.push(`${this.className}:${name}`);
        return setAttribute.call(this, name, value);
      };
      const setProperty = CSSStyleDeclaration.prototype.setProperty;
      CSSStyleDeclaration.prototype.setProperty = function (name, value, priority) {
        if (name === "--reveal-delay") probe.revealWrites.push(name);
        return setProperty.call(this, name, value, priority);
      };
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (
          Array.isArray(frames) &&
          frames.some((frame) => frame.transform === "translate3d(0, 18px, 0)")
        )
          probe.revealAnimationCount += 1;
        return animate.call(this, frames, options);
      };
    });
    for (const route of [...routes, "/?term=ay-2025-2026-second-semester#documents"]) {
      const response = await page.goto(`${base}${route}`);
      expect(response?.status(), `${route}: public document response`).toBe(200);
      await ready(page, 30_000);
      const mobileRendering = await page.evaluate(
        () => matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)").matches,
      );
      if (mobileRendering) {
        // The memory budget keeps touch pages visible without reveal layers.
        await expect(page.locator("html")).not.toHaveAttribute("data-scroll-reveal-ready");
        expect(
          await page.evaluate(
            () => (window as typeof window & { revealAnimationCount: number }).revealAnimationCount,
          ),
        ).toBe(0);
      } else {
        // Only home has a required positive motion witness. Other routes can
        // correctly scan every target without arming any offscreen animations.
        const witnessRequired = route === "/";
        await expect
          .poll(
            () =>
              page.evaluate((needsAnimation) => {
                const probe = window as typeof window & {
                  revealAnimationCount: number;
                  revealScanCount: number;
                };
                return (
                  probe.revealScanCount > 0 && (!needsAnimation || probe.revealAnimationCount > 0)
                );
              }, witnessRequired),
            {
              timeout: 30_000,
              message: witnessRequired
                ? "Home: initial reveal scan and below-fold animation"
                : `${route}: initial reveal scan completed`,
            },
          )
          .toBe(true);
      }
      await page.locator(".public-footer").scrollIntoViewIfNeeded();
      await expect(page.locator(".public-footer")).toHaveAttribute("data-visible", "true");
      await expect(page.locator(".public-footer [data-reveal]")).toHaveCount(0);
      await expect(page.locator("main [data-reveal]")).toHaveCount(0);
      const writes = await page.evaluate(
        () => (window as typeof window & { revealWrites: string[] }).revealWrites,
      );
      expect(writes, route).toEqual([]);
      expect(errors, route).toEqual([]);
    }
  });

  test("hash landing yields to an external scroll before a queued layout correction", async ({
    page,
    context,
  }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.goto(`${base}/?term=${term}#funds`);
    await ready(page, 30_000);
    await expect(page.locator("html")).not.toHaveAttribute("data-initial-section-hash");
    await expect
      .poll(() => page.locator("#funds").evaluate((node) => node.getBoundingClientRect().top))
      .toBeLessThan(84);
    await expect
      .poll(() => page.locator("#funds").evaluate((node) => node.getBoundingClientRect().top))
      .toBeGreaterThanOrEqual(80);
    await page.evaluate(async () => {
      const main = document.getElementById("main-content")!;
      const pending = main.animate([{ opacity: 1 }, { opacity: 1 }], {
        duration: 1000,
      });
      pending.pause();
      const marker = document.createElement("span");
      main.append(marker);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      document.querySelector(".public-footer")!.scrollIntoView({ behavior: "instant" });
      pending.finish();
      marker.remove();
      pending.cancel();
    });
    await expect(page.locator(".public-footer")).toHaveAttribute("data-visible", "true");
    await expect
      .poll(() =>
        page.locator(".public-footer").evaluate((node) => node.getBoundingClientRect().top),
      )
      .toBeLessThan(900);
    await expect(page).toHaveURL(new RegExp(`#funds$`));
  });

  test("hash landing still corrects late layout changes with and without scroll anchoring", async ({
    page,
  }) => {
    await page.goto(`${base}/?term=${term}#funds`);
    await ready(page, 30_000);
    await expect(page.locator("html")).not.toHaveAttribute("data-initial-section-hash");
    const sectionTop = () =>
      page.locator("#funds").evaluate((node) => node.getBoundingClientRect().top);
    await expect.poll(sectionTop).toBeGreaterThanOrEqual(80);
    await expect.poll(sectionTop).toBeLessThanOrEqual(84);
    await page.evaluate(() => {
      document.getElementById("funds")!.scrollIntoView({ behavior: "instant" });
    });
    await expect.poll(sectionTop).toBeGreaterThanOrEqual(80);
    await expect.poll(sectionTop).toBeLessThanOrEqual(84);
    for (const anchoring of ["auto", "none"]) {
      await page.evaluate((value) => {
        document.documentElement.style.overflowAnchor = value;
        const spacer = document.createElement("div");
        spacer.style.height = "160px";
        document.getElementById("main-content")!.prepend(spacer);
      }, anchoring);
      await expect.poll(sectionTop).toBeGreaterThanOrEqual(80);
      await expect.poll(sectionTop).toBeLessThanOrEqual(84);
    }
  });

  test("canonical term hash landing corrects late layout changes", async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.goto(`${base}/publication/${term}#funds`);
    await ready(page, 30_000);
    const sectionTop = () =>
      page.locator("#funds").evaluate((node) => node.getBoundingClientRect().top);
    await expect.poll(sectionTop).toBeGreaterThanOrEqual(80);
    await expect.poll(sectionTop).toBeLessThanOrEqual(84);
    await page.evaluate(() => {
      document.documentElement.style.overflowAnchor = "none";
      const spacer = document.createElement("div");
      spacer.style.height = "160px";
      document.getElementById("main-content")!.prepend(spacer);
    });
    await expect.poll(sectionTop).toBeGreaterThanOrEqual(80);
    await expect.poll(sectionTop).toBeLessThanOrEqual(84);
  });

  test("initial hash survives the bootstrap fallback before delayed hydration", async ({
    page,
    context,
  }) => {
    test.setTimeout(60_000);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2200));
      await route.continue();
    });
    await page.goto(`${base}/?term=${term}#funds`);
    await ready(page, 30_000);
    const sectionTop = () =>
      page.locator("#funds").evaluate((node) => node.getBoundingClientRect().top);
    await expect.poll(sectionTop).toBeGreaterThanOrEqual(80);
    await expect.poll(sectionTop).toBeLessThanOrEqual(84);
    await expect(page).toHaveURL(new RegExp(`#funds$`));
    await expect(page.locator("html")).not.toHaveAttribute("data-initial-section-hash");
    await expect(page.locator("html")).not.toHaveAttribute("data-pending-section-hash");
  });

  test("P25 project title hover and keyboard focus reuse the event underline", async ({
    page,
  }, info) => {
    await page.goto(base);
    await ready(page);
    const event = page.locator(".event-hero-story").first();
    await page.keyboard.press("Tab");
    await event.focus();
    await expect.poll(() => decoration(event)).toMatchObject({ visible: true });
    const eventStyle = await decoration(event);
    const project = page.locator('.project-card-title-link:not([tabindex="-1"])').first();
    const projectText = project.locator("span").first();
    await project.scrollIntoViewIfNeeded();
    // Scroll reveals can move the title after the first pointer placement.
    await expect
      .poll(async () => {
        await project.hover();
        return {
          hovered: await project.evaluate((node) => node.matches(":hover")),
          ...(await decoration(projectText)),
        };
      })
      .toEqual({ hovered: true, ...eventStyle });
    await page.mouse.move(0, 0);
    await project.focus();
    await expect.poll(() => decoration(projectText)).toEqual(eventStyle);
    await shot(page, `${info.project.name}-dark-project-carousel`);
    await page.goto(`${base}/projects`);
    await ready(page);
    const card = page
      .locator(".all-projects-card")
      .filter({ has: page.locator(".all-projects-link") })
      .first();
    const title = card.locator("h2");
    await expect
      .poll(async () => {
        await card.hover();
        return {
          hovered: await card.evaluate((node) => node.matches(":hover")),
          ...(await decoration(title)),
        };
      })
      .toEqual({ hovered: true, ...eventStyle });
    await page.mouse.move(0, 0);
    await card.locator(".all-projects-link").focus();
    await expect.poll(() => decoration(title)).toEqual(eventStyle);
    await shot(page, `${info.project.name}-dark-project-list`);
  });

  test("P26 synthetic external original and Copy link keep matched styling on success", async ({
    page,
  }, info) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            (window as Window & { hydCopied?: string }).hydCopied = text;
          },
        },
      });
    });
    const { dialog, externalRequests } = await openSyntheticDocument(page);
    const original = dialog.getByRole("link", { name: /^Open original file/ });
    const copy = dialog.getByRole("button", { name: "Copy link", exact: true });
    await expect(original).toBeVisible();
    await expect(copy).toBeVisible();
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    const style = (target: Locator) =>
      target.evaluate((node) => {
        const s = getComputedStyle(node);
        return {
          height: s.height,
          radius: s.borderRadius,
          family: s.fontFamily,
          size: s.fontSize,
          weight: s.fontWeight,
          lineHeight: s.lineHeight,
          padding: s.padding,
          color: s.color,
          background: s.backgroundColor,
          border: s.border,
          gap: s.gap,
        };
      });
    expect(await style(copy)).toEqual(await style(original));
    await expect(copy.locator("svg")).toBeVisible();
    const width = await copy.evaluate((node) => node.getBoundingClientRect().width);
    await shot(page, `${info.project.name}-dark-document-copy`);
    await copy.click();
    const copied = dialog.getByRole("button", { name: "Copied", exact: true });
    await expect(copied).toBeVisible();
    expect(await copied.evaluate((node) => node.getBoundingClientRect().width)).toBe(width);
    await expect
      .poll(() => page.evaluate(() => (window as Window & { hydCopied?: string }).hydCopied))
      .toBe(
        `${base}${actionFixturePath}?term=${actionFixtureTerm.slug}#records-${actionFixtureRecord.id}`,
      );
    expect(externalRequests).toEqual([]);
    await shot(page, `${info.project.name}-dark-document-copied`);
  });

  test("circle alignment inherits root offsets without mutating React surfaces", async ({
    page,
  }) => {
    await page.goto(base);
    await ready(page);
    await expect
      .poll(() =>
        page.evaluate(() => {
          return [
            [".home-hero .event-hero", ".home-hero-copy", "--circle-copy-center-hero"],
            [".public-footer", ".public-footer-signature", "--circle-copy-center-footer"],
          ].every(([selector, copySelector, variable]) => {
            const surface = document.querySelector<HTMLElement>(selector);
            const copy = surface?.querySelector<HTMLElement>(copySelector);
            if (!surface || !copy) return false;
            const s = surface.getBoundingClientRect(),
              c = copy.getBoundingClientRect();
            const center = c.left + c.width / 2 - s.left - surface.clientLeft;
            const measured = parseFloat(document.documentElement.style.getPropertyValue(variable));
            const offset = parseFloat(
              document.documentElement.style.getPropertyValue(variable.replace("center", "offset")),
            );
            return (
              Math.abs(measured - center) < 1 &&
              Math.abs(offset - (center - surface.clientWidth / 2)) < 1 &&
              Math.abs(
                parseFloat(getComputedStyle(surface, "::after").left) - surface.clientWidth / 2,
              ) < 1 &&
              !surface.style.getPropertyValue("--circle-copy-center") &&
              !surface.style.getPropertyValue(variable)
            );
          });
        }),
      )
      .toBe(true);
  });

  test("stored dark survives a light system preference, then follows a theme toggle", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(base);
    await ready(page);
    const toggle = page.getByRole("button", { name: "Switch to light theme", exact: true });
    await expect(toggle).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(
      page.getByRole("button", { name: "Switch to dark theme", exact: true }),
    ).toBeVisible();
    await page.reload();
    // The init script intentionally restores dark before every navigation.
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  test("feedback term links hydrate without URL-dependent initial markup", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (/hydration|hydrated|#418/i.test(message.text())) errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/feedback?term=${term}`);
    await ready(page);
    await expect(page.getByRole("link", { name: "Return to the Student Portal" })).toHaveAttribute(
      "href",
      `/?term=${term}`,
    );
    expect(errors).toEqual([]);
  });

  test("withheld document keeps metadata sharing without file actions or requests", async ({
    page,
  }) => {
    const withheldPaths = new Set(inventory.files.map((file) => file.urlPath.toLowerCase()));
    const assetRequests: string[] = [];
    page.on("request", (request) => {
      if (withheldPaths.has(new URL(request.url()).pathname.toLowerCase()))
        assetRequests.push(request.url());
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            (window as Window & { hydCopied?: string }).hydCopied = text;
          },
        },
      });
    });
    await page.goto(`${base}/?term=${term}#documents`);
    await ready(page);
    const row = page.locator('#documents [data-document-file="withheld"]').first();
    await expect(row).toBeVisible();
    const anchor = await row.getAttribute("id");
    expect(anchor).toBeTruthy();
    const trigger = row.getByRole("button", { name: /^View document for/ });
    for (let reopen = 0; reopen < 2; reopen++) {
      await trigger.click();
      const dialog = page.locator("dialog.public-document-viewer-dialog[open]");
      await expect(dialog).toHaveAttribute("data-morph-phase", "open");
      await expect(dialog).toContainText("Supporting document unavailable pending verification.");
      await expect(
        dialog.getByRole("link", { name: /Open original file|Download file/ }),
      ).toHaveCount(0);
      await expect(dialog.locator("iframe")).toHaveCount(0);
      await dialog.getByRole("button", { name: "Copy link", exact: true }).click();
      await expect(dialog.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => (window as Window & { hydCopied?: string }).hydCopied))
        .toBe(`${base}/?term=${term}#${anchor}`);
      await dialog.getByRole("button", { name: "Close document preview", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      expect(assetRequests).toEqual([]);
    }
  });

  test("P26 rejected clipboard writes keep Copy link feedback", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async () => {
            throw new Error("Clipboard unavailable");
          },
        },
      });
    });
    await page.goto(`${base}/?term=${term}#documents`);
    await ready(page);
    await page
      .locator("#documents")
      .getByRole("button", { name: /^View document for/ })
      .first()
      .click();
    const dialog = page.locator("dialog.public-document-viewer-dialog[open]");
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    const copy = dialog.getByRole("button", { name: "Copy link", exact: true });
    await copy.click();
    await expect(
      page.getByText("Could not copy. You can copy the link from your address bar.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(copy).toBeEnabled();
    await expect(dialog.getByRole("button", { name: "Copied", exact: true })).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    for (const width of [1440, 834, 390, 320]) {
      test(`visual ${theme} ${width} owner actions preserve layout`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(base);
        await ready(page);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const prefix = `${width}-${theme}`;
        await shot(page, `${prefix}-header`);
        const project = page.locator('.project-card-title-link:not([tabindex="-1"])').first();
        await project.scrollIntoViewIfNeeded();
        await project.hover();
        await shot(page, `${prefix}-carousel`);
        await page.goto(`${base}/projects`);
        await ready(page);
        const card = page.locator(".all-projects-card").first();
        await page.keyboard.press("Tab");
        await card.locator(".all-projects-link").focus();
        await card
          .locator("h2")
          .evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
        await expect.poll(() => decoration(card.locator("h2"))).toMatchObject({ visible: true });
        await shot(page, `${prefix}-list`);
        const { dialog, externalRequests } = await openSyntheticDocument(page);
        const original = dialog.getByRole("link", { name: /^Open original file/ });
        const copy = dialog.getByRole("button", { name: "Copy link", exact: true });
        await expect
          .poll(() => copy.evaluate((node) => getComputedStyle(node).height))
          .toBe(await original.evaluate((node) => getComputedStyle(node).height));
        await shot(page, `${prefix}-copy`);
        expect(externalRequests).toEqual([]);
      });
    }
  }
});
