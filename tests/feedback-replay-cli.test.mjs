import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const replayDirectory = new URL("./e2e/feedback-retry/", import.meta.url);
const privateMarker = "fictional-private-test-marker";

function runOffline(stubJourney) {
  const dir = mkdtempSync(join(tmpdir(), "feedback-replay-cli-"));
  try {
    // Keep the real CLI and shutdown helper. Only the browser journey is fake.
    for (const file of ["replay.mjs", "replay-guard-checks.mjs"]) {
      copyFileSync(new URL(file, replayDirectory), join(dir, file));
    }
    writeFileSync(join(dir, "replay-journey.mjs"), stubJourney);
    const result = spawnSync(process.execPath, ["replay.mjs", "393", "archived"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 10_000,
      env: {},
    });
    assert.ifError(result.error);
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function assertFixedFailure(result) {
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr.trim(), "Guarded Feedback replay failed.");
}

test("the standalone command hides raw startup errors", () => {
  assertFixedFailure(runOffline(`throw new Error("${privateMarker}")`));
});

test("failed shutdown cannot print a pass or expose an error", () => {
  assertFixedFailure(
    runOffline(`
      import { finishAfterShutdown } from "./replay-guard-checks.mjs";
      await finishAfterShutdown(
        async () => true,
        async () => { throw new Error("${privateMarker}"); },
      );
      console.log("unexpected pass");
    `),
  );
});

test("the final count includes a fake attempt that arrives during shutdown", () => {
  const result = runOffline(`
    import { assertFinishedFakeSends, finishAfterShutdown } from "./replay-guard-checks.mjs";
    const fake = { attempts: 2, count: 2, rejected: 0 };
    await finishAfterShutdown(async () => {}, async () => {
      await Promise.resolve();
      fake.attempts++;
      fake.rejected++;
    });
    assertFinishedFakeSends(fake);
    console.log("unexpected pass");
  `);
  assertFixedFailure(result);
});

test("successful shutdown still allows a pass", () => {
  const result = runOffline(`
    import { finishAfterShutdown } from "./replay-guard-checks.mjs";
    const events = [];
    await finishAfterShutdown(
      async () => events.push("journey"),
      async () => events.push("closed"),
    );
    console.log([...events, "checked"].join(" "));
  `);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.trim(), "journey closed checked");
});
