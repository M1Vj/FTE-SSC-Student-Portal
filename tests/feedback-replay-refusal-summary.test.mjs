import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeReplayRefusals } from "./e2e/feedback-retry/refusal-summary.mjs";

test("reports known refusal categories and counts from a failed replay", () => {
  const stdout = JSON.stringify({
    passed: false,
    refused: [
      "framework",
      "framework",
      "other",
      { attachment: true, status: 200 },
      { status: 502 },
    ],
    localBackgroundRefusals: 0,
    refusedOuterSockets: 1,
  });
  assert.equal(
    summarizeReplayRefusals(stdout),
    "refused reads: attachment response: 1, framework: 2, other: 1, unexpected response: 1; background refusals: 0; outside socket refusals: 1",
  );
});

test("does not expose arbitrary child output or request fields", () => {
  const marker = "https://example.invalid/private?token=test";
  const stdout = `${marker}\n${JSON.stringify({
    passed: false,
    refused: [marker, { type: marker, url: marker, status: 403 }],
    localBackgroundRefusals: marker,
    refusedOuterSockets: -1,
  })}`;
  assert.equal(
    summarizeReplayRefusals(stdout),
    "refused reads: unclassified: 1, unexpected response: 1; background refusals: unknown; outside socket refusals: unknown",
  );
  assert.equal(summarizeReplayRefusals(stdout).includes(marker), false);
});

test("does not invent a diagnosis for missing, malformed or successful output", () => {
  for (const value of [
    undefined,
    "unparseable",
    '{"passed":true,"refused":[]}',
    '{"passed":false}',
  ]) {
    assert.equal(summarizeReplayRefusals(value), "no safe refusal report available");
  }
});
