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

describe("resolveChipRemoveFocusTarget", () => {
  it("targets the next chip sliding into the removed slot", () => {
    expect(resolveChipRemoveFocusTarget(1, 3)).toEqual({ kind: "chip", index: 1 });
  });

  it("targets the previous chip when the last chip is removed", () => {
    expect(resolveChipRemoveFocusTarget(2, 2)).toEqual({ kind: "chip", index: 1 });
  });

  it("falls back to the add control when no chips remain", () => {
    expect(resolveChipRemoveFocusTarget(0, 0)).toEqual({ kind: "add-control" });
  });

  it("clamps out-of-range indices into the remaining chips", () => {
    expect(resolveChipRemoveFocusTarget(9, 2)).toEqual({ kind: "chip", index: 1 });
    expect(resolveChipRemoveFocusTarget(-3, 2)).toEqual({ kind: "chip", index: 0 });
  });
});

describe("moveFocusAfterChipRemove", () => {
  it("focuses the next chip remove button after a middle chip remove", () => {
    const { scope, focused } = fakeScope({ chips: 2, interactives: 1, heading: true });
    const result = moveFocusAfterChipRemove(scope, 1, 2);
    expect(result.moved).toBe(true);
    expect(result.target).toEqual({ kind: "chip", index: 1 });
    expect(focused).toEqual(["chip-1"]);
  });

  it("focuses the add control when the last chip is removed", () => {
    const { scope, focused } = fakeScope({ chips: 0, interactives: 2, heading: true });
    const result = moveFocusAfterChipRemove(scope, 0, 0);
    expect(result.moved).toBe(true);
    expect(result.target).toEqual({ kind: "add-control" });
    expect(focused).toEqual(["interactive-1"]);
  });

  it("focuses the section heading with tabindex=-1 when nothing else is focusable", () => {
    const { scope, focused, heading } = fakeScope({ chips: 0, interactives: 0, heading: true });
    const result = moveFocusAfterChipRemove(scope, 0, 0);
    expect(result.moved).toBe(true);
    expect(result.target).toEqual({ kind: "heading" });
    expect(heading.tabIndex).toBe(-1);
    expect(focused).toEqual(["heading"]);
  });

  it("always lands focus on a focusable element whenever one exists", () => {
    for (const chips of [3, 1, 0]) {
      const { scope, focused } = fakeScope({ chips, interactives: 1, heading: true });
      const result = moveFocusAfterChipRemove(scope, 0, chips);
      expect(result.moved).toBe(true);
      expect(focused).toHaveLength(1);
    }
  });
});
