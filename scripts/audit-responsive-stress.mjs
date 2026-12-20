import { chromium } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RESPONSIVE_AUDIT_VIEWPORTS as VIEWPORTS,
  finalizeAuditReport,
  requireAuditPage,
} from "./responsive-stress-output.mjs";

const BASE_URL = process.env.AUDIT_BASE_URL || "http://localhost:3000";

// Standalone and distinct content routes (excluding instant anchor redirects)
const KEY_ROUTES = [
  { path: "/", name: "home" },
  { path: "/events", name: "events-index" },
  { path: "/events/future-teachers-learning-day", name: "event-article" },
  { path: "/projects/project-basa", name: "project-story" },
  { path: "/terms", name: "terms" },
  { path: "/contact", name: "contact" },
  { path: "/privacy", name: "privacy" },
  { path: "/access", name: "access" },
];

async function runAudit() {
  mkdirSync("tmp/responsive-audit", { recursive: true });
  const outputDir = mkdtempSync("tmp/responsive-audit/run-");
  const screenshotDir = `${outputDir}/screenshots`;
  mkdirSync(screenshotDir);
  console.log(`Audit output directory: ${outputDir}`);

  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
  });

  const report = {
    contract_version: "bounded_worker_report_v1",
    timestamp: new Date().toISOString(),
    baseUrl: BASE_URL,
    viewportsTested: VIEWPORTS.map((v) => `${v.name} (${v.width}x${v.height})`),
    pageOverflows: [],
    internalScrollers: [],
    touchTargetViolations: [],
    textLegibilityIssues: [],
    drawerAudit: [],
    dialogAudit: [],
    summaryFindings: [],
  };

  const failedChecks = [];
  function recordFailedCheck(stage, route, viewport) {
    failedChecks.push({ stage, route, viewport });
    console.warn(`Audit check failed: ${stage} ${route} (${viewport})`);
  }

  for (const vp of VIEWPORTS) {
    console.log(`\n======================================================`);
    console.log(` AUDITING VIEWPORT: ${vp.name} (${vp.width}x${vp.height})`);
    console.log(`======================================================`);

    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      isMobile: vp.isMobile,
      hasTouch: vp.isMobile,
    });

    // 1. Audit Key Routes
    for (const route of KEY_ROUTES) {
      const page = await context.newPage();
      const url = `${BASE_URL}${route.path}`;
      try {
        const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
        await page.waitForTimeout(600);
        requireAuditPage(page, response, url);

        // Capture full-page screenshot for home or route screenshot
        if (route.name === "home") {
          await page.screenshot({
            path: `${screenshotDir}/home-${vp.name}.png`,
            fullPage: false,
          });
        }

        // Measure Page-level Horizontal Overflow
        const overflowData = await page.evaluate(
          ({ vpWidth }) => {
            const docEl = document.documentElement;
            const body = document.body;
            const scrollWidth = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
            const hasPageScroll = scrollWidth > vpWidth + 1;

            // Find elements exceeding viewport boundary
            const overflowing = [];
            const all = document.querySelectorAll("*");
            for (const el of all) {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              const cs = window.getComputedStyle(el);
              if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0")
                continue;

              // Allow intentional horizontal carousels
              const inScroller = el.closest(
                '[data-carousel-rail], .carousel-rail, .project-rail, [data-horizontal-scroll], [style*="overflow-x: auto"]',
              );
              if (r.right > vpWidth + 1.5 && !inScroller) {
                overflowing.push({
                  tag: el.tagName.toLowerCase(),
                  id: el.id || undefined,
                  className: (typeof el.className === "string" ? el.className : "").slice(0, 80),
                  right: Math.round(r.right),
                  width: Math.round(r.width),
                  overflowPx: Math.round(r.right - vpWidth),
                });
              }
            }

            // Unintended internal scroll containers
            const internalHScroll = [];
            for (const el of all) {
              if (el === docEl || el === body) continue;
              const cs = window.getComputedStyle(el);
              if (
                (cs.overflowX === "auto" || cs.overflowX === "scroll") &&
                el.scrollWidth > el.clientWidth + 1
              ) {
                internalHScroll.push({
                  tag: el.tagName.toLowerCase(),
                  id: el.id || undefined,
                  className: (typeof el.className === "string" ? el.className : "").slice(0, 80),
                  scrollWidth: el.scrollWidth,
                  clientWidth: el.clientWidth,
                  diff: el.scrollWidth - el.clientWidth,
                });
              }
            }

            return {
              scrollWidth,
              vpWidth,
              hasPageScroll,
              overflowingSample: overflowing.slice(0, 8),
              internalHScroll,
            };
          },
          { vpWidth: vp.width },
        );

        if (overflowData.hasPageScroll) {
          const ss = `overflow-${vp.name}-${route.name}.png`;
          await page.screenshot({ path: `${screenshotDir}/${ss}` });
          report.pageOverflows.push({
            viewport: vp.name,
            route: route.path,
            scrollWidth: overflowData.scrollWidth,
            vpWidth: vp.width,
            overflowPx: overflowData.scrollWidth - vp.width,
            sample: overflowData.overflowingSample,
            screenshot: ss,
          });
        }

        if (overflowData.internalHScroll.length > 0) {
          report.internalScrollers.push({
            viewport: vp.name,
            route: route.path,
            scrollers: overflowData.internalHScroll,
          });
        }

        // Measure Touch Targets (WCAG 2.5.5 / 2.5.8)
        const touchTargets = await page.evaluate(() => {
          const interactive = document.querySelectorAll(
            'button, a, input, select, textarea, [role="button"], summary',
          );
          const violations = [];
          for (const el of interactive) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const cs = window.getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
            if (el.tagName === "A" && cs.display === "inline") continue; // inline link exemption

            if (r.width < 44 || r.height < 44) {
              violations.push({
                tag: el.tagName.toLowerCase(),
                id: el.id || undefined,
                className: (typeof el.className === "string" ? el.className : "").slice(0, 70),
                text: (el.textContent || "").trim().slice(0, 35),
                ariaLabel: el.getAttribute("aria-label") || undefined,
                width: Math.round(r.width * 10) / 10,
                height: Math.round(r.height * 10) / 10,
                isStrictViolation: r.width < 24 || r.height < 24,
              });
            }
          }
          return violations;
        });

        if (touchTargets.length > 0) {
          report.touchTargetViolations.push({
            viewport: vp.name,
            route: route.path,
            totalSub44: touchTargets.length,
            totalSub24: touchTargets.filter((t) => t.isStrictViolation).length,
            sample: touchTargets.slice(0, 10),
          });
        }

        // Measure Text Legibility (<11px font or clipped text)
        const legibility = await page.evaluate(() => {
          const issues = [];
          const textEls = document.querySelectorAll(
            "h1, h2, h3, h4, h5, h6, p, span, button, a, td, th",
          );
          for (const el of textEls) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const cs = window.getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden") continue;

            const fs = parseFloat(cs.fontSize);
            if (fs < 11 && (el.textContent || "").trim().length > 0) {
              issues.push({
                type: "font-under-11px",
                fontSize: `${fs}px`,
                text: (el.textContent || "").trim().slice(0, 30),
                className: (typeof el.className === "string" ? el.className : "").slice(0, 60),
              });
            }

            if (
              cs.whiteSpace === "nowrap" &&
              cs.textOverflow !== "ellipsis" &&
              el.scrollWidth > el.clientWidth + 2
            ) {
              issues.push({
                type: "clipped-no-ellipsis",
                text: (el.textContent || "").trim().slice(0, 30),
                scrollWidth: el.scrollWidth,
                clientWidth: el.clientWidth,
                className: (typeof el.className === "string" ? el.className : "").slice(0, 60),
              });
            }
          }
          return issues;
        });

        if (legibility.length > 0) {
          report.textLegibilityIssues.push({
            viewport: vp.name,
            route: route.path,
            issuesCount: legibility.length,
            sample: legibility.slice(0, 8),
          });
        }
      } catch {
        recordFailedCheck("route", route.path, vp.name);
      } finally {
        await page.close();
      }
    }

    // 2. Mobile Drawer Deep Test (<768px)
    if (vp.width < 768) {
      console.log(` Testing Mobile Drawer on ${vp.name}...`);
      const page = await context.newPage();
      try {
        const url = `${BASE_URL}/`;
        const response = await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(500);
        requireAuditPage(page, response, url);

        const drawerData = await page.evaluate(
          async ({ vpWidth }) => {
            const trigger = document.querySelector(
              '.public-menu-trigger, button[aria-controls="public-mobile-menu"]',
            );
            if (!trigger) return { triggerFound: false };

            const triggerRect = trigger.getBoundingClientRect();
            const initialMenu = document.querySelector("#public-mobile-menu, .public-mobile-menu");
            const initiallyHidden = initialMenu ? initialMenu.hasAttribute("hidden") : true;

            // Open drawer
            trigger.click();
            await new Promise((r) => setTimeout(r, 260));

            const bodyOverflow = document.body.style.overflow;
            const htmlOverflow = document.documentElement.style.overflow;
            const openMenu = document.querySelector("#public-mobile-menu, .public-mobile-menu");
            const isVisible = Boolean(
              openMenu &&
                openMenu.getAttribute("data-open") === "true" &&
                openMenu.getAttribute("aria-hidden") === "false" &&
                !openMenu.hasAttribute("hidden") &&
                openMenu.offsetHeight > 0,
            );
            const menuRect = openMenu ? openMenu.getBoundingClientRect() : null;
            const cs = openMenu ? window.getComputedStyle(openMenu) : null;

            const links = openMenu
              ? Array.from(openMenu.querySelectorAll("a, button")).map((el) => {
                  const r = el.getBoundingClientRect();
                  return {
                    text: el.textContent.trim(),
                    width: Math.round(r.width),
                    height: Math.round(r.height),
                    isTouchTargetValid: r.width >= 44 && r.height >= 44,
                  };
                })
              : [];

            // Test Escape key
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
            await new Promise((r) => setTimeout(r, 160));
            const closedByEscape = openMenu?.getAttribute("aria-hidden") === "true";

            return {
              triggerFound: true,
              triggerDimensions: {
                width: Math.round(triggerRect.width),
                height: Math.round(triggerRect.height),
              },
              initiallyHidden,
              isVisible,
              scrollLock: {
                bodyOverflow,
                htmlOverflow,
                isLocked: bodyOverflow === "hidden" || htmlOverflow === "hidden",
              },
              menuBounds: menuRect
                ? {
                    left: Math.round(menuRect.left),
                    right: Math.round(menuRect.right),
                    top: Math.round(menuRect.top),
                    bottom: Math.round(menuRect.bottom),
                    width: Math.round(menuRect.width),
                    height: Math.round(menuRect.height),
                    overflowsViewport: menuRect.right > vpWidth || menuRect.left < 0,
                  }
                : null,
              animation: cs
                ? {
                    animationName: cs.animationName,
                    animationDuration: cs.animationDuration,
                    transition: cs.transition,
                    transform: cs.transform,
                  }
                : null,
              links,
              closedByEscape,
            };
          },
          { vpWidth: vp.width, vpHeight: vp.height },
        );

        // A missing or unopened drawer is an incomplete check, not an open screenshot.
        if (!drawerData.triggerFound || !drawerData.isVisible) {
          report.drawerAudit.push({ viewport: vp.name, drawerData, screenshot: null });
          throw new Error("Mobile drawer did not open for capture.");
        }

        // Screenshot open drawer
        await page.evaluate(() => {
          const trigger = document.querySelector(
            '.public-menu-trigger, button[aria-controls="public-mobile-menu"]',
          );
          if (trigger?.getAttribute("aria-expanded") === "false") trigger.click();
        });
        await page.waitForTimeout(200);
        const drawerOpenForCapture = await page.evaluate(() => {
          const menu = document.querySelector("#public-mobile-menu, .public-mobile-menu");
          return Boolean(
            menu &&
              menu.getAttribute("data-open") === "true" &&
              menu.getAttribute("aria-hidden") === "false" &&
              !menu.hasAttribute("hidden") &&
              menu.offsetHeight > 0,
          );
        });
        if (!drawerOpenForCapture) {
          report.drawerAudit.push({ viewport: vp.name, drawerData, screenshot: null });
          throw new Error("Mobile drawer did not open for capture.");
        }
        const ss = `drawer-open-${vp.name}.png`;
        await page.screenshot({ path: `${screenshotDir}/${ss}` });

        report.drawerAudit.push({
          viewport: vp.name,
          drawerData,
          screenshot: ss,
        });
      } catch {
        recordFailedCheck("drawer", "/", vp.name);
      } finally {
        await page.close();
      }
    }

    // 3. Popovers & Dialogs Boundary Test
    console.log(` Testing Popovers & Dialogs on ${vp.name}...`);
    const page = await context.newPage();
    const dialogEvidence = { viewport: vp.name };
    try {
      const url = `${BASE_URL}/`;
      const response = await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(500);
      requireAuditPage(page, response, url);

      // A. Term Selector Popover
      const termPopover = await page.evaluate(
        async ({ vpWidth }) => {
          const trigger = document.querySelector(
            ".term-selector-trigger, [data-term-selector-trigger], .term-selector button",
          );
          if (!trigger) return { found: false };

          trigger.click();
          await new Promise((r) => setTimeout(r, 200));

          const menu = document.querySelector(
            '.term-selector-menu, .term-selector-options, [role="listbox"], [role="menu"]',
          );
          if (!menu) return { found: true, opened: false };

          const r = menu.getBoundingClientRect();
          const overflowsLeft = r.left < 0;
          const overflowsRight = r.right > vpWidth;

          // close
          trigger.click();

          return {
            found: true,
            opened: true,
            bounds: {
              left: Math.round(r.left),
              right: Math.round(r.right),
              width: Math.round(r.width),
            },
            overflowsLeft,
            overflowsRight,
            overflowPx: overflowsRight
              ? Math.round(r.right - vpWidth)
              : overflowsLeft
                ? Math.round(-r.left)
                : 0,
          };
        },
        { vpWidth: vp.width },
      );

      dialogEvidence.termPopover = termPopover;

      // B. Attendance Dialog
      const attendanceDialog = await page.evaluate(
        async ({ vpWidth, vpHeight }) => {
          const attendBtn = document.querySelector(
            "[data-attendance-trigger], .attendance-pill, button.council-card-attendance, .council-person button",
          );
          if (!attendBtn) return { triggerFound: false };

          attendBtn.click();
          await new Promise((r) => setTimeout(r, 400));

          const dialog = document.querySelector(
            'dialog[open], [role="dialog"][data-state="open"], .dialog-grid, dialog.council-attendance-dialog',
          );
          if (!dialog) return { triggerFound: true, opened: false };

          const dialogEl = dialog.closest("dialog") || dialog;
          const r = dialogEl.getBoundingClientRect();
          const closeBtn = dialogEl.querySelector(
            'button[aria-label*="close" i], button.dialog-close, button.modal-close, button:has(svg)',
          );
          const cbr = closeBtn ? closeBtn.getBoundingClientRect() : null;

          const overflowsX = r.left < -1 || r.right > vpWidth + 1;
          const overflowsY = r.top < -1 || r.bottom > vpHeight + 1;

          if (closeBtn) closeBtn.click();
          else
            dialogEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await new Promise((r) => setTimeout(r, 200));

          return {
            triggerFound: true,
            opened: true,
            bounds: {
              left: Math.round(r.left),
              right: Math.round(r.right),
              top: Math.round(r.top),
              bottom: Math.round(r.bottom),
              width: Math.round(r.width),
              height: Math.round(r.height),
            },
            overflowsX,
            overflowsY,
            overflowAmountX: overflowsX ? Math.round(r.right - vpWidth) : 0,
            closeButton: cbr
              ? {
                  width: Math.round(cbr.width),
                  height: Math.round(cbr.height),
                  touchValid: cbr.width >= 44 && cbr.height >= 44,
                }
              : null,
          };
        },
        { vpWidth: vp.width, vpHeight: vp.height },
      );

      dialogEvidence.attendanceDialog = attendanceDialog;

      // C. Document Viewer Dialog
      const docDialog = await page.evaluate(
        async ({ vpWidth, vpHeight }) => {
          const allButtons = Array.from(document.querySelectorAll("button, a"));
          const docBtn =
            document.querySelector(
              ".documents-section button, [data-document-row] button, .record-row button, .record-open",
            ) ||
            allButtons.find(
              (b) =>
                (b.textContent || "").includes("View file") ||
                (b.textContent || "").includes("View record"),
            );
          if (!docBtn) return { triggerFound: false };

          docBtn.click();
          await new Promise((r) => setTimeout(r, 400));

          const dialog = document.querySelector('dialog[open], [role="dialog"]');
          if (!dialog) return { triggerFound: true, opened: false };

          const r = dialog.getBoundingClientRect();
          const closeBtn = dialog.querySelector(
            'button[aria-label*="close" i], button.dialog-close, button.modal-close',
          );
          const cbr = closeBtn ? closeBtn.getBoundingClientRect() : null;

          const overflowsX = r.left < -1 || r.right > vpWidth + 1;
          const overflowsY = r.top < -1 || r.bottom > vpHeight + 1;

          if (closeBtn) closeBtn.click();
          else dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await new Promise((r) => setTimeout(r, 200));

          return {
            triggerFound: true,
            opened: true,
            bounds: {
              left: Math.round(r.left),
              right: Math.round(r.right),
              top: Math.round(r.top),
              bottom: Math.round(r.bottom),
              width: Math.round(r.width),
              height: Math.round(r.height),
            },
            overflowsX,
            overflowsY,
            overflowAmountX: overflowsX ? Math.round(r.right - vpWidth) : 0,
            closeButton: cbr
              ? {
                  width: Math.round(cbr.width),
                  height: Math.round(cbr.height),
                  touchValid: cbr.width >= 44 && cbr.height >= 44,
                }
              : null,
          };
        },
        { vpWidth: vp.width, vpHeight: vp.height },
      );

      dialogEvidence.docDialog = docDialog;

      // D. Feedback Dialog
      const feedbackDialog = await page.evaluate(
        async ({ vpWidth, vpHeight }) => {
          const allButtons = Array.from(document.querySelectorAll("button, a"));
          const feedBtn =
            document.querySelector(
              "[data-feedback-trigger], .feedback-pill, button.feedback-button",
            ) || allButtons.find((b) => (b.textContent || "").toLowerCase().includes("feedback"));
          if (!feedBtn) return { triggerFound: false };

          feedBtn.click();
          await new Promise((r) => setTimeout(r, 400));

          const dialog = document.querySelector('dialog[open], [role="dialog"], .feedback-dialog');
          if (!dialog) return { triggerFound: true, opened: false };

          const r = dialog.getBoundingClientRect();
          const closeBtn = dialog.querySelector(
            'button[aria-label*="close" i], button.dialog-close, button.modal-close',
          );
          const cbr = closeBtn ? closeBtn.getBoundingClientRect() : null;

          const overflowsX = r.left < -1 || r.right > vpWidth + 1;
          const overflowsY = r.top < -1 || r.bottom > vpHeight + 1;

          if (closeBtn) closeBtn.click();
          else dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await new Promise((r) => setTimeout(r, 200));

          return {
            triggerFound: true,
            opened: true,
            bounds: {
              left: Math.round(r.left),
              right: Math.round(r.right),
              top: Math.round(r.top),
              bottom: Math.round(r.bottom),
              width: Math.round(r.width),
              height: Math.round(r.height),
            },
            overflowsX,
            overflowsY,
            closeButton: cbr
              ? {
                  width: Math.round(cbr.width),
                  height: Math.round(cbr.height),
                  touchValid: cbr.width >= 44 && cbr.height >= 44,
                }
              : null,
          };
        },
        { vpWidth: vp.width, vpHeight: vp.height },
      );

      dialogEvidence.feedbackDialog = feedbackDialog;
      const triggerDidNotOpen =
        (termPopover.found && !termPopover.opened) ||
        [attendanceDialog, docDialog, feedbackDialog].some(
          (dialog) => dialog.triggerFound && !dialog.opened,
        );
      if (triggerDidNotOpen) recordFailedCheck("dialog", "/", vp.name);
    } catch {
      recordFailedCheck("dialog", "/", vp.name);
    } finally {
      if (Object.keys(dialogEvidence).length > 1) report.dialogAudit.push(dialogEvidence);
      await page.close();
    }

    await context.close();
  }

  await browser.close();

  const outcome = finalizeAuditReport({ outputDir, report, failedChecks });
  process.exitCode = outcome.exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runAudit().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
