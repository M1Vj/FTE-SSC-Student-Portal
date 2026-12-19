import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { scheduleAdminLoginInitialFocus } from "../src/components/public/admin-login-initial-focus.ts";

before(() => {
  globalThis.requestAnimationFrame = () => {
    throw new Error("Unexpected animation frame");
  };
  globalThis.cancelAnimationFrame = () => {};
});

after(() => {
  delete globalThis.requestAnimationFrame;
  delete globalThis.cancelAnimationFrame;
});

function fixture(t) {
  const initial = {};
  const chosen = {};
  const actions = [];
  const document = { activeElement: initial };
  const dialog = Object.assign(new EventTarget(), {
    open: true,
    ownerDocument: document,
    querySelector(selector) {
      assert.equal(selector, 'input[name="username"]');
      return {
        focus(options) {
          assert.deepEqual(options, { preventScroll: true });
          actions.push("username");
        },
      };
    },
  });

  let frame;
  let cancelled = false;
  let current = true;
  t.mock.method(globalThis, "requestAnimationFrame", (callback) => {
    frame = callback;
    return 7;
  });
  t.mock.method(globalThis, "cancelAnimationFrame", (id) => {
    assert.equal(id, 7);
    cancelled = true;
  });

  const cancel = scheduleAdminLoginInitialFocus(dialog, () => current);
  return {
    actions,
    dialog,
    takeFocus(inDialog) {
      document.activeElement = chosen;
      if (inDialog) dialog.dispatchEvent(new Event("focusin"));
    },
    returnToInitial() {
      document.activeElement = initial;
    },
    supersede() {
      current = false;
    },
    cancel,
    wasCancelled: () => cancelled,
    runFrame: () => frame(0),
  };
}

test("the first frame focuses Username when nothing else takes focus", (t) => {
  const f = fixture(t);
  f.runFrame();
  assert.deepEqual(f.actions, ["username"]);
});

test("a new focus choice inside the dialog survives the scheduled frame", (t) => {
  const f = fixture(t);
  f.takeFocus(true);
  f.runFrame();
  assert.deepEqual(f.actions, []);
});

test("a real focus move still counts after the original control regains focus", (t) => {
  const f = fixture(t);
  f.takeFocus(true);
  f.returnToInitial();
  f.runFrame();
  assert.deepEqual(f.actions, []);
});

test("focus changing elsewhere is not overwritten", (t) => {
  const f = fixture(t);
  f.takeFocus(false);
  f.runFrame();
  assert.deepEqual(f.actions, []);
});

test("old requests do not focus a closing or superseded dialog", (t) => {
  const f = fixture(t);
  f.supersede();
  f.runFrame();
  assert.deepEqual(f.actions, []);
});

test("a closed native dialog does not receive queued focus", (t) => {
  const f = fixture(t);
  f.dialog.open = false;
  f.runFrame();
  assert.deepEqual(f.actions, []);
});

test("cleanup cancels the request and protects even an already captured callback", (t) => {
  const f = fixture(t);
  f.cancel();
  assert.equal(f.wasCancelled(), true);
  f.runFrame();
  assert.deepEqual(f.actions, []);
});
