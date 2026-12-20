import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  assertBoostAuditCheckoutRoot,
  captureOptionalBoostSection,
  closeBoostBrowserOnExit,
  createBoostAuditRunDir,
} from "../scripts/boost-audit-output.mjs";

test("each Boost audit run writes into its own checkout-local directory without touching prior runs", () => {
  const root = mkdtempSync(path.join(tmpdir(), "fte-boost-audit-"));
  try {
    const legacyDir = path.join(root, "tmp", "boost-audit");
    mkdirSync(legacyDir, { recursive: true });
    const legacyPng = path.join(legacyDir, "desktop-projects.png");
    writeFileSync(legacyPng, "legacy-fixed-path");

    const run1 = createBoostAuditRunDir(root);
    const run2 = createBoostAuditRunDir(root);
    assert.notEqual(run1, run2);
    assert.ok(run1.startsWith(path.join(legacyDir, "run-")));
    assert.ok(run2.startsWith(path.join(legacyDir, "run-")));

    writeFileSync(path.join(run1, "desktop-projects.png"), "run1-projects");
    assert.equal(existsSync(path.join(run2, "desktop-projects.png")), false);
    assert.equal(readFileSync(legacyPng, "utf8"), "legacy-fixed-path");
    assert.equal(readFileSync(path.join(run1, "desktop-projects.png"), "utf8"), "run1-projects");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("assertBoostAuditCheckoutRoot rejects mismatched working directories before allocation", () => {
  assert.doesNotThrow(() =>
    assertBoostAuditCheckoutRoot("/synthetic/checkout", "/synthetic/checkout"),
  );
  assert.throws(
    () => assertBoostAuditCheckoutRoot("/synthetic/other", "/synthetic/checkout"),
    /checkout root/,
  );
  assert.throws(
    () => assertBoostAuditCheckoutRoot("/synthetic/checkout/scripts", "/synthetic/checkout"),
    /checkout root/,
  );
});

test("captureOptionalBoostSection logs explicit omissions and writes only when present", async () => {
  const logs = [];
  const written = [];
  const missingPage = {
    async $() {
      return null;
    },
  };
  const skipped = await captureOptionalBoostSection({
    page: missingPage,
    selector: "#projects",
    runDir: "/synthetic/run-2",
    filename: "desktop-projects.png",
    log: (m) => logs.push(m),
  });
  assert.deepEqual(skipped, { status: "skipped", file: null });
  assert.equal(logs.length, 1);
  assert.match(logs[0], /Skipped optional capture desktop-projects\.png/);

  const presentPage = {
    async $() {
      return {
        async scrollIntoViewIfNeeded() {},
        async screenshot({ path: target }) {
          written.push(target);
        },
      };
    },
    async waitForTimeout() {},
  };
  const captured = await captureOptionalBoostSection({
    page: presentPage,
    selector: "#projects",
    runDir: "/synthetic/run-2",
    filename: "desktop-projects.png",
    log: (m) => logs.push(m),
  });
  assert.deepEqual(captured, { status: "captured", file: "desktop-projects.png" });
  assert.deepEqual(written, [path.join("/synthetic/run-2", "desktop-projects.png")]);
});

test("closeBoostBrowserOnExit closes once and preserves primary capture errors", async () => {
  let closeCalls = 0;
  const primary = new Error("mobile navigation failed");
  await assert.rejects(
    closeBoostBrowserOnExit(
      async () => {
        throw primary;
      },
      async () => {
        closeCalls++;
        throw new Error("browser close also failed");
      },
    ),
    (err) => err === primary,
  );
  assert.equal(closeCalls, 1);

  let cleanCloseCalls = 0;
  const closeOnlyError = new Error("close rejected");
  await assert.rejects(
    closeBoostBrowserOnExit(
      async () => "ok",
      async () => {
        cleanCloseCalls++;
        throw closeOnlyError;
      },
    ),
    (err) => err === closeOnlyError,
  );
  assert.equal(cleanCloseCalls, 1);
});
