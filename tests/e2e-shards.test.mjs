import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { discoveryCommands } from "../scripts/check-browser-coverage.mjs";
import { shardPlan, verifyShardCoverage } from "../scripts/e2e-shards.mjs";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const script = require("../package.json").scripts["test:e2e:ci"];
const cli = join(dirname(require.resolve("@playwright/test/package.json")), "cli.js");

function list(args) {
  const env = { ...process.env, CI: "true" };
  delete env.NODE_TEST_CONTEXT;
  delete env.PLAYWRIGHT_JSON_OUTPUT_FILE;
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    env,
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(
    result.status,
    0,
    result.stderr || result.error?.message || result.stdout.slice(-1500),
  );
  return JSON.parse(result.stdout);
}

function* cases(suite) {
  for (const spec of suite.specs) yield* spec.tests;
  for (const nested of suite.suites ?? []) yield* cases(nested);
}

function dryRunAsPassed(args) {
  // Ask real Playwright to apply the shard's paths and filters without starting
  // Chromium or Next. Convert the discovered cases to synthetic result records.
  const report = list(args.toSpliced(2, 1, "--reporter=json", "--list"));
  report.config.argv.splice(4, 2, "--reporter=list,json");
  for (const item of report.suites.flatMap((suite) => [...cases(suite)])) {
    item.status = "expected";
    item.results = [{ status: "passed", retry: 0, errors: [] }];
  }
  report.stats.expected = report.stats.skipped;
  report.stats.skipped = 0;
  return report;
}

test("four shards preserve the exact 35 release files and keep focused recovery and native PDF cases at zero retries", () => {
  const plan = shardPlan(script);
  assert.deepEqual(
    plan.map(({ id }) => id),
    [1, 2, 3, 4],
  );
  const groups = plan.flatMap(({ groups }) => groups);
  const files = groups.filter(({ name }) => name !== "native").flatMap(({ files }) => files);
  const baseline = script.match(/tests\/e2e\/[\w-]+\.spec\.ts/g);
  assert.equal(files.length, 35);
  assert.equal(new Set(files).size, 35);
  assert.deepEqual([...files].sort(), baseline.sort());
  const focused = plan[1].groups.find(({ name }) => name === "focused");
  assert.ok(focused);
  assert.ok(focused.args.includes("--retries=0"));
  assert.ok(focused.files.includes("tests/e2e/admin-records.spec.ts"));
  assert.ok(focused.files.includes("tests/e2e/admin-payables-empty-state.spec.ts"));
  assert.ok(focused.files.includes("tests/e2e/public-services-pages.spec.ts"));
  const focusedGrep = focused.args[focused.args.indexOf("--grep") + 1];
  assert.match(focusedGrep, /Attendance links and queries preserve the selected term/);
  assert.match(
    focusedGrep,
    /Historical Attendance stays visible and aligned on desktop with Payment disabled/,
  );
  const native = groups.filter(({ name }) => name === "native");
  assert.equal(native.length, 1);
  assert.deepEqual(native[0].files, ["tests/e2e/document-pdf-preview.spec.ts"]);
  assert.ok(native[0].args.includes("--retries=0"));
  assert.throws(
    () => shardPlan(script.replace(" tests/e2e/admin-dashboard.spec.ts", "")),
    /ordinary shard assignment/,
  );
  assert.throws(
    () =>
      shardPlan(
        script.replace(
          "tests/e2e/legacy-document-delete.spec.ts",
          "tests/e2e/admin-dashboard.spec.ts",
        ),
      ),
    /duplicate specs/,
  );
});

test("real Playwright discovery proves case parity and the fan-in rejects invalid evidence", () => {
  const lists = discoveryCommands(script).map(({ args }) => list(args));
  const executions = Object.fromEntries(
    shardPlan(script).flatMap(({ id, groups }) =>
      groups.map(({ name, args }) => [`${id}/${name}`, dryRunAsPassed(args)]),
    ),
  );
  const verify = (reports = executions) =>
    verifyShardCoverage(script, lists, (id, name) => reports[`${id}/${name}`]);
  const total = lists.reduce((sum, report) => sum + report.stats.skipped, 0);
  assert.deepEqual(verify(), { specs: 35, cases: total, native: 2 });

  for (const [key, mutate, error] of [
    ["4/ordinary", (r) => delete r["4/ordinary"], /4 ordinary/],
    ["2/focused", (r) => r["2/focused"].config.argv.push("--last-failed"), /command/],
    ["1/native", (r) => r["1/native"].config.argv.splice(5, 1), /command/],
    [
      "1/native",
      (r) => (r["1/native"].suites[0].specs[0].title += " wrong width"),
      /case coverage/,
    ],
    [
      "1/native",
      (r) => r["1/native"].suites[0].specs.push(r["1/native"].suites[0].specs[0]),
      /duplicate case/,
    ],
    [
      "1/native",
      (r) => {
        const item = cases(r["1/native"].suites[0]).next().value;
        item.status = "flaky";
        item.results.unshift({ status: "failed", retry: 0 });
        item.results[1].retry = 1;
      },
      /permitted retry/,
    ],
    [
      "3/ordinary",
      (r) => (cases(r["3/ordinary"].suites[0]).next().value.status = "skipped"),
      /first-attempt pass/,
    ],
  ]) {
    const changed = structuredClone(executions);
    assert.ok(changed[key]);
    mutate(changed);
    assert.throws(() => verify(changed), error);
  }

  const retried = structuredClone(executions);
  const ordinary = retried["3/ordinary"];
  const item = cases(ordinary.suites[0]).next().value;
  item.status = "flaky";
  item.results.unshift({ status: "failed", retry: 0 });
  item.results[1].retry = 1;
  ordinary.stats.expected--;
  ordinary.stats.flaky++;
  assert.deepEqual(verify(retried), verify());

  const directory = mkdtempSync(join(tmpdir(), "fte-shard-receipts-"));
  try {
    for (const [key, report] of Object.entries(executions)) {
      const [id, name] = key.split("/");
      const shard = join(directory, `e2e-shard-${id}`);
      mkdirSync(shard, { recursive: true });
      writeFileSync(join(shard, `${name}.json`), JSON.stringify(report));
    }
    const verifyFiles = () =>
      spawnSync(process.execPath, ["scripts/e2e-shards.mjs", "verify", directory], {
        cwd: root,
        encoding: "utf8",
      });
    const verified = verifyFiles();
    assert.equal(verified.status, 0, verified.stderr);
    assert.equal(
      verified.stdout.trim().split("\n").at(-1),
      `Coverage matches: ${JSON.stringify(verify())}`,
    );
    rmSync(join(directory, "e2e-shard-1/native.json"));
    const missing = verifyFiles();
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /e2e-shard-1 reports: 1 missing/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
