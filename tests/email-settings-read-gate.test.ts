import { describe, expect, it } from "vitest";
import { createEmailSettingsReadGate } from "../src/components/admin/settings/email-settings-read-gate";

function deferredRead() {
  let reply!: (value: string) => void;
  let fail!: (reason: Error) => void;
  const result = new Promise<string>((resolve, reject) => {
    reply = resolve;
    fail = reject;
  });
  return { reply, fail, result };
}

function form() {
  const gate = createEmailSettingsReadGate();
  let draft = "";
  let phase = "new";
  function start(read: ReturnType<typeof deferredRead>) {
    const current = gate.begin();
    return read.result.then(
      (value) => {
        if (current.canReplaceDraft()) {
          draft = value;
          phase = "ready";
        }
      },
      () => {
        if (current.canReplaceDraft()) phase = "error";
      },
    );
  }
  return {
    start,
    unmount: gate.invalidate,
    type(value: string) {
      gate.draftChanged();
      draft = value;
    },
    snapshot: () => ({ draft, phase }),
  };
}

describe("Email settings read ownership", () => {
  it.each(["success", "error"] as const)(
    "does not let an older %s replace the newer read",
    async (outcome) => {
      const editor = form();
      const older = deferredRead();
      const newer = deferredRead();
      const oldDone = editor.start(older);
      const newDone = editor.start(newer);
      newer.reply("newer.invalid");
      await newDone;
      if (outcome === "success") older.reply("older.invalid");
      else older.fail(new Error("fictional error"));
      await oldDone;
      expect(editor.snapshot()).toEqual({ draft: "newer.invalid", phase: "ready" });
    },
  );

  it("keeps a draft edited during even the newest read", async () => {
    const editor = form();
    const initial = deferredRead();
    const initialDone = editor.start(initial);
    initial.reply("stored.invalid");
    await initialDone;

    const refreshing = deferredRead();
    const done = editor.start(refreshing);
    editor.type("edited.invalid");
    refreshing.reply("refreshed.invalid");
    await done;
    expect(editor.snapshot()).toEqual({ draft: "edited.invalid", phase: "ready" });
  });

  it("accepts a clean Retry after the current read fails", async () => {
    const editor = form();
    const broken = deferredRead();
    const first = editor.start(broken);
    broken.fail(new Error("fictional error"));
    await first;
    expect(editor.snapshot()).toEqual({ draft: "", phase: "error" });
    const retry = deferredRead();
    const done = editor.start(retry);
    retry.reply("recovered.invalid");
    await done;
    expect(editor.snapshot()).toEqual({ draft: "recovered.invalid", phase: "ready" });
  });

  it("ignores a response from an unmounted form", async () => {
    const editor = form();
    const pending = deferredRead();
    const done = editor.start(pending);
    editor.unmount();
    pending.reply("discarded.invalid");
    await done;
    expect(editor.snapshot()).toEqual({ draft: "", phase: "new" });
  });
});
