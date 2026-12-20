import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  SECTION_AUDIT_SECTIONS,
  SECTION_AUDIT_VIEWPORTS,
  captureSectionScreenshot,
  createSectionAuditRunDir,
  evaluateSectionAuditSummary,
  runWithOwnedCleanup,
  writeSectionAuditSummary,
} from "../scripts/section-audit-output.mjs";

function buildCompleteRows({ absentProjects = false, failedProjects = false } = {}) {
  const rows = [];
  for (const vp of SECTION_AUDIT_VIEWPORTS) {
    for (const sec of SECTION_AUDIT_SECTIONS) {
      if (sec === "projects" && vp.name === "mobile-320" && absentProjects) {
        rows.push({
          viewport: vp.name,
          section: sec,
          data: { found: false, secId: sec },
          screenshot: { status: "absent", file: null },
        });
      } else if (sec === "projects" && vp.name === "mobile-320" && failedProjects) {
        rows.push({
          viewport: vp.name,
          section: sec,
          data: { found: true, secId: sec, overflows: [], leftOverflows: [] },
          screenshot: { status: "failed", file: null },
        });
      } else {
        rows.push({
          viewport: vp.name,
          section: sec,
          data: { found: true, secId: sec, overflows: [], leftOverflows: [] },
          screenshot: { status: "captured", file: `${sec}-${vp.name}.png` },
        });
      }
    }
    rows.push({
      viewport: vp.name,
      section: "footer",
      data: { found: true, overflows: false, overflowLeft: 0, overflowRight: 0 },
      screenshot: { status: "not-applicable", file: null },
    });
  }
  return rows;
}

test("each section audit run owns a separate directory and leaves earlier runs intact", () => {
  const root = mkdtempSync(path.join(tmpdir(), "fte-section-audit-"));
  try {
    const run1 = createSectionAuditRunDir(root);
    const run2 = createSectionAuditRunDir(root);
    assert.notEqual(run1, run2);
    assert.ok(run1.startsWith(path.join(root, "tmp", "responsive-audit", "sections", "run-")));
    assert.ok(run2.startsWith(path.join(root, "tmp", "responsive-audit", "sections", "run-")));

    const oldPng = path.join(run1, "projects-mobile-320.png");
    writeFileSync(oldPng, "prior-run-png");

    const cleanSummary = writeSectionAuditSummary({ runDir: run1, rows: buildCompleteRows() });
    assert.equal(cleanSummary.complete, true);
    assert.equal(path.basename(cleanSummary.summaryPath), "audit-summary.json");
    assert.equal(existsSync(cleanSummary.summaryPath), true);

    const absentSummary = writeSectionAuditSummary({
      runDir: run2,
      rows: buildCompleteRows({ absentProjects: true }),
    });
    assert.equal(absentSummary.complete, true);
    assert.equal(path.basename(absentSummary.summaryPath), "audit-summary.json");
    const parsed = JSON.parse(readFileSync(absentSummary.summaryPath, "utf8"));
    const absentRow = parsed.find((r) => r.viewport === "mobile-320" && r.section === "projects");
    assert.deepEqual(absentRow.screenshot, { status: "absent", file: null });
    assert.equal(existsSync(path.join(run2, "projects-mobile-320.png")), false);
    assert.equal(readFileSync(oldPng, "utf8"), "prior-run-png");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("failed section capture writes incomplete summary only and preserves partial evidence", () => {
  const root = mkdtempSync(path.join(tmpdir(), "fte-section-audit-fail-"));
  try {
    const runDir = createSectionAuditRunDir(root);
    const result = writeSectionAuditSummary({
      runDir,
      rows: buildCompleteRows({ failedProjects: true }),
    });
    assert.equal(result.complete, false);
    assert.equal(result.failedCount, 1);
    assert.equal(path.basename(result.summaryPath), "audit-summary.incomplete.json");
    assert.equal(existsSync(path.join(runDir, "audit-summary.json")), false);
    const saved = JSON.parse(readFileSync(result.summaryPath, "utf8"));
    assert.equal(saved.length, 25);
    assert.deepEqual(saved[0].screenshot, { status: "failed", file: null });
    assert.deepEqual(saved[1].screenshot, { status: "captured", file: "funds-mobile-320.png" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("captureSectionScreenshot distinguishes captured, absent, capture failure, and presence drift", async () => {
  const warnings = [];
  const warn = (m) => warnings.push(m);

  const captured = await captureSectionScreenshot({
    section: "projects",
    viewport: "mobile-320",
    measuredFound: true,
    locatorCount: 1,
    capture: async () => {},
    warn,
  });
  assert.deepEqual(captured, { status: "captured", file: "projects-mobile-320.png" });

  const absent = await captureSectionScreenshot({
    section: "projects",
    viewport: "mobile-320",
    measuredFound: false,
    locatorCount: 0,
    capture: async () => {
      throw new Error("should not capture");
    },
    warn,
  });
  assert.deepEqual(absent, { status: "absent", file: null });

  const driftedGone = await captureSectionScreenshot({
    section: "projects",
    viewport: "mobile-320",
    measuredFound: true,
    locatorCount: 0,
    capture: async () => {},
    warn,
  });
  assert.deepEqual(driftedGone, { status: "failed", file: null });

  const driftedAppeared = await captureSectionScreenshot({
    section: "projects",
    viewport: "mobile-320",
    measuredFound: false,
    locatorCount: 1,
    capture: async () => {},
    warn,
  });
  assert.deepEqual(driftedAppeared, { status: "failed", file: null });

  const errored = await captureSectionScreenshot({
    section: "funds",
    viewport: "mobile-320",
    measuredFound: true,
    locatorCount: 1,
    capture: async () => {
      throw new Error("capture timeout");
    },
    warn,
  });
  assert.deepEqual(errored, { status: "failed", file: null });
  assert.equal(warnings.length, 3);
});

test("summary validation rejects missing, duplicate, unknown, or mismatched screenshot rows", () => {
  const baseline = buildCompleteRows();
  assert.equal(evaluateSectionAuditSummary(baseline).complete, true);

  // Missing row
  assert.equal(evaluateSectionAuditSummary(baseline.slice(0, 24)).complete, false);

  // Duplicate row
  assert.equal(evaluateSectionAuditSummary([...baseline, baseline[0]]).complete, false);

  // Absent row claiming an image filename
  const absentWithFile = structuredClone(baseline);
  absentWithFile[0].data.found = false;
  absentWithFile[0].screenshot = { status: "absent", file: "projects-mobile-320.png" };
  assert.equal(evaluateSectionAuditSummary(absentWithFile).complete, false);

  // Captured row with wrong filename
  const wrongFile = structuredClone(baseline);
  wrongFile[0].screenshot = { status: "captured", file: "wrong.png" };
  assert.equal(evaluateSectionAuditSummary(wrongFile).complete, false);

  // Footer with unexpected status
  const badFooter = structuredClone(baseline);
  badFooter[4].screenshot = { status: "captured", file: "footer-mobile-320.png" };
  assert.equal(evaluateSectionAuditSummary(badFooter).complete, false);
});

test("runWithOwnedCleanup attempts every close and preserves primary error", async () => {
  const closed = [];
  const primary = new Error("full-page capture failed");
  await assert.rejects(
    runWithOwnedCleanup(async () => {
      throw primary;
    }, [
      async () => {
        closed.push("context");
        throw new Error("context close failed");
      },
      async () => {
        closed.push("browser");
        throw new Error("browser close failed");
      },
    ]),
    (err) => err === primary,
  );
  assert.deepEqual(closed, ["context", "browser"]);
});
