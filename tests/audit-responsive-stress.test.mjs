import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { finalizeAuditReport, requireAuditPage } from "../scripts/responsive-stress-output.mjs";

const sampleViewports = [
  { name: "mobile-320", width: 320, height: 568 },
  { name: "desktop-1440", width: 1440, height: 900 },
];

function sampleReport() {
  return {
    contract_version: "bounded_worker_report_v1",
    timestamp: "2026-12-20T00:00:00.000Z",
    baseUrl: "http://localhost:3000",
    viewportsTested: sampleViewports.map((vp) => `${vp.name} (${vp.width}x${vp.height})`),
    pageOverflows: [{ viewport: "desktop-1440", route: "/", scrollWidth: 1460 }],
    internalScrollers: [],
    touchTargetViolations: [],
    textLegibilityIssues: [],
    drawerAudit: [
      { viewport: "mobile-320", drawerData: { triggerFound: false }, screenshot: null },
    ],
    dialogAudit: [{ viewport: "desktop-1440", termPopover: { found: true, opened: true } }],
    summaryFindings: [],
  };
}

test("requireAuditPage accepts exact canonical URLs and rejects failed or drifted navigations", () => {
  const okResponse = (url, ok = true) => ({ ok: () => ok, url: () => url });
  const page = (url) => ({ url: () => url });

  assert.doesNotThrow(() =>
    requireAuditPage(
      page("http://localhost:3000/events/"),
      okResponse("http://localhost:3000/events"),
      "http://localhost:3000/events",
    ),
  );
  assert.throws(
    () =>
      requireAuditPage(
        page("http://localhost:3000/events"),
        okResponse("http://localhost:3000/events", false),
        "http://localhost:3000/events",
      ),
    /successful response/,
  );
  assert.throws(
    () =>
      requireAuditPage(
        page("http://localhost:3000/access"),
        okResponse("http://localhost:3000/access"),
        "http://localhost:3000/events",
      ),
    /requested page/,
  );
});

test("finalizeAuditReport writes results.json with exit 0 when all checks pass", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fte-stress-ok-"));
  const logs = [];
  const errors = [];
  try {
    const outcome = finalizeAuditReport({
      outputDir: dir,
      report: sampleReport(),
      failedChecks: [],
      viewports: sampleViewports,
      log: (m) => logs.push(m),
      errorLog: (m) => errors.push(m),
    });
    assert.equal(outcome.exitCode, 0);
    assert.equal(outcome.incomplete, false);
    assert.equal(path.basename(outcome.outputPath), "results.json");
    assert.equal(existsSync(path.join(dir, "results.json")), true);
    assert.equal(existsSync(path.join(dir, "results.incomplete.json")), false);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /Audit fully finished/);
    assert.equal(errors.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("finalizeAuditReport fails incomplete audits while preserving partial findings", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fte-stress-incomplete-"));
  const logs = [];
  const errors = [];
  try {
    const failedChecks = [
      { stage: "route", route: "/events", viewport: "mobile-320" },
      { stage: "drawer", route: "/", viewport: "mobile-320" },
    ];
    const outcome = finalizeAuditReport({
      outputDir: dir,
      report: sampleReport(),
      failedChecks,
      viewports: sampleViewports,
      log: (m) => logs.push(m),
      errorLog: (m) => errors.push(m),
    });
    assert.equal(outcome.exitCode, 1);
    assert.equal(outcome.incomplete, true);
    assert.equal(path.basename(outcome.outputPath), "results.incomplete.json");
    assert.equal(existsSync(path.join(dir, "results.json")), false);
    assert.equal(logs.length, 0);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /Audit incomplete: 2 failed checks/);

    const saved = JSON.parse(readFileSync(outcome.outputPath, "utf8"));
    assert.equal(saved.incomplete, true);
    assert.deepEqual(saved.failedChecks, failedChecks);
    assert.deepEqual(saved.viewportsPlanned, ["mobile-320 (320x568)", "desktop-1440 (1440x900)"]);
    assert.deepEqual(saved.viewportsTested, ["desktop-1440 (1440x900)"]);
    assert.equal(saved.pageOverflows.length, 1);
    assert.equal(saved.drawerAudit.length, 1);
    assert.equal(saved.dialogAudit.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
