import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const VIEWPORTS = [
  { name: "mobile-320", width: 320, height: 667 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1024", width: 1024, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
];

async function main() {
  mkdirSync("tmp/responsive-audit/sections", { recursive: true });
  const browser = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });

  const sectionAudit = [];

  for (const vp of VIEWPORTS) {
    console.log(`Auditing sections on ${vp.name}...`);
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.goto("http://localhost:3000/?term=ay-2026-2027-first-semester", {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(600);

    // Full page screenshot
    await page.screenshot({
      path: `tmp/responsive-audit/sections/full-${vp.name}.png`,
      fullPage: true,
    });

    // Inspect each major section
    const sections = ["projects", "funds", "documents", "officers"];
    for (const secId of sections) {
      const secData = await page.evaluate(
        ({ secId, vpWidth }) => {
          const el = document.getElementById(secId);
          if (!el) return { found: false, secId };
          const r = el.getBoundingClientRect();

          // Check horizontal overflow of children
          const overflows = [];
          const descendants = el.querySelectorAll("*");
          for (const child of descendants) {
            const cr = child.getBoundingClientRect();
            if (cr.width === 0 || cr.height === 0) continue;
            const style = window.getComputedStyle(child);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")
              continue;

            // allow intentional carousel rail
            if (
              child.closest(
                "[data-carousel-rail], .carousel-rail, .project-rail, [data-horizontal-scroll]",
              )
            )
              continue;

            if (cr.right > vpWidth + 2) {
              overflows.push({
                tag: child.tagName.toLowerCase(),
                className: (typeof child.className === "string" ? child.className : "").slice(
                  0,
                  60,
                ),
                right: Math.round(cr.right),
                overflowAmount: Math.round(cr.right - vpWidth),
                text: (child.textContent || "").trim().slice(0, 30),
              });
            }
          }

          // Check internal horizontal scrollers
          const hScrollers = [];
          for (const child of descendants) {
            const style = window.getComputedStyle(child);
            if (
              (style.overflowX === "auto" || style.overflowX === "scroll") &&
              child.scrollWidth > child.clientWidth + 1
            ) {
              hScrollers.push({
                tag: child.tagName.toLowerCase(),
                className: (typeof child.className === "string" ? child.className : "").slice(
                  0,
                  60,
                ),
                scrollWidth: child.scrollWidth,
                clientWidth: child.clientWidth,
                diff: child.scrollWidth - child.clientWidth,
              });
            }
          }

          // Check touch targets in section
          const interactive = el.querySelectorAll(
            'button, a, input, select, [role="button"], summary',
          );
          const touchFailures = [];
          for (const btn of interactive) {
            const br = btn.getBoundingClientRect();
            if (br.width === 0 || br.height === 0) continue;
            const style = window.getComputedStyle(btn);
            if (style.display === "none" || style.visibility === "hidden") continue;
            if (btn.tagName === "A" && style.display === "inline") continue;

            if (br.width < 44 || br.height < 44) {
              touchFailures.push({
                tag: btn.tagName.toLowerCase(),
                className: (typeof btn.className === "string" ? btn.className : "").slice(0, 60),
                text: (btn.textContent || "").trim().slice(0, 30),
                ariaLabel: btn.getAttribute("aria-label"),
                width: Math.round(br.width * 10) / 10,
                height: Math.round(br.height * 10) / 10,
                isSub24: br.width < 24 || br.height < 24,
              });
            }
          }

          return {
            found: true,
            secId,
            bounds: {
              top: Math.round(r.top),
              width: Math.round(r.width),
              height: Math.round(r.height),
            },
            overflows: overflows.slice(0, 10),
            hScrollers,
            touchFailuresCount: touchFailures.length,
            touchFailuresSample: touchFailures.slice(0, 12),
          };
        },
        { secId, vpWidth: vp.width },
      );

      sectionAudit.push({
        viewport: vp.name,
        section: secId,
        data: secData,
      });

      // Capture screenshot of section
      const secLoc = page.locator(`#${secId}`);
      if ((await secLoc.count()) > 0) {
        try {
          await secLoc.screenshot({
            path: `tmp/responsive-audit/sections/${secId}-${vp.name}.png`,
          });
        } catch (error) {
          console.warn(`Could not capture section ${secId} at ${vp.name}:`, error);
        }
      }
    }

    // Also inspect Footer
    const footerData = await page.evaluate(
      ({ vpWidth }) => {
        const footer = document.querySelector("footer, .public-footer");
        if (!footer) return { found: false };
        const r = footer.getBoundingClientRect();
        const interactive = footer.querySelectorAll("a, button");
        const touchFailures = [];
        for (const btn of interactive) {
          const br = btn.getBoundingClientRect();
          if (br.width === 0 || br.height === 0) continue;
          if (br.width < 44 || br.height < 44) {
            touchFailures.push({
              text: (btn.textContent || "").trim().slice(0, 30),
              width: Math.round(br.width),
              height: Math.round(br.height),
            });
          }
        }
        return {
          found: true,
          bounds: { width: Math.round(r.width), height: Math.round(r.height) },
          overflows: r.right > vpWidth,
          touchFailures,
        };
      },
      { vpWidth: vp.width },
    );

    sectionAudit.push({
      viewport: vp.name,
      section: "footer",
      data: footerData,
    });

    await context.close();
  }

  await browser.close();
  writeFileSync(
    "tmp/responsive-audit/sections/audit-summary.json",
    JSON.stringify(sectionAudit, null, 2),
    "utf8",
  );
  console.log("Sections audit complete!");
}

main().catch((err) => {
  console.error("Section audit error:", err);
  process.exit(1);
});
