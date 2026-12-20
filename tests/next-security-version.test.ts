import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);

it("keeps the runtime and tooling past GHSA-p3m5-59mp-jv5r (#95) and GHSA-4f2j-f7g9-g3gf (#468)", () => {
  // https://github.com/vercel/next.js/security/advisories/GHSA-p3m5-59mp-jv5r
  // https://github.com/vercel/next.js/security/advisories/GHSA-4f2j-f7g9-g3gf
  // The first patched 16.x release for GHSA-4f2j-f7g9-g3gf is 16.5.2. This release pins 16.5.3.
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const nextPkg = require("next/package.json");
  const runtime = nextPkg.version;
  const safeImageOptimization = nextPkg.dependencies["@next/safe-image-optimization"];
  const tooling = JSON.parse(
    readFileSync(
      new URL("../node_modules/eslint-config-next/package.json", import.meta.url),
      "utf8",
    ),
  ).version;
  expect(manifest.dependencies.next).toBe("16.5.3");
  expect(runtime).toBe(manifest.dependencies.next);
  expect(tooling).toBe(runtime);
  expect(manifest.devDependencies["eslint-config-next"]).toBe(runtime);
  expect(safeImageOptimization).toMatch(/^\d+\.\d+\.\d+$/);
  const lock = readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  const entries = [...lock.matchAll(/^\s+['"]?(next|@next\/[^@'"\s]+)@(\d+\.\d+\.\d+)/gm)];
  expect(entries.length).toBeGreaterThan(0);
  const lockstepVersions = entries
    .filter(([, name]) => !name.startsWith("@next/safe-image-optimization"))
    .map(([, , version]) => version);
  const safeImageVersions = entries
    .filter(([, name]) => name.startsWith("@next/safe-image-optimization"))
    .map(([, , version]) => version);
  expect(lockstepVersions.length).toBeGreaterThan(0);
  expect(new Set(lockstepVersions)).toEqual(new Set([runtime]));
  expect(safeImageVersions.length).toBeGreaterThan(0);
  expect(new Set(safeImageVersions)).toEqual(new Set([safeImageOptimization]));
});
