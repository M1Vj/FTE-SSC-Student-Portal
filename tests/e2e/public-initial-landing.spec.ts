import { expect, test } from "@playwright/test";

for (const [route, id] of [
  ["/funds", "funds"],
  ["/records", "documents"],
  ["/reports", "documents"],
  ["/board-team", "officers"],
]) {
  test(`initial ${route} landing survives the reveal deadline and late content`, async ({
    page,
    context,
  }) => {
    test.setTimeout(45_000);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.route("**/*.woff2", async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await request.continue();
    });
    await page.addInitScript((sectionId) => {
      const observer = new MutationObserver(() => {
        const section = document.getElementById(sectionId);
        if (!section) return;
        observer.disconnect();
        section.id = `delayed-${sectionId}`;
        setTimeout(() => {
          section.id = sectionId;
          const lateContent = document.createElement("div");
          lateContent.style.height = "1400px";
          section.before(lateContent);
        }, 4500);
      });
      observer.observe(document, { childList: true, subtree: true });
    }, id);
    await page.goto(`${route}?term=ay-2025-2026-second-semester`, { waitUntil: "commit" });
    await expect(page.locator("html")).not.toHaveAttribute("data-initial-section-hash", {
      timeout: 4000,
    });
    await expect
      .poll(
        () =>
          page.evaluate((sectionId) => {
            const target = document.getElementById(sectionId);
            const header = document.querySelector(".public-site-header");
            if (!target || !header) return false;
            const top = target.getBoundingClientRect().top;
            return top >= header.getBoundingClientRect().bottom && top <= 90;
          }, id),
        { timeout: 15_000 },
      )
      .toBe(true);
    await expect(page).toHaveURL(/\?term=ay-2025-2026-second-semester#/);
    await cdp.detach();
  });
}
