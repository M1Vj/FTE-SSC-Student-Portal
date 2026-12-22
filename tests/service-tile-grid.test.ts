import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceTileGrid, shouldParkFeedbackButton } from "@/components/public/service-tile-grid";

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

afterEach(() => vi.unstubAllGlobals());

describe("floating feedback button beside the service tiles", () => {
  it("parks on a phone while any part of the tiles is on screen", () => {
    const button = box(322, 776, 52, 52);
    expect(shouldParkFeedbackButton(box(20, 551, 351, 287), button, 844)).toBe(true);
    expect(shouldParkFeedbackButton(box(20, -286, 351, 287), button, 844)).toBe(true);
    expect(shouldParkFeedbackButton(box(20, 843, 351, 287), button, 844)).toBe(true);
  });

  it("comes back once the tiles have scrolled past, or before they arrive", () => {
    const button = box(322, 776, 52, 52);
    expect(shouldParkFeedbackButton(box(20, -287, 351, 287), button, 844)).toBe(false);
    expect(shouldParkFeedbackButton(box(20, 844, 351, 287), button, 844)).toBe(false);
  });

  it("stays on a desktop, where it sits in the margin beside the tiles", () => {
    const tiles = box(140, 630, 1160, 202);
    expect(shouldParkFeedbackButton(tiles, box(1374, 830, 44, 44), 900)).toBe(false);
    // The wide pill would reach over the last tile.
    expect(shouldParkFeedbackButton(tiles, box(1234, 830, 184, 44), 900)).toBe(true);
  });

  it("hides the button from sight, pointer and keyboard, also before the flag is set", () => {
    const css = readFileSync("styles/public-home.css", "utf8");
    const rules = [...css.matchAll(/([^{}]*\.feedback-fab)\s*\{([^}]*)\}/g)].filter(
      ([, selector]) => selector!.includes("data-service-tiles-in-view"),
    );
    expect(rules).toHaveLength(2);
    for (const [, , body] of rules) {
      expect(body).toContain("visibility: hidden;");
      expect(body).toContain("pointer-events: none;");
      expect(body).not.toContain("display: none");
    }
    expect(rules[1]![1]).toContain("body:not([data-service-tiles-in-view])");
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;

describe.skipIf(!jsdomModule)("mounted service tiles", () => {
  it("flags the body as the tiles enter and leave, and cleans up on another page", async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM('<div id="root"></div><button id="feedback"></button>');
    const win = dom.window as Window & typeof globalThis;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    let notify = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    vi.stubGlobal("ResizeObserver", undefined);
    win.innerHeight = 844;
    let tiles = box(20, 551, 351, 287);
    win.Element.prototype.getBoundingClientRect = function (this: Element) {
      return (this.id === "feedback" ? box(322, 776, 52, 52) : tiles) as DOMRect;
    };
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(win.document.getElementById("root")!);
    const flag = () => win.document.body.dataset.serviceTilesInView;

    await act(async () => root.render(createElement(ServiceTileGrid, { count: 4 }, "tiles")));
    expect(flag()).toBe("true");
    expect(win.document.getElementById("feedback")).not.toBeNull();

    tiles = box(20, -400, 351, 287);
    notify();
    expect(flag()).toBe("false");

    await act(async () => root.unmount());
    expect(flag()).toBeUndefined();
    expect(disconnect).toHaveBeenCalledOnce();
    win.close();
  });
});
