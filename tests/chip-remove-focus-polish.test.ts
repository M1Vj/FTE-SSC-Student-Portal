import { describe, expect, it, vi } from "vitest";

import { moveFocusAfterChipRemove, type ChipRemoveScope } from "@/lib/chip-remove-focus";

function focusable(focused: string[], name: string) {
  return { focus: vi.fn(() => void focused.push(name)) };
}

describe("chip remove focus polish", () => {
  it("skips disabled and aria-disabled controls, falling back to the heading", () => {
    const focused: string[] = [];
    // Browser `:not([disabled])` filtering, emulated by the fake query.
    const attach = {
      ...focusable(focused, "control-attach"),
      disabled: true,
      getAttribute: () => null,
    };
    // `aria-disabled="true"` passes selector-style filtering so the helper
    // itself must exclude it via its runtime check.
    const select = {
      ...focusable(focused, "control-document-select"),
      getAttribute: (name: string) => (name === "aria-disabled" ? "true" : null),
    };
    const heading = { tabIndex: 0, focus: vi.fn(() => void focused.push("heading")) };
    const scope: ChipRemoveScope = {
      querySelectorAll: (selector: string) =>
        selector.includes("Remove")
          ? []
          : [select, attach].filter((control) =>
              selector.includes(":not([disabled])")
                ? !("disabled" in control && control.disabled)
                : true,
            ),
      querySelector: () => heading,
    };

    const result = moveFocusAfterChipRemove(scope, 0, 0);

    expect(result.moved).toBe(true);
    expect(result.target).toEqual({ kind: "heading" });
    expect(heading.tabIndex).toBe(-1);
    expect(focused).toEqual(["heading"]);
  });

  it("linkedDocs remove clicks move focus to the neighbor, then the attach control", () => {
    const focused: string[] = [];
    const chips: string[] = ["doc-a", "doc-b"];
    const select = focusable(focused, "control-document-select");
    const attach = focusable(focused, "control-attach");
    const heading = { tabIndex: 0, focus: vi.fn(() => void focused.push("heading")) };
    const scope: ChipRemoveScope = {
      // Mirrors the admin-clients linkedDocs section: remove buttons per
      // linked doc (`Remove linked document <id>`), then the document
      // select + attach button add controls.
      querySelectorAll: (selector: string) =>
        selector.includes("Remove")
          ? chips.map((id) => focusable(focused, `remove-${id}`))
          : [select, attach],
      querySelector: () => heading,
    };
    // Mirrors the admin-clients remove handler: splice the removed doc,
    // then recover focus with the removed index and remaining count.
    const clickRemove = (id: string) => {
      const index = chips.indexOf(id);
      chips.splice(index, 1);
      return moveFocusAfterChipRemove(scope, index, chips.length);
    };

    const neighbor = clickRemove("doc-a");
    expect(neighbor.moved).toBe(true);
    expect(neighbor.target).toEqual({ kind: "chip", index: 0 });
    expect(focused).toEqual(["remove-doc-b"]);

    const addControl = clickRemove("doc-b");
    expect(addControl.moved).toBe(true);
    expect(addControl.target).toEqual({ kind: "add-control" });
    expect(focused).toEqual(["remove-doc-b", "control-attach"]);
  });
});
