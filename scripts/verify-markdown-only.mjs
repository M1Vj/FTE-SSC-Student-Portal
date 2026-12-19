// A standalone preflight. It does not run or replace Quality.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const commitId = /^[0-9a-f]{40}$/;
const regularEdit = /^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M$/;
const prosePaths = new Set([
  ".github/pull_request_template.md",
  "docs/local-browser-release.md",
  "docs/stakeholder-handoff.md",
]);
const maxPaths = 250;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function git(cwd, ...args) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    cwd,
    maxBuffer: 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function markdownPaths(rawDiff) {
  if (!rawDiff.endsWith("\0")) return [];
  const fields = rawDiff.slice(0, -1).split("\0");
  if (fields.length % 2 || fields.length > maxPaths * 2) return [];
  const paths = new Set();
  for (let i = 0; i < fields.length; i += 2) {
    const [header, path] = [fields[i], fields[i + 1]];
    if (!regularEdit.test(header) || !prosePaths.has(path) || paths.has(path))
      return [];
    paths.add(path);
  }
  return [...paths];
}

export function classifyMarkdownOnly({ cwd, event, base, head }) {
  if (
    event !== "pull_request" ||
    !commitId.test(base ?? "") ||
    !commitId.test(head ?? "")
  ) {
    return [];
  }
  try {
    const ancestors = utf8
      .decode(git(cwd, "merge-base", "--all", base, head))
      .trim()
      .split("\n");
    // A stale branch can have a different formatter or docs layout.
    if (ancestors.length !== 1 || ancestors[0] !== base) return [];
    const raw = git(
      cwd,
      "diff",
      "--raw",
      "-z",
      "--no-abbrev",
      "--no-renames",
      "--no-ext-diff",
      "--no-relative",
      "--ignore-submodules=none",
      "--no-textconv",
      ancestors[0],
      head,
      "--",
    );
    return markdownPaths(utf8.decode(raw));
  } catch {
    return [];
  }
}

export async function verifyMarkdownOnly({ cwd, event, base, head }) {
  const paths = classifyMarkdownOnly({ cwd, event, base, head });
  if (paths.length === 0) return { result: "full-quality-needed", paths };
  // Read the exact head, not working-copy files. Do not let ignore rules skip
  // a selected file or resolve formatter plugins from a changed checkout.
  const { check } = await import("prettier");
  const config = JSON.parse(
    utf8.decode(git(cwd, "show", `${head}:.prettierrc.json`)),
  );
  if (
    Object.keys(config).sort().join(",") !==
    "printWidth,semi,singleQuote,trailingComma"
  ) {
    throw new Error(
      "Formatter settings changed; use full Quality until the preflight is updated.",
    );
  }
  const { semi, singleQuote, trailingComma, printWidth } = config;
  const badPaths = [];
  for (const path of paths) {
    const source = utf8.decode(git(cwd, "show", `${head}:${path}`));
    if (
      source.includes("\0") ||
      !(await check(source, {
        parser: "markdown",
        semi,
        singleQuote,
        trailingComma,
        printWidth,
      }))
    ) {
      badPaths.push(path);
    }
  }
  return {
    result: badPaths.length ? "markdown-failed" : "markdown-passed",
    paths,
    badPaths,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [event, base, head, ...extra] = process.argv.slice(2);
  if (extra.length || !event || !base || !head) {
    console.error(
      "Usage: node scripts/verify-markdown-only.mjs EVENT BASE_SHA HEAD_SHA",
    );
    process.exitCode = 1;
  } else {
    try {
      const verdict = await verifyMarkdownOnly({
        cwd: process.cwd(),
        event,
        base,
        head,
      });
      console.log(JSON.stringify(verdict));
      // 2 is a routing decision, never a report that Quality passed.
      process.exitCode =
        verdict.result === "markdown-passed"
          ? 0
          : verdict.result === "markdown-failed"
            ? 1
            : 2;
    } catch (error) {
      console.error("Markdown verification could not finish:", error.message);
      process.exitCode = 1;
    }
  }
}
