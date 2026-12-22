import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createFeedbackSubmissionState } from "../src/components/public/feedback-submission";

const dialog = readFileSync("src/components/public/feedback-dialog.tsx", "utf8");
const form = readFileSync("src/components/public/feedback-form.tsx", "utf8");

describe("feedback request and draft lifecycle", () => {
  it("keeps a pending request guarded across close and reopen", () => {
    const state = createFeedbackSubmissionState();
    state.viewChanged();
    const request = state.begin()!;
    state.viewChanged();
    state.viewChanged();
    expect(state.begin()).toBeNull();
    expect(state.settle(request, true)).toEqual({ resetDraft: true, closeDialog: false });
    expect(state.begin()).not.toBeNull();
  });
  it("preserves a newer draft when an earlier request succeeds", () => {
    const state = createFeedbackSubmissionState();
    const request = state.begin()!;
    state.draftChanged();
    expect(state.settle(request, true)).toEqual({ resetDraft: false, closeDialog: false });
  });
  it("clears and closes only the unchanged submitted view", () => {
    const state = createFeedbackSubmissionState();
    const request = state.begin()!;
    expect(state.settle(request, true)).toEqual({ resetDraft: true, closeDialog: true });
  });
  it("preserves the draft on failure and permits an explicit retry", () => {
    const state = createFeedbackSubmissionState();
    const request = state.begin()!;
    expect(state.settle(request, false)).toEqual({ resetDraft: false, closeDialog: false });
    expect(state.begin()).not.toBeNull();
  });
  it("does not let a stale completion settle the next request", () => {
    const state = createFeedbackSubmissionState();
    const first = state.begin()!;
    state.settle(first, true);
    const second = state.begin()!;
    expect(state.settle(first, true)).toBeNull();
    expect(state.begin()).toBeNull();
    expect(state.settle(second, true)).not.toBeNull();
  });
  it("wires real submission, draft edits and honest confirmation without deferred close listeners", () => {
    expect(form).toContain('fetch("/api/feedback"');
    expect(form).toContain("submission.current.begin()");
    expect(form).toContain("submission.current.draftChanged()");
    expect(form).toContain("Your feedback was sent to the council.");
    expect(dialog).toContain("useFeedbackDraft(");
    expect(dialog).toContain("Your feedback was sent to the council.");
    for (const source of [dialog, form]) {
      expect(source).not.toContain("captured in this prototype");
      expect(source).not.toContain('addEventListener("close", finishSubmit');
    }
    expect(dialog).toContain("disabled={draft.isSubmitting || isClosing}");
  });
});
