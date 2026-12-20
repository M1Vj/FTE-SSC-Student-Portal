// Compare Playwright JSON reports, not checkout identity. Separately verify the
// Git tree and report origins. Matching recorded arguments is not authentication.
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const labels = ["first list", "second list", "first run", "second run", "native run"];
const pdf = "document-pdf-preview.spec.ts";
const nativeIdsFor = (file) =>
  [1440, 390].map((width) =>
    JSON.stringify([
      "chromium",
      file,
      file,
      `trusted PDF uses the native Chrome viewer without a frame sandbox at ${width}px`,
    ]),
  );

function check(value, message) {
  if (!value) throw new Error(message);
}
const array = Array.isArray;
const name = (v) => typeof v === "string" && v.trim().length > 0;
const caseStatuses = new Set(["expected", "unexpected", "flaky", "skipped"]);
const attemptStatuses = new Set(["passed", "failed", "timedOut", "skipped", "interrupted"]);

function checkCaseResult(ok, message, identity, result) {
  if (ok) return;
  // Fingerprints identify the same case within an exact report inventory. Never emit titles,
  // paths, retry error messages, stdout, attachments, or unrecognized enum values.
  const fingerprint = createHash("sha256").update(identity).digest("hex").slice(0, 12);
  const status = caseStatuses.has(result.status) ? result.status : "unknown";
  const attempts = result.results
    .slice(0, 3)
    .map((attempt) => {
      const retry = [0, 1, 2].includes(attempt?.retry) ? attempt.retry : "?";
      const state = attemptStatuses.has(attempt?.status) ? attempt.status : "unknown";
      return `${retry}:${state}`;
    })
    .join(",");
  const count = result.results.length > 3 ? "3+" : String(result.results.length);
  throw new Error(
    `${message} [case=${fingerprint}; status=${status}; count=${count}; attempts=${attempts || "-"}]`,
  );
}

// This is the repository's two-command grammar, not a shell parser. If the CI
// script changes shape, stop for review rather than guessing or executing it.
export function discoveryCommands(script) {
  const commands = typeof script === "string" ? script.split(" && ") : [];
  check(commands.length === 2, "unsupported package test:e2e:ci script");
  const prefix = "playwright test --project=chromium --reporter=list ";
  return commands.map((command, i) => {
    check(command.startsWith(prefix), "unsupported CI browser command");
    let tail = command.slice(prefix.length);
    const args = ["test", "--project=chromium", "--reporter=json", "--list"];
    if (i === 1) {
      const match = /^--retries=0 --grep '([^'\r\n]+)' /.exec(tail);
      check(match, "unsupported second CI browser filter");
      args.push("--retries=0", "--grep", match[1]);
      tail = tail.slice(match[0].length);
    }
    const files = tail.split(" ");
    check(
      files.every((f) => /^tests\/e2e\/[a-zA-Z0-9_-]+\.spec\.ts$/.test(f)) &&
        new Set(files).size === files.length,
      "unsupported or duplicate CI spec path",
    );
    return { args: [...args, ...files], files };
  });
}

export function checkReportCommand(report, args, label) {
  const argv = report?.config?.argv;
  check(
    array(argv) &&
      argv.length === args.length + 2 &&
      name(argv[0]) &&
      name(argv[1]) &&
      args.every((arg, i) => argv[i + 2] === arg),
    `${label} command differs from expected arguments`,
  );
  check(report.config.shard === null, `sharded or unknown ${label}`);
}

export function checkDiscovery(report, { args, files }) {
  checkReportCommand(report, args, "discovery");
  const seenFiles = new Set(
    report.suites.map((s) => (s.file.startsWith("tests/e2e/") ? s.file : `tests/e2e/${s.file}`)),
  );
  match(new Set(files), seenFiles, "discovered spec files");
}

export function collect(report, listOnly, allowRetries = false) {
  const config = report?.config;
  check(
    name(config?.version) &&
      array(config.projects) &&
      config.projects.filter((p) => p?.id === "chromium" && p.name === "chromium").length === 1,
    "missing Playwright version or Chromium project",
  );
  check(array(report?.errors) && !report.errors.length, "report errors or missing errors field");
  check(array(report.suites), "missing suites");
  const ids = new Set();
  let flaky = 0;
  const retryFailures = new Set();
  const repeatedNeighbors = new Set();
  const configuredRetries = config.projects.find(
    (p) => p?.id === "chromium" && p.name === "chromium",
  ).retries;

  function visit(suite, rootFile, parents) {
    check(name(suite?.file) && name(suite.title) && array(suite.specs), "malformed suite");
    check(suite.specs.length || (array(suite.suites) && suite.suites.length), "empty suite");
    const file = rootFile ?? suite.file;
    const titles = rootFile === null ? parents : [...parents, suite.title];
    for (const spec of suite.specs) {
      check(spec?.ok === true && name(spec.file) && name(spec.title), "invalid or failing spec");
      check(array(spec.tests) && spec.tests.length > 0, "spec without tests");
      for (const t of spec.tests) {
        check(t?.projectId === "chromium" && t.projectName === "chromium", "wrong project");
        check(t.expectedStatus === "passed" && array(t.results), "not expected to pass");
        const id = JSON.stringify([t.projectId, file, spec.file, ...titles, spec.title]);
        if (listOnly) {
          // --list marks each unexecuted test skipped and supplies no results.
          check(t.status === "skipped" && !t.results.length, "not a discovery report");
        } else {
          const r = t.results.at(-1);
          const retried = t.results.length > 1;
          checkCaseResult(
            retried
              ? allowRetries && ["expected", "flaky"].includes(t.status)
              : t.status === "expected",
            "not a first-attempt pass or permitted retry",
            id,
            t,
          );
          checkCaseResult(
            r?.status === "passed" &&
              r.retry === t.results.length - 1 &&
              !r.error &&
              array(r.errors) &&
              !r.errors.length,
            "failed, skipped, retried or malformed result",
            id,
            t,
          );
          if (retried) {
            // Keep the same ceiling as the CI Playwright configuration.
            checkCaseResult(
              Number.isInteger(configuredRetries) && r.retry <= configuredRetries && r.retry <= 2,
              "retry limit exceeded",
              id,
              t,
            );
            const earlier = t.results.slice(0, -1);
            // Serial retries replay passing and skipped neighbors of the failed test.
            const failed = (attempt) => ["failed", "timedOut"].includes(attempt?.status);
            checkCaseResult(
              earlier.every(
                (attempt, i) =>
                  attempt?.retry === i &&
                  (failed(attempt) ||
                    (["passed", "skipped"].includes(attempt.status) &&
                      !attempt.error &&
                      array(attempt.errors) &&
                      !attempt.errors.length)),
              ) && earlier.some(failed) === (t.status === "flaky"),
              "malformed retry sequence",
              id,
              t,
            );
            earlier.forEach((attempt, i) => {
              const key = JSON.stringify([file, i]);
              (failed(attempt) ? retryFailures : repeatedNeighbors).add(key);
            });
            if (t.status === "flaky") flaky++;
          }
        }
        check(!ids.has(id), "duplicate case identity");
        ids.add(id);
      }
    }
    if (suite.suites !== undefined) {
      check(array(suite.suites), "malformed nested suites");
      for (const s of suite.suites) visit(s, file, titles);
    }
  }

  for (const s of report.suites) visit(s, null, []);
  check(ids.size, "empty report");
  // The reporter omits serial mode, but a replay needs a failure in the same file and attempt.
  check(
    [...repeatedNeighbors].every((key) => retryFailures.has(key)),
    "repeated attempt has no matching failure",
  );
  const stats = report.stats;
  check(
    stats?.expected === (listOnly ? 0 : ids.size - flaky) &&
      stats.skipped === (listOnly ? ids.size : 0) &&
      stats.flaky === flaky &&
      stats.unexpected === 0,
    "report totals disagree with results",
  );
  return ids;
}

export function match(wanted, seen, label) {
  const missing = [...wanted].filter((id) => !seen.has(id)).length;
  const extra = [...seen].filter((id) => !wanted.has(id)).length;
  check(!missing && !extra, `${label}: ${missing} missing, ${extra} unexpected case(s)`);
}

export function nativePdfCases(inventory) {
  const pairs = [pdf, `tests/e2e/${pdf}`].map(nativeIdsFor);
  const candidates = pairs.filter((pair) => pair.some((id) => inventory.has(id)));
  check(
    candidates.length === 1 && candidates[0].every((id) => inventory.has(id)),
    "first inventory missing or duplicating the exact native PDF pair",
  );
  return new Set(candidates[0]);
}

export function verifyBrowserCoverage(reports, script) {
  const discovery = discoveryCommands(script);
  check(array(reports) && reports.length === 5, "five separate reports required");
  const [first, second, a, b, native] = labels.map((label, i) => {
    try {
      const ids = collect(reports[i], i < 2);
      if (i < 2) checkDiscovery(reports[i], discovery[i]);
      return ids;
    } catch (error) {
      throw new Error(`${label}: ${error.message}`);
    }
  });
  check(
    reports.every((r) => r.config.version === reports[0].config.version),
    "different Playwright versions",
  );
  check(![...second].some((id) => first.has(id)), "discovery commands overlap");
  // JSON locations are relative to Playwright rootDir (test directory or repo).
  const nativeIds = nativePdfCases(first);
  for (const id of nativeIds) first.delete(id);
  match(first, a, labels[2]);
  match(second, b, labels[3]);
  match(nativeIds, native, labels[4]);
  return { ordinaryFirst: a.size, ordinarySecond: b.size, native: native.size };
}

export function isDirectInvocation(url) {
  if (!process.argv[1]) return false;
  if (url === pathToFileURL(process.argv[1]).href) return true;
  try {
    // Node resolves the module path, but argv can retain a checkout directory symlink.
    return url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isDirectInvocation(import.meta.url)) {
  try {
    const paths = process.argv.slice(2);
    check(
      paths.length === 5,
      "usage: check-browser-coverage.mjs FIRST-LIST SECOND-LIST FIRST-RUN SECOND-RUN NATIVE-RUN",
    );
    const reports = paths.map((path, i) => {
      try {
        return JSON.parse(readFileSync(path, "utf8"));
      } catch {
        throw new Error(`${labels[i]}: missing, unreadable or invalid JSON`);
      }
    });
    let script;
    try {
      const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
      script = pkg.scripts["test:e2e:ci"];
    } catch {
      throw new Error("cannot read test:e2e:ci from the adjacent checkout package.json");
    }
    console.log("Coverage matches:", JSON.stringify(verifyBrowserCoverage(reports, script)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
