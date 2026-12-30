import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TermSelector } from "@/components/public/term-selector";
import type { AcademicTerm } from "@/domain/public-board";
// Layout and animations are covered separately in the isolated browser check.
vi.mock("@/components/public/morph-dialog", () => ({ usePublicPopoverMotion: vi.fn() }));

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const term = {
  id: "fixture-term",
  slug: "fixture-term",
  name: "First Semester",
  academicYear: "2026-2027",
  startsOn: "2026-08-01",
  publicationStatus: "published",
  isCurrent: true,
} as AcademicTerm;

describe.skipIf(!jsdomModule)("semester selector keyboard focus", () => {
  let dom: { window: Window & typeof globalThis };
  let createRoot: typeof import("react-dom/client").createRoot;
  let root: Root;
  let container: HTMLDivElement;
  let outside: HTMLButtonElement;
  let frames: FrameRequestCallback[];

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
    for (const key of ["window", "document", "navigator", "Node", "HTMLElement"] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    dom.window.matchMedia = () => ({ matches: true }) as MediaQueryList;
    dom.window.requestAnimationFrame = (callback) => frames.push(callback);
    ({ createRoot } = await import("react-dom/client"));
  });

  beforeEach(() => {
    frames = [];
    container = document.createElement("div");
    outside = document.createElement("button");
    outside.textContent = "Next section";
    document.body.append(container, outside);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    outside.remove();
  });

  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  function key(target: Element, value: string) {
    act(() => {
      target.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: value, bubbles: true }));
    });
  }

  function paint() {
    act(() => {
      for (const frame of frames.splice(0)) frame(0);
    });
  }

  function accessibleText(node: globalThis.Node): string {
    if (node.nodeType === 1 && (node as Element).getAttribute("aria-hidden") === "true") {
      return "";
    }
    if (node.nodeType === 3) return node.nodeValue ?? "";
    return Array.from(node.childNodes, accessibleText).join("");
  }

  it("hides the decorative term separator from the trigger accessible name", () => {
    const onChange = vi.fn();
    act(() =>
      root.render(createElement(TermSelector, { terms: [term], value: term.slug, onChange })),
    );

    const separator = container.querySelector<HTMLElement>(".term-selector-inline-separator");
    expect(separator?.getAttribute("aria-hidden")).toBe("true");

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')!;
    const labelledBy = trigger.getAttribute("aria-labelledby")!.split(/\s+/u);
    const accessibleName = labelledBy
      .map((id) => accessibleText(document.getElementById(id)!))
      .join(" ")
      .replace(/\s+/gu, " ")
      .trim();

    expect(accessibleName).toContain("Semester");
    expect(accessibleName).toContain("First Semester");
    expect(accessibleName).toContain("AY 2026–27");
    expect(accessibleName).not.toContain("·");
  });

  it.each([false, true])(
    "waits for the replacement header and respects focus moving elsewhere (%s)",
    (moveFocus) => {
      const past = {
        ...term,
        slug: "past",
        id: "past",
        isCurrent: false,
        academicYear: "2025-2026",
      };
      const onChange = vi.fn();
      function render(value: string, ready: boolean) {
        act(() =>
          root.render(
            createElement(TermSelector, {
              key: value,
              terms: [term, past],
              value,
              ready,
              onChange,
            }),
          ),
        );
      }
      render(term.slug, true);
      const trigger = container.querySelector<HTMLButtonElement>(
        'button[aria-haspopup="listbox"]',
      )!;
      act(() => trigger.focus());
      key(trigger, "ArrowDown");
      paint();
      const listbox = container.querySelector('[role="listbox"]')!;
      key(listbox, "End");
      key(listbox, "Enter");
      expect(onChange).toHaveBeenCalledWith(past.slug);
      expect(document.activeElement).toBe(trigger);

      render(past.slug, false);
      expect(document.activeElement).toBe(document.body);
      if (moveFocus) outside.focus();
      render(past.slug, true);
      expect(document.activeElement).toBe(
        moveFocus ? outside : container.querySelector('button[aria-haspopup="listbox"]'),
      );
    },
  );

  it.each(["Escape", "Enter"])("restores the trigger on %s unless focus moves on", (closeKey) => {
    const onChange = vi.fn();
    act(() =>
      root.render(createElement(TermSelector, { terms: [term], value: term.slug, onChange })),
    );
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')!;

    function closeByKeyboard() {
      act(() => trigger.focus());
      key(trigger, "ArrowDown");
      paint();
      const listbox = container.querySelector('[role="listbox"]')!;
      expect(document.activeElement).toBe(listbox);
      key(listbox, closeKey);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
    }

    closeByKeyboard();
    paint();
    expect(document.activeElement).toBe(trigger);

    closeByKeyboard();
    act(() => outside.focus());
    paint();
    expect(document.activeElement).toBe(outside);
    expect(onChange.mock.calls).toEqual(closeKey === "Enter" ? [[term.slug], [term.slug]] : []);
  });
});
