import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const toolingManifest = new URL("../tests/tooling/package.json", import.meta.url);
const require = createRequire(import.meta.url);

// Resolve and import both tools before starting any tests. In particular, an
// absent optional module must fail CI instead of turning entire suites into skips.
export async function unitTestEnvironment(manifest = toolingManifest, inherited = process.env) {
  const manifestPath = manifest instanceof URL ? fileURLToPath(manifest) : path.resolve(manifest);
  const toolingRoot = realpathSync(path.dirname(manifestPath));
  const expected = JSON.parse(readFileSync(manifestPath, "utf8")).devDependencies;
  const resolveTool = createRequire(manifestPath).resolve;
  const modules = {};
  for (const [name, exportName] of [
    ["@electric-sql/pglite", "PGlite"],
    ["jsdom", "JSDOM"],
  ]) {
    try {
      const packageRoot = path.join(toolingRoot, "node_modules", name);
      // Never fall back to an ancestor's unrelated tools or external symlinks.
      if (realpathSync(packageRoot) !== packageRoot)
        throw new Error("Test tool escaped its install");
      const installed = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8"));
      if (
        !/^\d+\.\d+\.\d+$/.test(expected?.[name] ?? "") ||
        installed.name !== name ||
        installed.version !== expected[name]
      ) {
        throw new Error(`Expected exactly ${name}@${expected?.[name]}`);
      }
      const entry = realpathSync(resolveTool(name));
      if (!entry.startsWith(packageRoot + path.sep))
        throw new Error("Test tool entry escaped its package");
      const moduleUrl = pathToFileURL(entry).href;
      if (typeof (await import(moduleUrl))[exportName] !== "function") {
        throw new Error(`Missing ${exportName} export`);
      }
      modules[name] = moduleUrl;
    } catch (cause) {
      throw new Error(
        `Required test dependency ${name} is unavailable. Run npm ci --prefix tests/tooling --ignore-scripts --no-bin-links.`,
        { cause },
      );
    }
  }
  return {
    ...inherited,
    CLEARANCE_PGLITE_MODULE: modules["@electric-sql/pglite"],
    CLEARANCE_JSDOM_MODULE: modules.jsdom,
    FTE_JSDOM_MODULE: modules.jsdom,
  };
}

export function assertCompleteVitestReport(report) {
  const fail = () => {
    throw new Error(
      "Incomplete Vitest coverage: every collected test must pass, with no skips or todos.",
    );
  };
  if (!report || report.success !== true) fail();
  for (const key of [
    "numFailedTests",
    "numPendingTests",
    "numTodoTests",
    "numFailedTestSuites",
    "numPendingTestSuites",
  ]) {
    if (report[key] !== 0) fail();
  }
  if (
    !Number.isInteger(report.numTotalTests) ||
    report.numTotalTests <= 0 ||
    report.numPassedTests !== report.numTotalTests ||
    !Number.isInteger(report.numTotalTestSuites) ||
    report.numTotalTestSuites <= 0 ||
    report.numPassedTestSuites !== report.numTotalTestSuites ||
    !Array.isArray(report.testResults) ||
    report.testResults.length === 0
  )
    fail();
  let assertions = 0;
  const seenFiles = new Set();
  for (const file of report.testResults) {
    const fileName = typeof file?.name === "string" ? file.name.trim() : "";
    if (!fileName || seenFiles.has(fileName)) fail();
    seenFiles.add(fileName);
    if (file.status !== "passed" || !Array.isArray(file.assertionResults)) fail();
    for (const assertion of file.assertionResults) {
      if (assertion.status !== "passed") fail();
      assertions++;
    }
  }
  if (assertions !== report.numTotalTests) fail();
}

export function assertCompleteNodeReport(report) {
  const counts = {};
  for (const key of ["tests", "pass", "fail", "cancelled", "skipped", "todo"]) {
    const matches = [...report.matchAll(new RegExp(`^# ${key} (\\d+)$`, "gm"))];
    if (matches.length !== 1)
      throw new Error(`Incomplete Node test report: missing or ambiguous ${key}`);
    counts[key] = Number(matches[0][1]);
  }
  if (
    counts.tests <= 0 ||
    counts.pass !== counts.tests ||
    ["fail", "cancelled", "skipped", "todo"].some((key) => counts[key] !== 0)
  ) {
    throw new Error("Incomplete Node coverage: every test must pass, with no skips or todos.");
  }
}

export function unitWorkerCount(override, parallelism = os.availableParallelism()) {
  if (override === undefined) return Math.min(4, Math.max(2, parallelism));
  const workers = Number(override);
  if (!/^[1-9]\d*$/.test(override) || !Number.isSafeInteger(workers)) {
    throw new Error("FTE_UNIT_WORKERS must be a positive integer.");
  }
  return workers;
}

export async function runUnitTests({
  manifest = toolingManifest,
  inherited = process.env,
  spawn = spawnSync,
} = {}) {
  const workers = unitWorkerCount(inherited.FTE_UNIT_WORKERS);
  const env = await unitTestEnvironment(manifest, inherited);
  // A unique report path prevents a missing report from reusing an earlier pass.
  const reportDirectory = mkdtempSync(path.join(os.tmpdir(), "fte-unit-report-"));
  const reportFile = path.join(reportDirectory, "vitest.json");
  const nodeReportFile = path.join(reportDirectory, "node.tap");
  try {
    const suites = [
      [
        path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs"),
        "run",
        "--pool=forks",
        "--isolate",
        `--maxWorkers=${workers}`,
        "--reporter=default",
        "--reporter=json",
        `--outputFile.json=${reportFile}`,
      ],
      [
        "--test",
        "--test-reporter=spec",
        "--test-reporter-destination=stdout",
        "--test-reporter=tap",
        `--test-reporter-destination=${nodeReportFile}`,
        ...readdirSync(path.join(root, "tests"))
          .filter((name) => name.endsWith(".test.mjs"))
          .sort()
          .map((name) => path.join(root, "tests", name)),
      ],
    ];
    for (const [index, args] of suites.entries()) {
      const result = spawn(process.execPath, args, { cwd: root, env, stdio: "inherit" });
      if (result.error) throw result.error;
      if (result.status !== 0) return result.status ?? 1;
      if (index === 0) {
        assertCompleteVitestReport(JSON.parse(readFileSync(reportFile, "utf8")));
      } else {
        assertCompleteNodeReport(readFileSync(nodeReportFile, "utf8"));
      }
    }
    return 0;
  } finally {
    rmSync(reportDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await runUnitTests();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
