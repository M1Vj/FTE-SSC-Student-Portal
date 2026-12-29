import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkDiscovery,
  checkReportCommand,
  collect,
  discoveryCommands,
  isDirectInvocation,
  match,
  nativePdfCases,
} from "./check-browser-coverage.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const pdf = "tests/e2e/document-pdf-preview.spec.ts";
const nativeGrep =
  "trusted PDF uses the native Chrome viewer without a frame sandbox at (1440|390)px$";
const runArgs = ["test", "--project=chromium", "--reporter=list,json"];

// Whole-file groups balanced against successful hosted run 47058936146, with
// estimates for newer cases and a startup allowance for focused/native runs.
// Estimated loads in seconds: 516, 519, 516, 517.
const ordinaryShards = [
  [
    "admin-dashboard",
    "admin-login-email",
    "clearance-access-isolation",
    "document-pdf-preview",
    "local-auth",
    "admin-events-empty-focus",
    "public-project-filter-recovery",
  ],
  [
    "public-hydration",
    "admin-terms",
    "document-uploads",
    "legacy-public-redirects",
    "admin-past-meetings",
    "smtp-revocation",
    "officer-attendance",
  ],
  [
    "event-attendance",
    "public-theme-acceptance",
    "admin-settings-roster",
    "admin-login-dialog",
    "settings-public-fields",
    "officer-photo-crop",
    "admin-login-intent-history",
  ],
  [
    "event-attendance-upgrade",
    "admin-events",
    "events",
    "public-production-regressions",
    "public-theme-interaction",
    "admin-access-setup",
    "public-project-empty-semester",
    "public-terms-management",
  ],
];

const shardName = (id) => `e2e-shard-${id}`;

export function shardPlan(script) {
  const [ordinary, focused] = discoveryCommands(script);
  const assignments = ordinaryShards.map((files) =>
    files.map((name) => `tests/e2e/${name}.spec.ts`),
  );
  const assigned = assignments.flat();
  if (
    new Set([...assigned, ...focused.files]).size !== assigned.length + focused.files.length ||
    !assigned.includes(pdf)
  ) {
    throw new Error("Shard plan contains duplicate specs or is missing the native PDF spec");
  }
  match(new Set(ordinary.files), new Set(assigned), "ordinary shard assignment");

  return assignments.map((files, index) => {
    const hasPdf = files.includes(pdf);
    const groups = [
      {
        name: "ordinary",
        files,
        args: [...runArgs, ...(hasPdf ? ["--grep-invert", nativeGrep] : []), ...files],
      },
    ];
    if (hasPdf) {
      groups.push({
        name: "native",
        files: [pdf],
        args: [...runArgs, "--retries=0", "--grep", nativeGrep, pdf],
      });
    }
    // Keep the baseline's focused files and their shared grep together.
    if (index === 1) {
      groups.push({
        name: "focused",
        files: focused.files,
        args: [...runArgs, ...focused.args.slice(4)],
      });
    }
    return { id: index + 1, groups };
  });
}

const specPath = (identity) => {
  const [, file] = JSON.parse(identity);
  return file.startsWith("tests/e2e/") ? file : `tests/e2e/${file}`;
};

export function verifyShardCoverage(script, lists, getReport) {
  const plan = shardPlan(script);
  const [ordinary, focused] = discoveryCommands(script).map((command, index) => {
    const ids = collect(lists[index], true);
    checkDiscovery(lists[index], command);
    return ids;
  });
  const native = nativePdfCases(ordinary);
  for (const id of native) ordinary.delete(id);
  const expected = new Set([...ordinary, ...focused, ...native]);
  if (expected.size !== ordinary.size + focused.size + native.size) {
    throw new Error("Full discovery commands overlap");
  }

  const seen = new Set();
  const version = lists[0].config.version;
  if (lists[1].config.version !== version)
    throw new Error("Different Playwright discovery versions");
  for (const { id, groups } of plan) {
    for (const { name, args, files } of groups) {
      const label = `${shardName(id)} ${name}`;
      const report = getReport(id, name);
      try {
        if (report.config.version !== version) throw new Error("Different Playwright version");
        checkReportCommand(report, args, name);
        const actual = collect(report, false, name === "ordinary");
        const wanted =
          name === "native"
            ? native
            : name === "focused"
              ? focused
              : new Set([...ordinary].filter((testId) => files.includes(specPath(testId))));
        match(wanted, actual, "case coverage");
        for (const testId of actual) {
          if (seen.has(testId)) throw new Error("Duplicate executed case");
          seen.add(testId);
        }
      } catch (error) {
        throw new Error(`${label}: ${error.message}`);
      }
    }
  }
  match(expected, seen, "combined Chromium coverage");
  return { specs: new Set([...seen].map(specPath)).size, cases: seen.size, native: native.size };
}

function runPlaywright(args, output) {
  const cli = join(dirname(require.resolve("@playwright/test/package.json")), "cli.js");
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    env: { ...process.env, CI: "true", PLAYWRIGHT_JSON_OUTPUT_FILE: output },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`Playwright exited with ${result.status ?? result.signal}`);
}

function readReport(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`Missing, unreadable or invalid browser report: ${path}`);
  }
}

function main([command, directory, shard, ...extra]) {
  if (
    !directory ||
    extra.length ||
    (command === "verify" && shard !== undefined) ||
    (command !== "verify" && (command !== "run" || !/^[1-4]$/.test(shard ?? "")))
  ) {
    throw new Error("Usage: e2e-shards.mjs run REPORTS 1|2|3|4, or e2e-shards.mjs verify REPORTS");
  }
  const script = require("../package.json").scripts["test:e2e:ci"];
  const plan = shardPlan(script);
  const reports = resolve(directory);
  if (command === "run") {
    const { id, groups } = plan[Number(shard) - 1];
    mkdirSync(reports, { recursive: true });
    const destination = join(reports, shardName(id));
    mkdirSync(destination);
    for (const { name, args } of groups) {
      try {
        runPlaywright(args, join(destination, `${name}.json`));
      } catch (error) {
        console.error(`${shardName(id)} ${name}: ${error.message}`);
        process.exitCode = 1;
      }
    }
    return;
  }

  match(
    new Set(plan.map(({ id }) => shardName(id))),
    new Set(readdirSync(reports)),
    "shard artifacts",
  );
  for (const { id, groups } of plan) {
    match(
      new Set(groups.map(({ name }) => `${name}.json`)),
      new Set(readdirSync(join(reports, shardName(id)))),
      `${shardName(id)} reports`,
    );
  }
  const discovery = mkdtempSync(join(tmpdir(), "fte-browser-discovery-"));
  try {
    const lists = discoveryCommands(script).map(({ args }, index) => {
      const output = join(discovery, `${index}.json`);
      runPlaywright(args, output);
      return readReport(output);
    });
    const receipt = verifyShardCoverage(script, lists, (id, name) =>
      readReport(join(reports, shardName(id), `${name}.json`)),
    );
    console.log("Coverage matches:", JSON.stringify(receipt));
  } finally {
    rmSync(discovery, { recursive: true, force: true });
  }
}

if (isDirectInvocation(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
