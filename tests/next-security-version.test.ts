import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);

it("keeps the runtime and tooling past GHSA-p3m5-59mp-jv5r (#95)", () => {
  // https://github.com/vercel/next.js/security/advisories/GHSA-p3m5-59mp-jv5r
  // The first patched 16.x release is 16.4.1. The r11 candidate selects 16.4.6.
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const runtime = require("next/package.json").version;
  const tooling = JSON.parse(
    readFileSync(
      new URL("../node_modules/eslint-config-next/package.json", import.meta.url),
      "utf8",
    ),
  ).version;
  expect(manifest.dependencies.next).toBe("16.4.6");
  expect(runtime).toBe(manifest.dependencies.next);
  expect(tooling).toBe(runtime);
  expect(manifest.devDependencies["eslint-config-next"]).toBe(runtime);
  const lock = readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  const versions = [...lock.matchAll(/^\s+(?:next|['"]?@next\/[^@'"\s]+)@(\d+\.\d+\.\d+)/gm)];
  expect(versions.length).toBeGreaterThan(0);
  expect(new Set(versions.map((match) => match[1]))).toEqual(new Set([runtime]));
});
