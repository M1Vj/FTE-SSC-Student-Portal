import {
  mkdirSync as fsMkdirSync,
  mkdtempSync as fsMkdtempSync,
  writeFileSync as fsWriteFileSync,
} from "node:fs";
import path from "node:path";

export const SECTION_AUDIT_VIEWPORTS = Object.freeze([
  { name: "mobile-320", width: 320, height: 667 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1024", width: 1024, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
]);

export const SECTION_AUDIT_SECTIONS = Object.freeze(["projects", "funds", "documents", "officers"]);

export function createSectionAuditRunDir(
  rootDir,
  { mkdirSync = fsMkdirSync, mkdtempSync = fsMkdtempSync } = {},
) {
  const sectionsBase = path.join(rootDir, "tmp", "responsive-audit", "sections");
  mkdirSync(sectionsBase, { recursive: true });
  return mkdtempSync(path.join(sectionsBase, "run-"));
}

export function expectedSectionScreenshotName(section, viewport) {
  return `${section}-${viewport}.png`;
}

export async function captureSectionScreenshot({
  section,
  viewport,
  measuredFound,
  locatorCount,
  capture,
  warn = (message) => console.warn(message),
}) {
  if (!measuredFound) {
    if (locatorCount > 0) {
      warn(
        `Section presence drifted for ${section} at ${viewport}: absent during measurement, present at capture.`,
      );
      return { status: "failed", file: null };
    }
    return { status: "absent", file: null };
  }
  if (locatorCount <= 0) {
    warn(
      `Section presence drifted for ${section} at ${viewport}: present during measurement, absent at capture.`,
    );
    return { status: "failed", file: null };
  }
  const file = expectedSectionScreenshotName(section, viewport);
  try {
    await capture(file);
    return { status: "captured", file };
  } catch (error) {
    warn(`Could not capture section ${section} at ${viewport}: ${error?.message ?? error}`);
    return { status: "failed", file: null };
  }
}

export function evaluateSectionAuditSummary(
  rows,
  { viewports = SECTION_AUDIT_VIEWPORTS, sections = SECTION_AUDIT_SECTIONS } = {},
) {
  const reasons = [];
  if (!Array.isArray(rows)) {
    return { complete: false, failedCount: 0, reasons: ["rows must be an array"] };
  }

  const planned = new Set();
  for (const vp of viewports) {
    for (const sec of sections) planned.add(`${vp.name}::${sec}`);
    planned.add(`${vp.name}::footer`);
  }

  const seen = new Set();
  let failedCount = 0;

  for (const row of rows) {
    const key = `${row?.viewport ?? ""}::${row?.section ?? ""}`;
    if (!planned.has(key)) {
      reasons.push(`unexpected row ${key}`);
      continue;
    }
    if (seen.has(key)) {
      reasons.push(`duplicate row ${key}`);
      continue;
    }
    seen.add(key);

    const shot = row?.screenshot;
    if (!shot || typeof shot !== "object") {
      reasons.push(`missing screenshot metadata for ${key}`);
      continue;
    }

    if (row.section === "footer") {
      if (shot.status !== "not-applicable" || shot.file !== null) {
        reasons.push(`invalid footer screenshot status for ${key}`);
      }
      continue;
    }

    if (shot.status === "captured") {
      const expectedFile = expectedSectionScreenshotName(row.section, row.viewport);
      if (row.data?.found !== true || shot.file !== expectedFile) {
        reasons.push(`invalid captured screenshot metadata for ${key}`);
      }
    } else if (shot.status === "absent") {
      if (row.data?.found !== false || shot.file !== null) {
        reasons.push(`invalid absent screenshot metadata for ${key}`);
      }
    } else if (shot.status === "failed") {
      failedCount++;
      if (shot.file !== null) {
        reasons.push(`failed screenshot must omit file for ${key}`);
      }
      reasons.push(`capture failed for ${key}`);
    } else {
      reasons.push(`unknown screenshot status for ${key}`);
    }
  }

  for (const key of planned) {
    if (!seen.has(key)) reasons.push(`missing planned row ${key}`);
  }

  return {
    complete: reasons.length === 0 && failedCount === 0 && seen.size === planned.size,
    failedCount,
    reasons,
  };
}

export function writeSectionAuditSummary({
  runDir,
  rows,
  writeFileSync = fsWriteFileSync,
  viewports = SECTION_AUDIT_VIEWPORTS,
  sections = SECTION_AUDIT_SECTIONS,
}) {
  const evaluation = evaluateSectionAuditSummary(rows, { viewports, sections });
  const filename = evaluation.complete ? "audit-summary.json" : "audit-summary.incomplete.json";
  const summaryPath = path.join(runDir, filename);
  writeFileSync(summaryPath, JSON.stringify(rows, null, 2), "utf8");
  return { ...evaluation, summaryPath };
}

export async function runWithOwnedCleanup(work, closeFns) {
  let primaryError;
  let hasPrimaryError = false;
  let result;
  try {
    result = await work();
  } catch (error) {
    primaryError = error;
    hasPrimaryError = true;
  }

  let cleanupError;
  let hasCleanupError = false;
  for (const closeFn of closeFns) {
    if (typeof closeFn !== "function") continue;
    try {
      await closeFn();
    } catch (error) {
      if (!hasCleanupError) {
        cleanupError = error;
        hasCleanupError = true;
      }
    }
  }

  if (hasPrimaryError) throw primaryError;
  if (hasCleanupError) throw cleanupError;
  return result;
}
