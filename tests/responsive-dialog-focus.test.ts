import { describe, expect, it } from "vitest";
import { dialogFocusWrapTarget } from "@/components/ui/responsive-dialog";

const control = (tagName: string) => ({ tagName }) as HTMLElement;

describe("PDF dialog application focus wrap", () => {
  const close = control("BUTTON");
  const original = control("A");
  const download = control("A");
  const iframe = control("IFRAME");
  const controls = [close, original, download, iframe];

  it("reverse wrap stays on the last application control, including with a tabbable iframe", () => {
    expect(dialogFocusWrapTarget(controls, close, true)).toBe(download);
  });

  it("forward wrap returns from the last application control to Close", () => {
    expect(dialogFocusWrapTarget(controls, download, false)).toBe(close);
  });

  it("preserves normal forward traversal before an iframe inside the control order", () => {
    expect(dialogFocusWrapTarget([close, iframe, original, download], close, false)).toBeNull();
    expect(dialogFocusWrapTarget(controls, original, false)).toBeNull();
  });
});
