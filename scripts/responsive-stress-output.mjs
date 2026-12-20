import { writeFileSync } from "node:fs";

export const RESPONSIVE_AUDIT_VIEWPORTS = Object.freeze([
  { name: "mobile-320", width: 320, height: 568, isMobile: true },
  { name: "mobile-390", width: 390, height: 844, isMobile: true },
  { name: "mobile-393", width: 393, height: 852, isMobile: true },
  { name: "tablet-768", width: 768, height: 1024, isMobile: false },
  { name: "desktop-1024", width: 1024, height: 768, isMobile: false },
  { name: "desktop-1280", width: 1280, height: 800, isMobile: false },
  { name: "desktop-1440", width: 1440, height: 900, isMobile: false },
  { name: "desktop-1920", width: 1920, height: 1080, isMobile: false },
]);

export function requireAuditPage(page, response, expectedUrl) {
  if (!response?.ok()) throw new Error("Audit navigation did not return a successful response.");
  const expected = new URL(expectedUrl);
  const canonicalPath = (url) => url.pathname.replace(/\/$/u, "") || "/";
  const matches = (value) => {
    const actual = new URL(value);
    return (
      actual.origin === expected.origin &&
      canonicalPath(actual) === canonicalPath(expected) &&
      actual.search === expected.search &&
      actual.hash === expected.hash
    );
  };
  if (!matches(response.url()) || !matches(page.url())) {
    throw new Error("Audit navigation did not reach the requested page.");
  }
}

export function finalizeAuditReport({
  outputDir,
  report,
  failedChecks,
  viewports = RESPONSIVE_AUDIT_VIEWPORTS,
  writeFile = writeFileSync,
  log = (message) => console.log(message),
  errorLog = (message) => console.error(message),
}) {
  if (failedChecks.length > 0) {
    const partialPath = `${outputDir}/results.incomplete.json`;
    const failedViewports = new Set(failedChecks.map(({ viewport }) => viewport));
    const partialReport = {
      ...report,
      viewportsPlanned: report.viewportsTested,
      viewportsTested: viewports
        .filter((vp) => !failedViewports.has(vp.name))
        .map((vp) => `${vp.name} (${vp.width}x${vp.height})`),
      incomplete: true,
      failedChecks,
    };
    writeFile(partialPath, JSON.stringify(partialReport, null, 2), "utf8");
    errorLog(
      `Audit incomplete: ${failedChecks.length} failed checks. See ${partialPath}. ` +
        "Do not use results from a different audit directory.",
    );
    return { exitCode: 1, outputPath: partialPath, incomplete: true };
  }

  const resultsPath = `${outputDir}/results.json`;
  writeFile(resultsPath, JSON.stringify(report, null, 2), "utf8");
  log(`\n Audit fully finished! Data written to ${resultsPath}`);
  return { exitCode: 0, outputPath: resultsPath, incomplete: false };
}
