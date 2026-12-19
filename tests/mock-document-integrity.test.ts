import { test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
test("fixture withholding refuses generation before loading fixtures or creating any output", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fte-withheld-generator-"));
  try {
    assert.throws(
      () =>
        execFileSync(process.execPath, [path.join(root, "scripts/generate-mock-documents.mjs")], {
          cwd: directory,
          stdio: "pipe",
        }),
      /generation is disabled/,
    );
    assert.deepEqual(fs.readdirSync(directory), []);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

// The former PDF generation/content assertions cannot run while these assets
// are withheld. Restore that coverage only with a separately reviewed restoration.
// These minimal modules exercise the actual generator loader without generating PDFs.
function withFixtureModules(files: Record<string, string>, check: (directory: string) => void) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fte-fixture-loader-"));
  try {
    for (const [file, content] of Object.entries(files)) {
      const target = path.join(directory, "src", file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    check(directory);
    assert.ok(
      !fs.existsSync(path.join(directory, "public")),
      "loader checks must not generate assets",
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function runFixtureLoader(directory: string) {
  const source = fs.readFileSync(path.join(root, "scripts/generate-mock-documents.mjs"), "utf8");
  const marker = "// --- 1b. Fixture version contract";
  assert.ok(source.includes(marker), "fixture loader boundary must remain explicit");
  // Exercise only the historical loader, never the guarded generator entry point.
  const start = source.indexOf("// --- 1. Load domain fixtures");
  assert.ok(start > 0);
  const loader = [
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import { stripTypeScriptTypes } from "node:module";',
    source.slice(start, source.indexOf(marker)),
  ].join("\n");
  return execFileSync(
    process.execPath,
    ["--input-type=module", "-e", `${loader}\nconsole.log(JSON.stringify(pbf));`],
    { cwd: directory, encoding: "utf8", stdio: "pipe" },
  );
}

test("fixture loader resolves relative imports, source aliases and type-only edges", () => {
  withFixtureModules(
    {
      "domain/fixture.ts": "export const count: number = 4;",
      "domain/public-board-fixture.ts": [
        'import { count } from "./fixture";',
        'import { adjustment } from "@/lib/fixture-adjustment";',
        'import type { UnusedType } from "./missing-type-only-module";',
        "export const result = count + adjustment;",
      ].join("\n"),
      "lib/fixture-adjustment.ts": "export const adjustment: number = 2;",
    },
    (directory) => assert.deepEqual(JSON.parse(runFixtureLoader(directory)), { result: 6 }),
  );
});

test("fixture loader rejects a static package import instead of loading it", () => {
  withFixtureModules(
    {
      "domain/fixture.ts": 'import fs from "node:fs"; export const result = !!fs;',
      "domain/public-board-fixture.ts": "export const ready = true;",
    },
    (directory) =>
      assert.throws(() => runFixtureLoader(directory), /Unsupported fixture import: node:fs/),
  );
});

test("fixture loader rejects cycles before generating assets", () => {
  withFixtureModules(
    {
      "domain/fixture.ts": 'import { value } from "./loop"; export const seed = value;',
      "domain/loop.ts": 'import { seed } from "./fixture"; export const value = seed;',
      "domain/public-board-fixture.ts": "export const ready = true;",
    },
    (directory) => assert.throws(() => runFixtureLoader(directory), /Circular fixture import:/),
  );
});

test("withholding stops the generator even with a mismatched fixture version", () => {
  withFixtureModules(
    {
      "domain/fixture.ts": 'export const FIXTURE_VERSION = "unexpected-version";',
      "domain/public-board-fixture.ts": "export const ready = true;",
    },
    (directory) =>
      assert.throws(
        () =>
          execFileSync(process.execPath, [path.join(root, "scripts/generate-mock-documents.mjs")], {
            cwd: directory,
            stdio: "pipe",
          }),
        /generation is disabled/,
      ),
  );
});
