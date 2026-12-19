import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// E-dialog-trap-esc contract: the feedback dialog traps Tab focus while open,
// closes on Escape, and restores focus to the trigger. Asserts the shipped
// handler code carries each behavior so regressions fail fast without a
// browser. The REAL headless browser proof lives in
// tests/e2e/feedback-dialog-trap.spec.ts (open dialog headless, 30x Tab
// contained, Esc closes, focus restored).
const dialog = readFileSync("src/components/public/feedback-dialog.tsx", "utf8");

describe("feedback dialog trap contract", () => {
  it("opens as a modal dialog with labelled heading", () => {
    expect(dialog).toContain("showModal()");
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain('aria-labelledby="feedbackTitle"');
    expect(dialog).toContain('id="feedbackTitle"');
  });

  it("moves focus into the dialog on open", () => {
    expect(dialog).toContain("offsetParent");
    expect(dialog).toContain("select.focus");
    expect(dialog).toContain("querySelector");
  });

  it("contains Tab and Shift+Tab cycling", () => {
    expect(dialog).toContain('"Tab"');
    expect(dialog).toContain("first.focus");
    expect(dialog).toContain("last.focus");
    expect(dialog).toContain("e.shiftKey");
  });

  it("closes on Escape and restores focus to the trigger", () => {
    expect(dialog).toContain('e.key === "Escape"');
    expect(dialog).toContain("closeFeedback()");
    expect(dialog).toContain("triggerRef.current.focus");
  });

  it("closes on backdrop click without losing the trap", () => {
    expect(dialog).toContain("e.target === dialogRef.current");
  });
});
