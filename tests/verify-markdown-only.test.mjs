import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { classifyMarkdownOnly, markdownPaths } from "../scripts/verify-markdown-only.mjs";

const prose = "docs/stakeholder-handoff.md";
const guide = "docs/fte-ssc-quick-guide.html";
const template = ".github/pull_request_template.md";
const script = fileURLToPath(new URL("../scripts/verify-markdown-only.mjs", import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "fte-markdown-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = (path, bytes) => {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  };
  const commit = () => {
    git("add", "-A");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "Fixture",
    );
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  write(
    ".prettierrc.json",
    '{"semi":true,"singleQuote":false,"trailingComma":"all","printWidth":100}',
  );
  write(prose, "# Original\n");
  write(template, "# Original template\n");
  write(guide, "<!doctype html>\n");
  write("README.md", "# Original README\n");
  const base = commit();
  const args = (head) => ({ cwd, event: "pull_request", base, head });
  const cli = (head, event = "pull_request") =>
    spawnSync(process.execPath, [script, event, base, head], {
      cwd,
      encoding: "utf8",
    });
  return { cwd, git, write, commit, base, args, cli };
}

test("checks actual changed Markdown on the exact commit, not the working copy", (t) => {
  const f = fixture(t);
  f.write(prose, "# Revised\n\nA short paragraph.\n");
  f.write(template, "# Revised template\n");
  const head = f.commit();
  f.write(prose, "#not formatted");
  const run = f.cli(head);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), {
    result: "markdown-passed",
    paths: [template, prose],
    badPaths: [],
  });
});

test("a bad changed Markdown file fails rather than being skipped", (t) => {
  const f = fixture(t);
  f.write(prose, "# Revised\n\n*   first\n");
  f.write(".gitignore", "docs/\n");
  const f2 = f.commit();
  f.write(prose, "# Still revised\n\n*   second\n");
  const head = f.commit();
  const run = spawnSync(process.execPath, [script, "pull_request", f2, head], {
    cwd: f.cwd,
    encoding: "utf8",
  });
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout).badPaths, [prose]);
});

const routes = [
  ["executable HTML", (f) => f.write(guide, "<!doctype html><script></script>\n")],
  ["README pinned by the CI contract", (f) => f.write("README.md", "# Changed\n")],
  ["unknown Markdown", (f) => f.write("docs/not-reviewed.md", "# Added\n")],
  [
    "mixed prose and code",
    (f) => {
      f.write(prose, "# Changed\n");
      f.write("src/app.js", "export {};\n");
    },
  ],
  ["file deletion", (f) => rmSync(join(f.cwd, prose))],
  ["file rename", (f) => renameSync(join(f.cwd, prose), join(f.cwd, "docs/moved.md"))],
  ["file made executable", (f) => chmodSync(join(f.cwd, prose), 0o755)],
  ["path with an embedded newline", (f) => f.write("docs/weird\nfile.md", "# Added\n")],
];
for (const [label, change] of routes) {
  test(`${label} requires full Quality`, (t) => {
    const f = fixture(t);
    change(f);
    const run = f.cli(f.commit());
    assert.equal(run.status, 2, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), {
      result: "full-quality-needed",
      paths: [],
    });
  });
}

test("pushes, missing commits, empty diffs and stale bases require full Quality", (t) => {
  const f = fixture(t);
  assert.deepEqual(classifyMarkdownOnly(f.args(f.base)), []);
  assert.deepEqual(classifyMarkdownOnly(f.args("0".repeat(40))), []);
  f.write(prose, "# On the proposal\n");
  const head = f.commit();
  assert.equal(f.cli(head, "push").status, 2);
  f.git("checkout", "--detach", f.base);
  f.write("README.md", "# On main\n");
  const advancedMain = f.commit();
  assert.deepEqual(classifyMarkdownOnly({ ...f.args(head), base: advancedMain }), []);
});

test("an incomplete or duplicate raw diff is not enough to skip full Quality", () => {
  const record = `:100644 100644 ${"a".repeat(40)} ${"b".repeat(40)} M\0${prose}\0`;
  assert.deepEqual(markdownPaths(record), [prose]);
  assert.deepEqual(markdownPaths(record.slice(0, -1)), []);
  assert.deepEqual(markdownPaths(record + record), []);
  assert.deepEqual(markdownPaths(record.repeat(251)), []);
});
