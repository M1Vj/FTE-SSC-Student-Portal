import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  collect,
  match,
  verifyBrowserCoverage as verify,
} from "../scripts/check-browser-coverage.mjs";

const file = "document-pdf-preview.spec.ts";
const native = [1440, 390].map(
  (n) => `trusted PDF uses the native Chrome viewer without a frame sandbox at ${n}px`,
);
const ordinary = ["withheld", "offline", "timeout", "refused", "missing", "unreadable"];
const filter = "Catalog|Records links";
const args = ["test", "--project=chromium", "--reporter=json", "--list"];
const base = "playwright test --project=chromium --reporter=list";
const script = `${base} tests/e2e/${file} && ${base} --retries=0 --grep '${filter}' tests/e2e/records.spec.ts`;
const verifyBrowserCoverage = (reports) => verify(reports, script);
const receipt = { ordinaryFirst: 6, ordinarySecond: 1, native: 2 };

function report(file, titles, list = false) {
  const stats = {
    skipped: list ? titles.length : 0,
    expected: list ? 0 : titles.length,
    flaky: 0,
    unexpected: 0,
  };
  const specs = titles.map((title) => ({
    file,
    title,
    ok: true,
    tests: [
      {
        projectId: "chromium",
        projectName: "chromium",
        expectedStatus: "passed",
        status: list ? "skipped" : "expected",
        results: list ? [] : [{ status: "passed", retry: 0, errors: [] }],
      },
    ],
  }));
  return {
    config: {
      argv: [
        "/node",
        "/playwright/cli.js",
        ...args,
        ...(file === "records.spec.ts" ? ["--retries=0", "--grep", filter] : []),
        `tests/e2e/${file}`,
      ],
      shard: null,
      version: "1.65.1",
      projects: [{ id: "chromium", name: "chromium", retries: 2 }],
    },
    suites: [{ title: file, file, specs }],
    stats,
    errors: [],
  };
}

function inputs() {
  return [
    report(file, [...native, ...ordinary], true),
    report("records.spec.ts", ["Catalog"], true),
    report(file, ordinary),
    report("records.spec.ts", ["Catalog"]),
    report(file, native),
  ];
}

test("every ordinary case stays in its part and only the two native tests move", () => {
  const baseline = inputs();
  assert.deepEqual(verifyBrowserCoverage(baseline), receipt);
  for (let i = 0; i < baseline.length; i++) {
    for (let j = 0; j < baseline[i].suites[0].specs.length; j++) {
      const altered = structuredClone(baseline);
      altered[i].suites[0].specs[j].title += " replacement";
      assert.throws(() => verifyBrowserCoverage(altered));
    }
  }
  const moved = inputs();
  [moved[2], moved[3]] = [moved[3], moved[2]];
  assert.throws(() => verifyBrowserCoverage(moved), /missing/);
  const omitted = inputs();
  omitted[2].suites[0].specs.pop();
  omitted[2].stats.expected--;
  assert.throws(() => verifyBrowserCoverage(omitted), /1 missing/);
  assert.deepEqual(verifyBrowserCoverage(baseline), receipt);
});

test("accepts another report root, but not a native lookalike in a different directory", () => {
  for (const [dir, ok] of [
    ["tests/e2e/", true],
    ["other/", false],
  ]) {
    const rs = inputs();
    for (const r of rs) {
      for (const suite of r.suites) {
        suite.file = dir + suite.file;
        for (const spec of suite.specs) spec.file = dir + spec.file;
      }
    }
    if (ok) assert.deepEqual(verifyBrowserCoverage(rs), receipt);
    else assert.throws(() => verifyBrowserCoverage(rs), /discovered spec files/);
  }
});

test("nested case names distinguish same-titled tests; project and file changes do not match", () => {
  const rs = inputs();
  for (const i of [1, 3]) {
    const s = rs[i].suites[0];
    s.suites = ["current", "archived"].map((title) => ({ ...structuredClone(s), title }));
    s.specs = [];
    rs[i].stats[i === 1 ? "skipped" : "expected"] = 2;
  }
  assert.equal(verifyBrowserCoverage(rs).ordinarySecond, 2);
  const suite = rs[3].suites[0].suites[0];
  for (const edit of [
    (s) => {
      s.title = "archived";
    },
    (s) => {
      s.specs[0].file = "other.spec.ts";
    },
    (s) => {
      s.specs[0].tests[0].projectName = "mobile";
    },
  ]) {
    const changed = structuredClone(rs);
    edit(changed[3].suites[0].suites[0]);
    assert.throws(() => verifyBrowserCoverage(changed));
  }
  assert.equal(suite.title, "current");
});

test("fails closed on wrong status, retries, malformed or empty reports, and overlapping inventories", () => {
  const edits = [
    (r) => {
      delete r[4].config;
    },
    (r) => {
      r[4].config.version = "other";
    },
    (r) => {
      r[1] = structuredClone(r[0]);
    },
    (r) => {
      r[0] = r[2];
    },
    (r) => {
      r[2] = report(file, []);
    },
    (r) => {
      r[2].suites = null;
    },
    (r) => {
      delete r[2].errors;
    },
    (r) => {
      r[2].errors.push({ message: "setup failed" });
    },
    (r) => {
      r[2].stats.flaky++;
    },
    (r) => {
      r[2].suites[0].specs[0].tests = [];
    },
    (r) => {
      r[2].suites[0].specs[0].ok = false;
    },
    (r) => {
      r[2].suites[0].specs.push(r[2].suites[0].specs[0]);
    },
  ];
  const t = (r) => r[2].suites[0].specs[0].tests[0];
  for (const status of ["skipped", "unexpected", "flaky"])
    edits.push((r) => {
      t(r).status = status;
    });
  for (const status of ["failed", "skipped", "timedOut", "interrupted"])
    edits.push((r) => {
      t(r).results[0].status = status;
    });
  edits.push(
    (r) => {
      t(r).expectedStatus = "failed";
    },
    (r) => {
      t(r).results.push(t(r).results[0]);
    },
    (r) => {
      t(r).results[0].retry = 1;
    },
    (r) => {
      t(r).results[0].errors = [{}];
    },
  );
  for (const edit of edits) {
    const r = inputs();
    edit(r);
    assert.throws(() => verifyBrowserCoverage(r));
  }
  assert.deepEqual(verifyBrowserCoverage(inputs()), receipt);
});

test("CLI accepts real files and fails without exposing report bodies", () => {
  const d = mkdtempSync(join(tmpdir(), "coverage-cli-"));
  try {
    const files = inputs().map((r, index) => {
      const path = join(d, index + ".json");
      writeFileSync(path, JSON.stringify(r));
      return path;
    });
    mkdirSync(join(d, "scripts"));
    const cli = join(d, "scripts", "check-browser-coverage.mjs");
    copyFileSync(
      fileURLToPath(new URL("../scripts/check-browser-coverage.mjs", import.meta.url)),
      cli,
    );
    writeFileSync(join(d, "package.json"), JSON.stringify({ scripts: { "test:e2e:ci": script } }));
    const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(run(files).status, 0);
    assert.equal(run(files.slice(1)).status, 1);
    const failing = inputs()[2];
    const hiddenSpec = failing.suites[0].specs[0];
    hiddenSpec.title = "confidential title";
    hiddenSpec.tests[0].status = "skipped";
    hiddenSpec.tests[0].results = [
      {
        status: "skipped",
        retry: 0,
        stderr: ["confidential log"],
        attachments: ["secret attachment"],
      },
    ];
    writeFileSync(files[2], JSON.stringify(failing));
    const diagnostic = run(files);
    assert.equal(diagnostic.status, 1);
    assert.equal(diagnostic.stdout, "");
    assert.match(
      diagnostic.stderr,
      /not a first-attempt pass or permitted retry \[case=[a-f0-9]{12}; status=skipped; count=1; attempts=0:skipped\]\n$/,
    );
    assert.doesNotMatch(diagnostic.stderr, /confidential|attachment|document-pdf-preview/);
    assert.equal(diagnostic.stderr.trim().split("\n").length, 1);
    writeFileSync(files[2], JSON.stringify(inputs()[2]));
    const linkedScripts = join(d, "linked-scripts");
    symlinkSync(join(d, "scripts"), linkedScripts, "junction");
    const linkedCli = join(linkedScripts, "check-browser-coverage.mjs");
    for (const flags of [[], ["--preserve-symlinks-main"]]) {
      const runLinked = (args) =>
        spawnSync(process.execPath, [...flags, linkedCli, ...args], { encoding: "utf8" });
      const linked = runLinked(files);
      assert.equal(linked.status, 0);
      assert.match(linked.stdout, /Coverage matches:/);
      assert.equal(runLinked(files.slice(1)).status, 1);
    }
    const imported = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "await import(process.env.COVERAGE_TEST_MODULE)",
        join(d, "not-a-file"),
      ],
      {
        encoding: "utf8",
        env: { ...process.env, COVERAGE_TEST_MODULE: pathToFileURL(cli).href },
      },
    );
    assert.equal(imported.status, 0);
    assert.equal(imported.stdout, "");
    assert.equal(imported.stderr, "");
    writeFileSync(files[0], "private-example-not-json");
    const broken = run(files);
    assert.equal(broken.status, 1);
    assert.doesNotMatch(broken.stderr, /private-example/);
    assert.equal(run([join(d, "absent"), ...files.slice(1)]).status, 1);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a matching omission from discovery and execution still fails against the release command", () => {
  const all = inputs();
  const extraFile = "tests/e2e/forms.spec.ts";
  const expanded = script.replace(" && ", ` ${extraFile} && `);
  all[0].config.argv.push(extraFile);
  all[0].suites.push(report("forms.spec.ts", ["Submit"], true).suites[0]);
  all[0].stats.skipped++;
  all[2].suites.push(report("forms.spec.ts", ["Submit"]).suites[0]);
  all[2].stats.expected++;
  assert.equal(verify(all, expanded).ordinaryFirst, 7);
  const narrowed = inputs();
  assert.throws(() => verify(narrowed, expanded), /discovery command/);
  narrowed[0].config.argv.push(extraFile);
  assert.throws(() => verify(narrowed, expanded), /discovered spec files/);
  narrowed[0].suites.push({ file: "forms.spec.ts", title: "forms.spec.ts", specs: [] });
  assert.throws(() => verify(narrowed, expanded), /empty suite/);
  assert.equal(verify(all, expanded).ordinaryFirst, 7);
});

test("catches extra filters, wrong grep, partial runs and unknown command grammar", () => {
  for (const flags of [
    ["--grep", "subset"],
    ["--shard=1/2"],
    ["--last-failed"],
    ["tests/e2e/new.spec.ts"],
  ]) {
    const rs = inputs();
    rs[0].config.argv.push(...flags);
    assert.throws(() => verifyBrowserCoverage(rs), /discovery command/);
  }
  const rs = inputs();
  rs[1].config.argv[rs[1].config.argv.indexOf(filter)] = "Catalog";
  assert.throws(() => verifyBrowserCoverage(rs), /discovery command/);
  for (const field of ["argv", "shard"]) {
    const changed = inputs();
    delete changed[1].config[field];
    assert.throws(() => verifyBrowserCoverage(changed));
  }
  const sharded = inputs();
  sharded[0].config.shard = { total: 2, current: 1 };
  assert.throws(() => verifyBrowserCoverage(sharded), /sharded/);
  for (const bad of [
    null,
    "",
    script + " && echo x",
    script + " --list",
    script.replace("--project=chromium", "--project=mobile"),
    script.replace(" --grep ", " --grep-invert "),
  ]) {
    assert.throws(() => verify(inputs(), bad));
  }
  assert.deepEqual(verifyBrowserCoverage(inputs()), receipt);
});

test("reports an opaque stable fingerprint for the three ambiguous rejection shapes", () => {
  const privateValue = "HIDDEN_TITLE_OR_LOG";
  const seen = [];
  const passed = { status: "passed", retry: 0, errors: [] };
  for (const [status, results, allow, suffix] of [
    [
      "skipped",
      [{ status: "skipped", retry: 0 }],
      true,
      "status=skipped; count=1; attempts=0:skipped",
    ],
    [
      "expected",
      [passed, { ...passed, retry: 1 }],
      false,
      "status=expected; count=2; attempts=0:passed,1:passed",
    ],
    [
      "flaky",
      [
        { status: "failed", retry: 0 },
        { ...passed, retry: 1 },
      ],
      false,
      "status=flaky; count=2; attempts=0:failed,1:passed",
    ],
  ]) {
    const r = report(file, [privateValue]);
    const item = r.suites[0].specs[0].tests[0];
    Object.assign(item, {
      status,
      results: results.map((a) => ({ ...a, error: privateValue, stdout: [privateValue] })),
    });
    assert.throws(
      () => collect(r, false, allow),
      (error) => {
        assert.match(
          error.message,
          /^not a first-attempt pass or permitted retry \[case=[a-f0-9]{12};/,
        );
        assert.ok(error.message.endsWith(suffix + "]"));
        assert.ok(!error.message.includes(privateValue));
        seen.push(/case=([a-f0-9]{12})/.exec(error.message)[1]);
        return true;
      },
    );
  }
  assert.equal(new Set(seen).size, 1);
  const different = report(file, ["different hidden title"]);
  different.suites[0].specs[0].tests[0].status = "skipped";
  assert.throws(
    () => collect(different, false, true),
    (error) => !error.message.includes(seen[0]),
  );
});

test("bounds malformed value and attempt diagnostics without changing exit policy", () => {
  const privateValue = "HIDDEN\nRAW_TRAFFIC\u001b";
  const r = report(file, ["hidden details"]);
  const item = r.suites[0].specs[0].tests[0];
  item.status = privateValue;
  item.results = Array.from({ length: 80 }, () => ({
    retry: privateValue,
    status: privateValue,
    errors: [privateValue],
  }));
  assert.throws(
    () => collect(r, false, true),
    (error) => {
      assert.match(
        error.message,
        /status=unknown; count=3\+; attempts=\?:unknown,\?:unknown,\?:unknown\]$/,
      );
      assert.ok(error.message.length < 170);
      assert.doesNotMatch(error.message, /HIDDEN|RAW_TRAFFIC|hidden details/);
      return true;
    },
  );

  item.status = "expected";
  item.results = [{ retry: 0, status: "skipped", errors: [] }];
  assert.throws(
    () => collect(r, false, true),
    /failed, skipped, retried or malformed result \[case=/,
  );
  item.status = "flaky";
  item.results = [
    { retry: 1, status: "failed" },
    { retry: 1, status: "passed", errors: [] },
  ];
  assert.throws(() => collect(r, false, true), /malformed retry sequence \[case=/);
  item.results = [
    { retry: 0, status: "failed" },
    { retry: 1, status: "passed", errors: [] },
  ];
  r.stats.expected = 0;
  r.stats.flaky = 1;
  assert.equal(collect(r, false, true).size, 1);
  assert.throws(() => collect(r, false, false), /not a first-attempt pass or permitted retry/);
});

test("accepts recovered serial neighbors only when the lane allows retries", () => {
  const titles = ["before failure", "recovers", "after failure"];
  const clean = report(file, titles);
  const recovered = report(file, titles);
  const [before, failure, after] = recovered.suites[0].specs.map((spec) => spec.tests[0]);
  before.results.push({ status: "passed", retry: 1, errors: [] });
  failure.status = "flaky";
  failure.results = [
    { status: "failed", retry: 0, errors: [{ message: "fixture failure" }] },
    { status: "passed", retry: 1, errors: [] },
  ];
  after.results = [
    { status: "skipped", retry: 0, errors: [] },
    { status: "passed", retry: 1, errors: [] },
  ];
  recovered.stats.expected = 2;
  recovered.stats.flaky = 1;

  assert.deepEqual(collect(recovered, false, true), collect(clean, false));
  assert.throws(() => collect(recovered, false), /permitted retry/);

  const twice = structuredClone(recovered);
  const [first, second, third] = twice.suites[0].specs.map((spec) => spec.tests[0]);
  first.status = "flaky";
  first.results[0].status = "failed";
  second.results = [
    { status: "skipped", retry: 0, errors: [] },
    { status: "failed", retry: 1, errors: [{ message: "fixture failure" }] },
  ];
  third.results[1].status = "skipped";
  for (const item of [first, second, third]) {
    item.results.push({ status: "passed", retry: 2, errors: [] });
  }
  twice.stats.expected = 1;
  twice.stats.flaky = 2;
  assert.deepEqual(collect(twice, false, true), collect(clean, false));
  assert.throws(() => collect(twice, false), /permitted retry/);

  const malformed = [
    (cases) => (cases[0].results[0].status = "failed"),
    (cases) => (cases[1].results[0].status = "skipped"),
    (cases) => (cases[0].results[0].errors = [{ message: "not a clean pass" }]),
    (cases) => (cases[2].results[0].retry = 1),
    (cases) => (cases[2].results[0].errors = [{ message: "skipped with an error" }]),
    (cases) => (cases[1].results[1].status = "failed"),
  ];
  for (const change of malformed) {
    const invalid = structuredClone(recovered);
    change(invalid.suites[0].specs.map((spec) => spec.tests[0]));
    assert.throws(() => collect(invalid, false, true));
  }

  const noFailure = structuredClone(recovered);
  noFailure.suites[0].specs.splice(1, 1);
  noFailure.stats.flaky = 0;
  assert.throws(() => collect(noFailure, false, true), /no matching failure/);

  const aboveConfiguredLimit = structuredClone(twice);
  aboveConfiguredLimit.config.projects[0].retries = 1;
  assert.throws(() => collect(aboveConfiguredLimit, false, true), /retry limit exceeded/);

  const aboveLimit = structuredClone(twice);
  aboveLimit.config.projects[0].retries = 3;
  for (const spec of aboveLimit.suites[0].specs) {
    spec.tests[0].results.push({ status: "passed", retry: 3, errors: [] });
  }
  assert.throws(() => collect(aboveLimit, false, true), /retry limit exceeded/);

  const omitted = structuredClone(recovered);
  omitted.suites[0].specs.pop();
  omitted.stats.expected--;
  const actual = collect(omitted, false, true);
  assert.throws(() => match(collect(clean, false), actual, "case coverage"), /1 missing/);
});
