import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

const currentTerm = "ay-2026-2027-first-semester";
const midyearTerm = "ay-2025-2026-midyear";

const publicRoutes = ["/", `/projects/project-basa?term=${currentTerm}`, "/access"] as const;

const adminRoutes = [
  "/admin",
  "/admin/finances",
  "/admin/projects",
  "/admin/officers",
  "/admin/records",
  "/admin/messages",
] as const;

const obsoletePresentationText = /\b(?:mock|sample|synthetic|demo|prototype)(?:[-\s]data)?\b/i;

async function settle(page: Page, route: string) {
  const target = new URL(route, "http://localhost:3000");
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("load");
  await expect
    .poll(() => new URL(page.url()).pathname, { message: `navigation did not settle for ${route}` })
    .toBe(target.pathname);
  await expect(page.locator("body")).toBeVisible();
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(
    dimensions.scrollWidth,
    `${label} should not overflow horizontally (${dimensions.scrollWidth}px > ${dimensions.viewportWidth}px)`,
  ).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
}

test.describe("current route regressions", () => {
  test("canonical public and admin shells render without horizontal overflow", async ({ page }) => {
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const route of publicRoutes) {
        await settle(page, route);
        await expectNoHorizontalOverflow(page, `${route} at ${width}px`);
      }
    }
    expect(await adminLogin(page)).toBe(true);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const route of adminRoutes) {
        await settle(page, route);
        await expectNoHorizontalOverflow(page, `${route} at ${width}px`);
      }
    }
  });

  test("canonical root and footer links resolve or target an existing same-page anchor", async ({
    page,
    request,
  }) => {
    await settle(page, `/?term=${currentTerm}`);

    const currentUrl = new URL(page.url());
    const links = await page.locator("a").evaluateAll((elements) =>
      elements.map((element) => ({
        href: (element as HTMLAnchorElement).href,
        inFooter: Boolean(element.closest("footer")),
      })),
    );
    const footerLinks = links.filter((link) => link.inFooter);
    // Brand, four sections and Events, four student services, three legal links.
    expect(footerLinks).toHaveLength(13);

    const footer = page.locator("footer.public-footer");
    await footer.scrollIntoViewIfNeeded();
    const footerBrand = footer.getByRole("link", {
      name: "FTE SSC Student Portal home",
    });
    await expect(footerBrand).toBeVisible();
    const footerBrandUrl = new URL((await footerBrand.getAttribute("href")) ?? "", currentUrl);
    expect(footerBrandUrl.origin).toBe(currentUrl.origin);
    expect(footerBrandUrl.pathname).toBe("/");
    expect(footerBrandUrl.searchParams.get("term")).toBe(currentTerm);

    const footerNavigation = footer.getByRole("navigation", {
      name: "Legal and contact links",
    });
    const footerRoutes = [
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Contact", "/contact"],
    ] as const;
    for (const [label, pathname] of footerRoutes) {
      const link = footerNavigation.getByRole("link", { name: label, exact: true });
      await expect(link).toBeVisible();
      const href = await link.getAttribute("href");
      expect(href).toBeTruthy();
      const destination = new URL(href!, currentUrl);
      expect(destination.origin).toBe(currentUrl.origin);
      expect(destination.pathname).toBe(pathname);
      expect(destination.searchParams.get("term")).toBe(currentTerm);
    }

    // The floating launcher opens the feedback dialog; the footer links to the
    // Feedback page. Scroll the footer back out of view first — the launcher
    // parks while the footer overlaps its corner.
    await page.evaluate(() => window.scrollTo({ top: 0 }));
    const feedback = page.locator("#feedback");
    await expect(feedback).toBeVisible();
    await expect(feedback).toBeEnabled();
    await expect(feedback).toHaveAttribute("aria-haspopup", "dialog");
    await expect(feedback).toHaveAttribute("aria-controls", "public-feedback-dialog");

    for (const { href, inFooter } of links) {
      const linkUrl = new URL(href, currentUrl);
      if (!/^https?:$/u.test(linkUrl.protocol) || linkUrl.origin !== currentUrl.origin) continue;

      const samePageAnchor =
        linkUrl.pathname === currentUrl.pathname &&
        linkUrl.search === currentUrl.search &&
        Boolean(linkUrl.hash);
      if (samePageAnchor) {
        const targetId = decodeURIComponent(linkUrl.hash.slice(1));
        const targetExists = await page.evaluate(
          (id) => Boolean(document.getElementById(id)),
          targetId,
        );
        expect(targetExists, `${href} should target a rendered element`).toBe(true);
        continue;
      }

      const response = await request.get(`${linkUrl.pathname}${linkUrl.search}`, {
        maxRedirects: 0,
      });
      expect(
        response.status(),
        `${inFooter ? "footer " : ""}${href} should not be a dead same-origin link`,
      ).toBeLessThan(400);
    }

    for (const { href } of footerLinks) {
      const linkUrl = new URL(href, currentUrl);
      if (!/^https?:$/u.test(linkUrl.protocol) || linkUrl.origin !== currentUrl.origin) continue;
      const isCurrentAnchor =
        linkUrl.pathname === currentUrl.pathname &&
        linkUrl.search === currentUrl.search &&
        Boolean(linkUrl.hash);
      if (isCurrentAnchor) continue;
      const response = await request.get(`${linkUrl.pathname}${linkUrl.search}`, {
        maxRedirects: 0,
      });
      expect(response.status(), `${href} should resolve from the footer`).toBeLessThan(400);
    }
  });

  test("project stories keep titles and unavailable evidence term-scoped", async ({
    page,
    request,
  }) => {
    await settle(page, `/projects/project-basa?term=${currentTerm}`);
    await expect(
      page.getByRole("heading", {
        name: "Project Basa — Reading Corners for Future Teachers",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator("[data-project-story-page]")).toHaveAttribute(
      "data-term",
      currentTerm,
    );
    await expect(page.locator(".public-project-story-state")).toHaveText("Completed");

    await settle(page, `/projects/project-basa?term=${midyearTerm}`);
    await expect(
      page.getByRole("heading", { name: "No story for this semester", exact: true }),
    ).toBeVisible();
    await expect(page.locator("[data-project-story-page]")).toHaveAttribute(
      "data-term",
      midyearTerm,
    );
    await expect(page.locator(".public-project-story-unavailable")).toContainText(
      "It may be posted under a different semester.",
    );
    await expect(page.getByRole("link", { name: "Back to Projects", exact: true })).toHaveAttribute(
      "href",
      `/?term=${midyearTerm}#projects`,
    );

    const unknownStory = await request.get(`/projects/not-a-project?term=${currentTerm}`);
    expect(unknownStory.status()).toBe(404);
  });

  test("admin content and responsive navigation stay current and truthful", async ({ page }) => {
    expect(await adminLogin(page)).toBe(true);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const route of adminRoutes) {
        await settle(page, route);
        await expect(page.locator("#admin-content")).toBeVisible();
        expect(await page.locator("body").innerText()).not.toMatch(obsoletePresentationText);
      }

      await settle(page, "/admin");
      if (width >= 768) {
        const navigation = page.getByRole("navigation", { name: "Admin sections" });
        await expect(navigation).toBeVisible();
        await expect(navigation.locator('[aria-current="page"]')).toHaveText("Dashboard");
        for (const label of ["Finances", "Projects", "Officers", "Records", "Messages"]) {
          await expect(navigation.getByRole("link", { name: label, exact: true })).toBeVisible();
        }
        await navigation.getByRole("link", { name: "Projects", exact: true }).click();
        await expect(page).toHaveURL(/\/admin\/projects$/u);
        await expect(
          page.getByRole("heading", { level: 1, name: "Projects", exact: true }),
        ).toBeVisible();
      } else {
        const navigation = page.getByRole("navigation", { name: "Admin mobile navigation" });
        await expect(navigation).toBeVisible();
        for (const label of ["Dashboard", "Finances", "Projects", "Records"]) {
          await expect(navigation.getByRole("link", { name: label, exact: true })).toBeVisible();
        }
        await navigation.getByRole("button", { name: "More", exact: true }).click();
        const more = page.getByRole("dialog", { name: "More", exact: true });
        await expect(more).toBeVisible();
        for (const label of ["Officers", "Messages"]) {
          await expect(more.getByRole("link", { name: label, exact: true })).toBeVisible();
        }
        const publicSite = more.getByRole("link", { name: "View public site", exact: true });
        await expect(publicSite).toBeVisible();
        await expect(publicSite).toHaveAttribute("href", "/");
        await more.getByRole("link", { name: "Officers", exact: true }).click();
        await expect(page).toHaveURL(/\/admin\/officers$/u);
        await expect(page.getByRole("heading", { name: "Officers", exact: true })).toBeVisible();
      }
    }
  });

  test("root server rendering keeps the supported security headers", async ({ request }) => {
    const response = await request.get(`/?term=${currentTerm}`);
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(headers["content-security-policy"]).toContain("object-src 'self'");

    const serverMarkup = await response.text();
    expect(serverMarkup).toContain('id="main-content"');
    expect(serverMarkup).toContain('class="public-footer"');
  });

  test("reduced motion leaves the hero still and key mobile controls touch-sized", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await settle(page, `/?term=${currentTerm}`);
    await expect(page.locator(".council-opening")).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator(".council-opening")
          .evaluate(
            (hero) =>
              hero
                .getAnimations({ subtree: true })
                .filter((animation) => animation.playState === "running" || animation.pending)
                .length,
          ),
      )
      .toBe(0);

    for (const control of [
      page.locator(
        "header.public-site-header:not(.public-navigation-fallback) .term-selector-trigger",
      ),
      page.locator(
        "header.public-site-header:not(.public-navigation-fallback) button.public-menu-trigger",
      ),
      page.getByRole("button", { name: "Next event", exact: true }),
    ]) {
      await expect(control).toBeVisible();
      const box = await control.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});
