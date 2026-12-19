import { describe, expect, it, vi } from "vitest";

import {
  moveFocusAfterChipRemove,
  resolveChipRemoveFocusTarget,
  type ChipRemoveScope,
} from "@/lib/chip-remove-focus";

function fakeScope(names: { chips: number; interactives: number; heading: boolean }) {
  const focused: string[] = [];
  const chip = (i: number) => ({ focus: vi.fn(() => void focused.push(`chip-${i}`)) });
  const interactive = (i: number) => ({
    focus: vi.fn(() => void focused.push(`interactive-${i}`)),
  });
  const heading = { tabIndex: 0, focus: vi.fn(() => void focused.push("heading")) };
  const chips = Array.from({ length: names.chips }, (_, i) => chip(i));
  const interactives = Array.from({ length: names.interactives }, (_, i) => interactive(i));
  const scope: ChipRemoveScope = {
    querySelectorAll: (selector: string) => {
      if (selector.includes("Remove")) return chips;
      return interactives;
    },
    querySelector: () => (names.heading ? heading : null),
  };
  return { scope, focused, heading };
}

describe("linked docs remove focus", () => {
  it("targets the next linked-doc action sliding into the removed slot", () => {
    expect(resolveChipRemoveFocusTarget(0, 1)).toEqual({ kind: "chip", index: 0 });
  });

  it("targets the previous linked-doc action when the last link is removed", () => {
    expect(resolveChipRemoveFocusTarget(2, 2)).toEqual({ kind: "chip", index: 1 });
  });

  it("falls back to the add control when the linked-doc list empties", () => {
    expect(resolveChipRemoveFocusTarget(0, 0)).toEqual({ kind: "add-control" });
  });
});

describe("moveFocusAfterChipRemove for linked docs", () => {
  it("focuses the next linked-doc remove button after a middle link remove", () => {
    const { scope, focused } = fakeScope({ chips: 2, interactives: 1, heading: true });
    const result = moveFocusAfterChipRemove(scope, 0, 1);
    expect(result.moved).toBe(true);
    expect(result.target).toEqual({ kind: "chip", index: 0 });
    expect(focused).toEqual(["chip-0"]);
  });

  it("prefers the attach control when the linked-doc list empties but it remains", () => {
    const { scope, focused } = fakeScope({ chips: 0, interactives: 2, heading: true });
    const result = moveFocusAfterChipRemove(scope, 0, 0);
    expect(result.moved).toBe(true);
    expect(result.target).toEqual({ kind: "add-control" });
    expect(focused).toEqual(["interactive-1"]);
  });

  it("moves focus to the section heading when the linked-doc list empties with nothing else focusable", () => {
    const { scope, focused, heading } = fakeScope({ chips: 0, interactives: 0, heading: true });
    const result = moveFocusAfterChipRemove(scope, 0, 0);
    expect(result.moved).toBe(true);
    expect(result.target).toEqual({ kind: "heading" });
    expect(heading.tabIndex).toBe(-1);
    expect(focused).toEqual(["heading"]);
  });
});
