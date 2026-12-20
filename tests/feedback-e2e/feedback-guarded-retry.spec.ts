import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "@playwright/test";
import { summarizeReplayRefusals } from "../e2e/feedback-retry/refusal-summary.mjs";

// A refused request must stop this replay, not trigger an automatic retry.
test.describe.configure({ retries: 0 });

const run = promisify(execFile);

test("archived Feedback keeps the draft until a manual retry and preserves Back navigation", async () => {
  test.setTimeout(180_000);
  // The replay verifies the fictional webServer and intercepts every form POST.
  try {
    await run(process.execPath, ["tests/e2e/feedback-retry/replay.mjs", "393", "archived"], {
      timeout: 160_000,
      maxBuffer: 128 * 1024,
    });
  } catch (error) {
    const stdout =
      error && typeof error === "object" && "stdout" in error ? error.stdout : undefined;
    throw new Error(`Guarded Feedback replay failed: ${summarizeReplayRefusals(stdout)}`);
  }
});
