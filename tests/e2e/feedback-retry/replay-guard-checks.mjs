import assert from "node:assert/strict";

export function responseRefusalCategory(disposition) {
  return /^attachment(?:;|$)/i.test(disposition ?? "")
    ? "attachment response"
    : "unexpected response";
}

export function recordInnerSocketRefusal(refused, fake) {
  refused.push("inner socket");
  fake.freeze();
}

export function makeOuterSocketRefusals(fake) {
  let count = 0;
  const deny = (socket) => {
    count++;
    fake.freeze();
    socket.destroy();
  };
  return {
    get count() {
      return count;
    },
    deny,
    onUpgrade(_request, socket) {
      deny(socket);
    },
  };
}

export function assertFinishedFakeSends(fake) {
  assert.deepEqual([fake.attempts, fake.count, fake.rejected], [2, 2, 0]);
}

// A successful journey is not finished until shutdown has drained its requests.
export async function finishAfterShutdown(run, close) {
  try {
    return await run();
  } finally {
    await close();
  }
}
