import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  assertCompleteNodeReport,
  assertCompleteVitestReport,
  runUnitTests,
  unitTestEnvironment,
  unitWorkerCount,
} from "../scripts/run-unit-tests.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
// ESLint's declared dependency supplies the YAML parser without the optional tools.
const { load } = createRequire(require.resolve("@eslint/eslintrc/package.json"))("js-yaml");
const versions = { "@electric-sql/pglite": "0.3.14", jsdom: "26.1.0" };
const tools = {
  "@electric-sql/pglite": "export class PGlite {}",
  jsdom: "export class JSDOM {}",
};

async function sandbox(fn, sources = tools) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fte-unit-ci-"));
  const manifest = path.join(directory, "package.json");
  try {
    fs.writeFileSync(manifest, JSON.stringify({ private: true, devDependencies: versions }));
    for (const [name, source] of Object.entries(sources)) {
      const target = path.join(directory, "node_modules", name);
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(
        path.join(target, "package.json"),
        JSON.stringify({ name, version: versions[name], type: "module", main: "index.js" }),
      );
      fs.writeFileSync(path.join(target, "index.js"), source);
    }
    return await fn(manifest);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function completeVitestReport() {
  return {
    success: true,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    numTotalTests: 1,
    numPassedTests: 1,
    numTotalTestSuites: 1,
    numPassedTestSuites: 1,
    testResults: [
      {
        name: "/synthetic/complete.test.ts",
        status: "passed",
        assertionResults: [{ status: "passed" }],
      },
    ],
  };
}
const completeNodeReport = "# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n";

function writeReport(args, content) {
  if (args[0] === "--test") {
    const destination = args.find(
      (arg) => arg.startsWith("--test-reporter-destination=") && !arg.endsWith("=stdout"),
    );
    fs.writeFileSync(
      destination.slice("--test-reporter-destination=".length),
      content ?? completeNodeReport,
    );
  } else {
    const destination = args.find((arg) => arg.startsWith("--outputFile.json="));
    fs.writeFileSync(
      destination.slice("--outputFile.json=".length),
      content ?? JSON.stringify(completeVitestReport()),
    );
  }
}

for (const missing of Object.keys(tools)) {
  test(`fails before launching tests when ${missing} is missing`, async () => {
    let launches = 0;
    await sandbox(
      async (manifest) => {
        await assert.rejects(
          runUnitTests({ manifest, spawn: () => launches++ }),
          (error) =>
            error.message.includes(`Required test dependency ${missing} is unavailable`) &&
            error.message.includes("npm ci --prefix tests/tooling --ignore-scripts --no-bin-links"),
        );
        assert.equal(launches, 0);
      },
      Object.fromEntries(Object.entries(tools).filter(([name]) => name !== missing)),
    );
  });
}

test("rejects ancestor module fallback when isolated tooling is absent", async () => {
  await sandbox(async (manifest) => {
    const child = path.join(path.dirname(manifest), "child-tooling");
    fs.mkdirSync(child);
    const childManifest = path.join(child, "package.json");
    fs.copyFileSync(manifest, childManifest);
    assert.match(createRequire(childManifest).resolve("jsdom"), /node_modules/);
    await assert.rejects(unitTestEnvironment(childManifest), /Required test dependency/);
  });
});

test("rejects external package symlinks even when versions match", async () => {
  await sandbox(async (manifest) => {
    const child = path.join(path.dirname(manifest), "child-tooling");
    fs.mkdirSync(path.join(child, "node_modules"), { recursive: true });
    const childManifest = path.join(child, "package.json");
    fs.copyFileSync(manifest, childManifest);
    fs.symlinkSync(
      path.join(path.dirname(manifest), "node_modules/@electric-sql"),
      path.join(child, "node_modules/@electric-sql"),
    );
    await assert.rejects(unitTestEnvironment(childManifest), /Required test dependency/);
  });
});

test("rejects a package entry resolving outside its own package", async () => {
  await sandbox(async (manifest) => {
    const target = path.join(path.dirname(manifest), "node_modules/jsdom/package.json");
    fs.writeFileSync(
      target,
      JSON.stringify({
        name: "jsdom",
        version: "26.1.0",
        type: "module",
        main: "../../outside.js",
      }),
    );
    fs.writeFileSync(path.join(path.dirname(manifest), "outside.js"), "export class JSDOM {}");
    await assert.rejects(unitTestEnvironment(manifest), /Required test dependency jsdom/);
  });
});

for (const change of [{ version: "26.0.0" }, { name: "not-jsdom" }]) {
  test(`rejects an unexpected installed package: ${JSON.stringify(change)}`, async () => {
    await sandbox(async (manifest) => {
      const target = path.join(path.dirname(manifest), "node_modules/jsdom/package.json");
      fs.writeFileSync(
        target,
        JSON.stringify({ ...JSON.parse(fs.readFileSync(target, "utf8")), ...change }),
      );
      await assert.rejects(unitTestEnvironment(manifest), /Required test dependency jsdom/);
    });
  });
}

test("rejects an unpinned tool declaration", async () => {
  await sandbox(async (manifest) => {
    fs.writeFileSync(
      manifest,
      JSON.stringify({ devDependencies: { ...versions, jsdom: "^26.1.0" } }),
    );
    await assert.rejects(unitTestEnvironment(manifest), /Required test dependency jsdom/);
  });
});

for (const invalid of ["export const JSDOM = null", "throw new Error('broken installation')"]) {
  test(`rejects an unusable module: ${invalid}`, async () => {
    await sandbox(
      async (manifest) => {
        await assert.rejects(unitTestEnvironment(manifest), /Required test dependency jsdom/);
      },
      { ...tools, jsdom: invalid },
    );
  });
}

test("sets every gating variable and overrides inherited tool paths", async () => {
  await sandbox(async (manifest) => {
    const env = await unitTestEnvironment(manifest, {
      PATH: "/synthetic-bin",
      CLEARANCE_PGLITE_MODULE: "/missing-pglite.js",
      CLEARANCE_JSDOM_MODULE: "",
      FTE_JSDOM_MODULE: "/missing-jsdom.js",
    });
    assert.equal(env.PATH, "/synthetic-bin");
    assert.equal(env.CLEARANCE_JSDOM_MODULE, env.FTE_JSDOM_MODULE);
    assert.equal(typeof (await import(env.CLEARANCE_PGLITE_MODULE)).PGlite, "function");
    assert.equal(typeof (await import(env.FTE_JSDOM_MODULE)).JSDOM, "function");
  });
});

test("bounds default Vitest workers and accepts positive integer overrides", () => {
  for (const [available, expected] of [
    [1, 2],
    [2, 2],
    [3, 3],
    [4, 4],
    [32, 4],
  ]) {
    assert.equal(unitWorkerCount(undefined, available), expected);
  }
  assert.equal(unitWorkerCount("1", 4), 1);
  assert.equal(unitWorkerCount("6", 4), 6);
  for (const override of ["", "0", "-1", "2.5", "2e1", " 2", "9007199254740992"]) {
    assert.throws(() => unitWorkerCount(override, 4), /FTE_UNIT_WORKERS/);
  }
});

test("runs all Vitest and Node files with isolated forks, full console output, and fresh reports", async () => {
  await sandbox(async (manifest) => {
    const calls = [];
    assert.equal(
      await runUnitTests({
        manifest,
        inherited: { FTE_UNIT_WORKERS: "3" },
        spawn: (...args) => {
          calls.push(args);
          writeReport(args[1]);
          return { status: 0 };
        },
      }),
      0,
    );
    assert.equal(calls.length, 2);
    assert.equal(calls[0][0], process.execPath);
    assert.equal(path.basename(calls[0][1][0]), "vitest.mjs");
    assert.deepEqual(calls[0][1].slice(1, -1), [
      "run",
      "--pool=forks",
      "--isolate",
      "--maxWorkers=3",
      "--reporter=default",
      "--reporter=json",
    ]);
    const jsonPath = calls[0][1].at(-1).slice("--outputFile.json=".length);
    assert.equal(fs.existsSync(jsonPath), false, "unique report directory is cleaned up");
    assert.deepEqual(calls[1][1].slice(0, 4), [
      "--test",
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      "--test-reporter=tap",
    ]);
    assert.deepEqual(
      calls[1][1].slice(5),
      fs
        .readdirSync(path.join(root, "tests"))
        .filter((name) => name.endsWith(".test.mjs"))
        .sort()
        .map((name) => path.join(root, "tests", name)),
    );
    for (const [, , options] of calls) {
      assert.equal(options.cwd, root);
      assert.equal(options.stdio, "inherit");
      for (const key of ["CLEARANCE_PGLITE_MODULE", "CLEARANCE_JSDOM_MODULE", "FTE_JSDOM_MODULE"]) {
        assert.match(options.env[key], /^file:/);
      }
    }
  });
});

for (const status of [1, 27, null]) {
  test(`fails closed and stops after a child exits with status ${status}`, async () => {
    await sandbox(async (manifest) => {
      let launches = 0;
      assert.equal(
        await runUnitTests({
          manifest,
          spawn: () => {
            launches++;
            return { status };
          },
        }),
        status ?? 1,
      );
      assert.equal(launches, 1);
    });
  });
}

test("propagates Node regression failures after Vitest succeeds", async () => {
  await sandbox(async (manifest) => {
    let launches = 0;
    assert.equal(
      await runUnitTests({
        manifest,
        spawn: (_command, args) => {
          if (++launches === 1) {
            writeReport(args);
            return { status: 0 };
          }
          return { status: 2 };
        },
      }),
      2,
    );
    assert.equal(launches, 2);
  });
});

test("propagates failures to launch the test process", async () => {
  await sandbox(async (manifest) => {
    const error = new Error("spawn failed");
    await assert.rejects(runUnitTests({ manifest, spawn: () => ({ error }) }), error);
  });
});

for (const stage of ["Vitest", "Node"]) {
  for (const content of [undefined, "not a report"]) {
    test(`rejects ${stage} missing or malformed report: ${content}`, async () => {
      await sandbox(async (manifest) => {
        let launches = 0;
        await assert.rejects(
          runUnitTests({
            manifest,
            spawn: (_command, args) => {
              launches++;
              if ((stage === "Vitest" && launches === 1) || (stage === "Node" && launches === 2)) {
                if (content !== undefined) writeReport(args, content);
              } else writeReport(args);
              return { status: 0 };
            },
          }),
        );
        assert.equal(launches, stage === "Vitest" ? 1 : 2);
      });
    });
  }
}

test("accepts complete Vitest and Node reports", () => {
  assert.doesNotThrow(() => assertCompleteVitestReport(completeVitestReport()));
  assert.doesNotThrow(() => assertCompleteNodeReport(completeNodeReport));
});

for (const field of [
  "numPendingTests",
  "numTodoTests",
  "numPendingTestSuites",
  "numFailedTests",
  "numFailedTestSuites",
]) {
  for (const value of [1, undefined]) {
    test(`rejects Vitest ${field}=${value}`, () => {
      assert.throws(
        () => assertCompleteVitestReport({ ...completeVitestReport(), [field]: value }),
        /Incomplete Vitest/,
      );
    });
  }
}

for (const change of [
  { success: false },
  { numTotalTests: 0, numPassedTests: 0 },
  { numPassedTests: 0 },
  { numPassedTestSuites: 0 },
  { testResults: [] },
  {
    testResults: [
      {
        name: "/synthetic/failed.test.ts",
        status: "failed",
        assertionResults: [{ status: "passed" }],
      },
    ],
  },
  {
    testResults: [{ name: "/synthetic/empty.test.ts", status: "passed", assertionResults: [] }],
  },
  ...["skipped", "pending", "todo"].map((status) => ({
    testResults: [
      { name: `/synthetic/${status}.test.ts`, status: "passed", assertionResults: [{ status }] },
    ],
  })),
]) {
  test(`rejects incomplete Vitest results: ${JSON.stringify(change)}`, () => {
    assert.throws(
      () => assertCompleteVitestReport({ ...completeVitestReport(), ...change }),
      /Incomplete Vitest/,
    );
  });
}

test("accepts distinct named Vitest file records and rejects duplicate or unnamed records", () => {
  const distinctPair = {
    ...completeVitestReport(),
    numTotalTests: 2,
    numPassedTests: 2,
    numTotalTestSuites: 3,
    numPassedTestSuites: 3,
    testResults: [
      {
        name: "/synthetic/alpha.test.ts",
        status: "passed",
        assertionResults: [{ status: "passed" }],
      },
      {
        name: "/synthetic/beta.test.ts",
        status: "passed",
        assertionResults: [{ status: "passed" }],
      },
    ],
  };
  assert.doesNotThrow(() => assertCompleteVitestReport(distinctPair));

  for (const duplicateName of ["/synthetic/alpha.test.ts", " /synthetic/alpha.test.ts "]) {
    assert.throws(
      () =>
        assertCompleteVitestReport({
          ...distinctPair,
          testResults: [
            distinctPair.testResults[0],
            { ...distinctPair.testResults[1], name: duplicateName },
          ],
        }),
      /Incomplete Vitest/,
    );
  }

  for (const badName of [undefined, null, "", "   ", 42]) {
    const file = { status: "passed", assertionResults: [{ status: "passed" }] };
    if (badName !== undefined) file.name = badName;
    assert.throws(
      () =>
        assertCompleteVitestReport({
          ...completeVitestReport(),
          testResults: [file],
        }),
      /Incomplete Vitest/,
    );
  }
});

for (const field of ["fail", "cancelled", "skipped", "todo"]) {
  test(`rejects Node ${field}`, () => {
    assert.throws(
      () => assertCompleteNodeReport(completeNodeReport.replace(`# ${field} 0`, `# ${field} 1`)),
      /Incomplete Node/,
    );
  });
}

test("rejects empty or ambiguous Node reports", () => {
  for (const report of [
    "",
    completeNodeReport + "# tests 1\n",
    completeNodeReport.replace("# tests 1", "# tests 0"),
  ]) {
    assert.throws(() => assertCompleteNodeReport(report), /Incomplete Node/);
  }
});

for (const mode of ["pass", "skip", "todo"]) {
  test(`validates a real Node TAP report for a ${mode} test`, async () => {
    await sandbox(async (manifest) => {
      const fixture = path.join(path.dirname(manifest), "probe.test.mjs");
      fs.writeFileSync(
        fixture,
        `import { test } from 'node:test'; test${mode === "pass" ? "" : `.${mode}`}('synthetic', () => {});`,
      );
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", fixture], {
        encoding: "utf8",
        env,
      });
      assert.equal(result.status, 0);
      assert.match(result.stdout, /^# tests 1$/m);
      if (mode === "pass") assert.doesNotThrow(() => assertCompleteNodeReport(result.stdout));
      else assert.throws(() => assertCompleteNodeReport(result.stdout), /Incomplete Node/);
    });
  });
}

test("CI runs every Quality gate in parallel and requires all results before validating coverage", () => {
  const workflow = load(fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8"));
  const unit = workflow.jobs["unit-integration"];
  const staticChecks = workflow.jobs["static-checks"];
  const e2e = workflow.jobs.e2e;
  const verify = workflow.jobs.verify;
  assert.deepEqual(workflow.on, { push: { branches: ["main"] }, pull_request: null });
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.equal(workflow.concurrency["cancel-in-progress"], true);
  assert.equal(unit["timeout-minutes"], 45);
  for (const job of [unit, staticChecks, e2e]) {
    assert.equal(job.needs, undefined);
    assert.equal(job.if, undefined);
    assert.equal(job["continue-on-error"], undefined);
    assert.ok(
      job.steps.every((step) => step.if === undefined && step["continue-on-error"] === undefined),
    );
  }
  assert.deepEqual(verify.needs, ["static-checks", "unit-integration", "e2e"]);
  assert.equal(verify.if, "${{ always() }}");
  const guard = verify.steps[0];
  assert.equal(guard.if, undefined);
  assert.deepEqual(guard.env, {
    STATIC_RESULT: "${{ needs.static-checks.result }}",
    UNIT_RESULT: "${{ needs.unit-integration.result }}",
    E2E_RESULT: "${{ needs.e2e.result }}",
  });
  const succeeded = { STATIC_RESULT: "success", UNIT_RESULT: "success", E2E_RESULT: "success" };
  assert.equal(spawnSync("sh", ["-c", guard.run], { env: succeeded }).status, 0);
  for (const key of Object.keys(succeeded)) {
    for (const result of ["failure", "cancelled", "skipped", ""]) {
      assert.equal(
        spawnSync("sh", ["-c", guard.run], { env: { ...succeeded, [key]: result } }).status,
        1,
      );
    }
  }
  assert.equal(
    verify.steps.at(-1).run,
    "node scripts/e2e-shards.mjs verify playwright-report/quality",
  );
  assert.ok(
    verify.steps.every((step) => step.if === undefined && step["continue-on-error"] === undefined),
  );
  assert.deepEqual(e2e.strategy, { "fail-fast": false, matrix: { shard: [1, 2, 3, 4] } });
  assert.deepEqual(
    staticChecks.steps.filter((step) => step.run).map((step) => step.run),
    [
      "pnpm install --frozen-lockfile",
      "node scripts/validate-env.mjs",
      "pnpm audit --prod --audit-level high",
      "pnpm format:check",
      "pnpm lint",
      "pnpm typecheck",
      "pnpm build",
      "node scripts/verify-production-sandbox-isolation.mjs",
    ],
  );
  assert.deepEqual(
    e2e.steps.filter((step) => step.run).map((step) => step.run),
    [
      "pnpm install --frozen-lockfile",
      "pnpm exec playwright install --with-deps chromium",
      'pnpm test:e2e:ci:shard playwright-report/quality "$SHARD"',
    ],
  );
  const runs = unit.steps.filter((step) => step.run).map((step) => step.run);
  assert.deepEqual(runs, [
    "pnpm install --frozen-lockfile",
    "npm ci --prefix tests/tooling --ignore-scripts --no-bin-links",
    "pnpm test:ci",
  ]);
  for (const name of ["unit-integration", "static-checks", "e2e", "verify"]) {
    const setup = workflow.jobs[name].steps.filter(
      (step) => typeof step.uses === "string" && /^actions\/setup-node@\S+$/.test(step.uses),
    );
    assert.equal(setup.length, 1, `${name} must use exactly one actions/setup-node step`);
    assert.equal(setup[0].with?.["node-version"], "22.24.0", `${name} Node pin`);
  }
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(packageJson.scripts["test:ci"], "node scripts/run-unit-tests.mjs");
  assert.equal(packageJson.scripts["test:e2e:ci:shard"], "node scripts/e2e-shards.mjs run");
  assert.match(packageJson.scripts.test, /node --test tests\/\*\.test\.mjs/);
});

test("test tooling is exactly pinned with complete registry integrity records", () => {
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(root, "tests/tooling/package.json"), "utf8"),
  );
  const lock = JSON.parse(
    fs.readFileSync(path.join(root, "tests/tooling/package-lock.json"), "utf8"),
  );
  assert.deepEqual(packageJson.devDependencies, versions);
  assert.deepEqual(lock.packages[""].devDependencies, packageJson.devDependencies);
  assert.equal(lock.lockfileVersion, 3);
  for (const [name, version] of Object.entries(packageJson.devDependencies)) {
    assert.equal(lock.packages[`node_modules/${name}`].version, version);
  }
  for (const [name, entry] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(entry.integrity, /^sha512-/);
    assert.equal(entry.dev, true);
  }
});

test("Dependabot uses the npm ecosystem for the root pnpm lockfile", () => {
  const config = load(fs.readFileSync(path.join(root, ".github/dependabot.yml"), "utf8"));
  assert.ok(
    config.updates.some(
      (update) => update.directory === "/" && update["package-ecosystem"] === "npm",
    ),
  );
  assert.ok(config.updates.every((update) => update["package-ecosystem"] !== "pnpm"));
});
