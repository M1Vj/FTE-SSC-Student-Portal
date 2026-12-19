import { expect, test, type Page } from "@playwright/test";

// Lane B regression test: opening /projects/<slug> from a carousel title must
// show every detail card immediately, without scrolling. The reveal gate used
// to leave the story body (and its sections) hidden after client navigation
// until the user scrolled.
const TERM = "ay-2026-2027-first-semester";

async function opacitySnapshot(page: Page) {
  return page.evaluate(() => {
    const sections = Array.from(document.querySelectorAll(".public-project-detail-section"));
    const wrap = document.querySelector(".public-project-story-body > *");
    return {
      scrollY: window.scrollY,
      count: sections.length,
      opacities: sections.map((s) => getComputedStyle(s).opacity),
      wrapOpacity: wrap ? getComputedStyle(wrap).opacity : null,
    };
  });
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`detail cards are visible without scrolling at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`/?term=${TERM}#projects`);
    await page.locator(".project-showcase-rail").waitFor();
    const showcase = page.locator("#projects");

    // Collect every public detail href once, then run 10 client-side
    // navigations cycling through them (greyed cards render no link).
    const hrefs = await showcase
      .locator(".project-card-title-link")
      .evaluateAll((links) =>
        Array.from(new Set(links.map((link) => link.getAttribute("href")).filter(Boolean))),
      );
    expect(hrefs.length).toBeGreaterThan(0);
    for (let i = 0; i < 10; i += 1) {
      const href = hrefs[i % hrefs.length] as string;
      const card = showcase.locator(".project-showcase-card:not([aria-hidden])").filter({
        has: page.locator(`a[href="${href}"]`),
      });
      await expect(card).toHaveCount(1);
      await card.evaluate((element) => (element as HTMLElement).click());
      await expect(card).toHaveAttribute("data-active", "true");
      await expect(showcase.locator("#projectRail")).not.toHaveAttribute("data-moving", "true");
      // Dispatch the click in-page so the test itself never scrolls: the
      // regression is about content visibility after a client navigation
      // with the viewport untouched at the top of the page.
      await page.evaluate((to) => {
        const anchor = Array.from(
          document.querySelectorAll(
            "#projects .project-showcase-card[data-active='true']:not([aria-hidden]) .project-card-title-link",
          ),
        ).find((el) => el.getAttribute("href") === to);
        if (!anchor) throw new Error(`missing carousel link ${to}`);
        (anchor as HTMLElement).click();
      }, href);
      await page.waitForURL(/\/projects\//);
      // The test performs no scrolling from here on; only the visibility
      // gate below must turn "ready" (image loads may shift scrollY, which
      // is unrelated to the reveal gate).
      await expect
        .poll(
          async () => {
            const snap = await opacitySnapshot(page);
            return snap.count > 0 &&
              snap.wrapOpacity === "1" &&
              snap.opacities.every((value: string) => value === "1")
              ? "ready"
              : `waiting:${snap.count}:${snap.wrapOpacity}:${snap.opacities.join(",")}`;
          },
          { timeout: 1500 },
        )
        .toBe("ready");
      await page.goBack();
      await page.locator(".project-showcase-rail").waitFor();
    }
  });
}
