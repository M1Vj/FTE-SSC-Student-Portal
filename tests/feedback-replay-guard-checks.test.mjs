import assert from "node:assert/strict";
import { test } from "node:test";
import { Readable } from "node:stream";
import {
  assertFinishedFakeSends,
  makeOuterSocketRefusals,
  recordInnerSocketRefusal,
  responseRefusalCategory,
} from "./e2e/feedback-retry/replay-guard-checks.mjs";
import {
  makeFakeFeedbackRetry,
  fixtureMessage,
} from "./e2e/feedback-retry/feedback-fake-retry-counted.mjs";
import { summarizeReplayRefusals } from "./e2e/feedback-retry/refusal-summary.mjs";

const origin = "http://localhost:3002";
const body = JSON.stringify({
  name: "",
  email: "",
  topic: "Suggestion",
  message: fixtureMessage,
  website: "",
});

async function sendToFake(fake) {
  const request = Object.assign(Readable.from([Buffer.from(body)]), {
    method: "POST",
    url: origin + "/api/feedback",
    headers: {
      origin,
      host: "localhost:3002",
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(body)),
    },
  });
  let status;
  const handled = await fake.handle(request, {
    writeHead(n) {
      status = n;
    },
    end() {},
  });
  assert.equal(handled, true);
  return status;
}

test("an extra attempted send after freeze fails the final check", async () => {
  const fake = makeFakeFeedbackRetry(origin);
  assert.equal(await sendToFake(fake), 429);
  assert.equal(await sendToFake(fake), 200);
  fake.freeze();
  assertFinishedFakeSends(fake);
  assert.equal(await sendToFake(fake), 403);
  assert.throws(() => assertFinishedFakeSends(fake), assert.AssertionError);
});

test("a refused inner socket freezes fake submissions and appears only as a fixed category", async () => {
  const fake = makeFakeFeedbackRetry(origin);
  const refused = [];
  recordInnerSocketRefusal(refused, fake);
  assert.equal(await sendToFake(fake), 403);
  assert.deepEqual([fake.count, fake.rejected], [0, 1]);
  assert.equal(
    summarizeReplayRefusals(
      JSON.stringify({
        passed: false,
        refused,
        localBackgroundRefusals: 0,
        refusedOuterSockets: 0,
      }),
    ),
    "refused reads: inner socket: 1; background refusals: 0; outside socket refusals: 0",
  );
});

test("refused outer socket events freeze fake submissions before closing", async () => {
  const fake = makeFakeFeedbackRetry(origin);
  let freezes = 0;
  const outer = makeOuterSocketRefusals({
    freeze() {
      fake.freeze();
      freezes++;
    },
  });
  let closed = 0;
  let attemptAtClose;
  const socket = {
    destroy() {
      closed++;
      assert.equal(outer.count, closed);
      assert.equal(freezes, closed);
      attemptAtClose = sendToFake(fake);
    },
  };

  outer.onUpgrade(undefined, socket);
  assert.equal(await attemptAtClose, 403);
  outer.deny(socket);
  assert.equal(await attemptAtClose, 403);
  assert.deepEqual([outer.count, closed, fake.count, fake.rejected], [2, 2, 0, 2]);
  assert.equal(
    summarizeReplayRefusals(
      JSON.stringify({
        passed: false,
        refused: [],
        localBackgroundRefusals: 0,
        refusedOuterSockets: outer.count,
      }),
    ),
    "refused reads: 0; background refusals: 0; outside socket refusals: 2",
  );
});

test("response labels do not preserve untrusted attachment names or values", () => {
  assert.equal(
    responseRefusalCategory('attachment; filename="private-marker"'),
    "attachment response",
  );
  assert.equal(responseRefusalCategory("private-marker"), "unexpected response");
});
