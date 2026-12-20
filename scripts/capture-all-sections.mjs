import { chromium } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditFooter, auditSection } from "./responsive-section-geometry.mjs";
import {
  SECTION_AUDIT_SECTIONS,
  SECTION_AUDIT_VIEWPORTS,
  captureSectionScreenshot,
  createSectionAuditRunDir,
  runWithOwnedCleanup,
  writeSectionAuditSummary,
} from "./section-audit-output.mjs";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const TARGET_URL = "http://localhost:3000/?term=ay-2026-2027-first-semester";

function verifyNavigation(page, response, expectedUrl) {
  if (!response || response.status() !== 200) {
    throw new Error(`Expected HTTP 200 for ${expectedUrl}, got ${response?.status() ?? "none"}.`);
  }
  if (response.url() !== expectedUrl || page.url() !== expectedUrl) {
    throw new Error(`Navigation drifted from ${expectedUrl} to ${page.url()}.`);
  }
}

export async function runSectionAudit({
  rootDir = REPO_ROOT,
  targetUrl = TARGET_URL,
  launchBrowser = () =>
    chromium.launch({
      executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      headless: true,
    }),
  viewports = SECTION_AUDIT_VIEWPORTS,
  sections = SECTION_AUDIT_SECTIONS,
  log = (message) => console.log(message),
  warn = (message) => console.warn(message),
  errorLog = (message) => console.error(message),
} = {}) {
  const runDir = createSectionAuditRunDir(rootDir);
  log(`Section audit run directory: ${runDir}`);

  const sectionAudit = [];
  const browser = await launchBrowser();

  await runWithOwnedCleanup(async () => {
    for (const vp of viewports) {
      log(`Auditing sections on ${vp.name}...`);
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 2,
      });

      await runWithOwnedCleanup(async () => {
        const page = await context.newPage();
        const response = await page.goto(targetUrl, { waitUntil: "networkidle" });
        await page.waitForTimeout(600);
        verifyNavigation(page, response, targetUrl);

        // Full page screenshot
        await page.screenshot({
          path: path.join(runDir, `full-${vp.name}.png`),
          fullPage: true,
        });

        // Inspect each major section
        for (const secId of sections) {
          const secData = await page.evaluate(auditSection, { secId, vpWidth: vp.width });
          const secLoc = page.locator(`#${secId}`);
          const locatorCount = await secLoc.count();
          const screenshot = await captureSectionScreenshot({
            section: secId,
            viewport: vp.name,
            measuredFound: secData.found === true,
            locatorCount,
            capture: (filename) => secLoc.screenshot({ path: path.join(runDir, filename) }),
            warn,
          });

          sectionAudit.push({
            viewport: vp.name,
            section: secId,
            data: secData,
            screenshot,
          });
        }

        // Also inspect Footer
        const footerData = await page.evaluate(auditFooter, { vpWidth: vp.width });
        sectionAudit.push({
          viewport: vp.name,
          section: "footer",
          data: footerData,
          screenshot: { status: "not-applicable", file: null },
        });
      }, [() => context.close()]);
    }
  }, [() => browser.close()]);

  const summary = writeSectionAuditSummary({
    runDir,
    rows: sectionAudit,
    viewports,
    sections,
  });

  if (!summary.complete) {
    errorLog(
      `Sections audit incomplete (${summary.failedCount} failed capture(s)). Partial findings written to ${summary.summaryPath}.`,
    );
    return { exitCode: 1, runDir, ...summary };
  }

  log("Sections audit complete!");
  return { exitCode: 0, runDir, ...summary };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runSectionAudit()
    .then(({ exitCode }) => {
      process.exitCode = exitCode;
    })
    .catch((err) => {
      console.error("Section audit error:", err);
      process.exitCode = 1;
    });
}
