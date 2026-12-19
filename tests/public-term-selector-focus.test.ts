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
