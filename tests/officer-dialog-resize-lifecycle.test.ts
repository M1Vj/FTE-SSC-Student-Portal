import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OfficerDirectory } from "@/components/public/officer-directory";
import { fixturePublicBoardRepository } from "@/domain/public-board-fixture";
import {
  initOfficersSection,
  type OfficerDeckPerson,
} from "@/components/public/officers/officers.engine";

// Actual rendered directory and actual engine. JSDOM supplies DOM lifecycle,
// while explicit geometry/animation shims cannot establish visual acceptance.
const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("officer profile interruption lifecycle", () => {
  let dom: { window: Window & typeof globalThis };
  let root: HTMLElement;
  let dialog: HTMLDialogElement;
  let opener: HTMLButtonElement;
  let cleanup: (() => void) | undefined;
  let markup: string;
  let reduced: boolean;
  let frames: Map<number, FrameRequestCallback>;
  let frameId: number;
  let animations: Array<{
    finish: () => void;
    cancel: () => void;
    finished: Promise<void>;
    pending: boolean;
  }>;
  let fetchGuard: ReturnType<typeof vi.fn>;
  const people: readonly OfficerDeckPerson[] = [
    {
      name: "Synthetic officer",
      role: "President",
      percentage: 100,
      attended: 30,
      meetings: Array.from({ length: 30 }, (_, i) => ({
        id: `synthetic-${i}`,
        date: "10 Nov 2026",
        status: "Present" as const,
      })),
    },
  ];

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLButtonElement",
      "HTMLImageElement",
      "HTMLDialogElement",
      "Element",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
    ] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("getComputedStyle", (element: Element) => dom.window.getComputedStyle(element));
    dom.window.HTMLElement.prototype.scrollTo = vi.fn();
    dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
      return {
        left: 10,
        top: 20,
        width: 300,
        height: 400,
        right: 310,
        bottom: 420,
        x: 10,
        y: 20,
        toJSON() {},
      };
    };
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new dom.window.Event("close"));
    };
    const board = await fixturePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Expected test fixture");
    const person = board.publication.people[0];
    markup = renderToStaticMarkup(
      createElement(OfficerDirectory, {
        term: board.term,
        publication: {
          ...board.publication,
          people: [person],
          appointments: board.publication.appointments.filter(
            (entry) => entry.personId === person.id,
          ),
        },
      }),
    );
  });

  beforeEach(() => {
    reduced = false;
    animations = [];
    frames = new Map();
    frameId = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++frameId, callback);
      return frameId;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    dom.window.matchMedia = (query: string) =>
      ({
        matches: query.includes("prefers-reduced-motion") && reduced,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    dom.window.HTMLElement.prototype.animate = function () {
      let resolve!: () => void;
      let reject!: (reason: Error) => void;
      const animation = {
        pending: true,
        finished: new Promise<void>((yes, no) => {
          resolve = yes;
          reject = no;
        }),
        finish() {
          if (animation.pending) {
            animation.pending = false;
            resolve();
          }
        },
        cancel() {
          if (animation.pending) {
            animation.pending = false;
            reject(new Error("Synthetic cancellation"));
          }
        },
      };
      // Browsers may report cancellation; only the engine's primary finished
      // promise is awaited. The test observes lifecycle, not unhandled shims.
      void animation.finished.catch(() => undefined);
      animations.push(animation);
      return animation as unknown as Animation;
    };
    fetchGuard = vi.fn(() => {
      throw new Error("No network allowed in lifecycle test");
    });
    vi.stubGlobal("fetch", fetchGuard);
    document.body.innerHTML = markup;
    root = document.querySelector<HTMLElement>("#officers")!;
    dialog = root.querySelector<HTMLDialogElement>("#profileDialog")!;
    opener = root.querySelector<HTMLButtonElement>(".officer-name-link")!;
  });
  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    document.body.replaceChildren();
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains("profile-scroll-locked")).toBe(false);
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  function mount() {
    cleanup = initOfficersSection(root, people);
  }
  async function flush() {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
  async function finish() {
    animations.filter((a) => a.pending).forEach((a) => a.finish());
    await flush();
  }
  function resize() {
    window.dispatchEvent(new Event("resize"));
  }
  function close() {
    root.querySelector<HTMLButtonElement>("#dialogClose")!.click();
  }
  function expectClosed() {
    expect(dialog.open).toBe(false);
    expect(dialog.dataset.morphPhase).toBe("closed");
    expect(document.documentElement.classList.contains("profile-scroll-locked")).toBe(false);
    expect(root.querySelector(".officer-morph-surface, .officer-morph-photo")).toBeNull();
    expect(document.activeElement).toBe(opener);
  }

  it("settles a resized opening, keeps meeting disclosure usable, then closes", async () => {
    mount();
    opener.click();
    expect(dialog.dataset.morphPhase).toBe("opening");
    resize();
    await flush();
    expect(dialog.dataset.morphPhase).toBe("open");
    expect(root.querySelector(".officer-morph-surface, .officer-morph-photo")).toBeNull();
    const toggle = root.querySelector<HTMLButtonElement>("#dialogMetricToggle")!;
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelectorAll("#attendanceList li")).toHaveLength(30);
    close();
    await finish();
    expectClosed();
  });

  it.each(["button", "escape", "backdrop"])(
    "resizing during %s close restores scrolling and supports reopening",
    async (method) => {
      mount();
      opener.click();
      await finish();
      if (method === "button") close();
      else if (method === "escape") dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
      else dialog.click();
      expect(dialog.dataset.morphPhase).toBe("closing");
      resize();
      resize();
      await flush();
      expectClosed();
      opener.click();
      await finish();
      expect(dialog.dataset.morphPhase).toBe("open");
      close();
      await finish();
      expectClosed();
    },
  );

  it("settles the current close when it interrupts opening before resize", async () => {
    mount();
    opener.click();
    close();
    resize();
    await flush();
    expectClosed();
  });

  it("a close started after resize supersedes the opening completion", async () => {
    mount();
    opener.click();
    resize();
    close();
    await flush();
    expect(dialog.dataset.morphPhase).toBe("closing");
    await finish();
    expectClosed();
  });

  it("a fully open resize preserves the expanded attendance log", async () => {
    mount();
    opener.click();
    await finish();
    const toggle = root.querySelector<HTMLButtonElement>("#dialogMetricToggle")!;
    toggle.click();
    resize();
    await flush();
    expect(dialog.dataset.morphPhase).toBe("open");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelector<HTMLElement>("#attendancePanel")!.hidden).toBe(false);
    close();
    await finish();
    expectClosed();
  });

  it("disposal wins over queued animation completion", async () => {
    mount();
    opener.click();
    resize();
    cleanup!();
    cleanup = undefined;
    await flush();
    expect(dialog.open).toBe(false);
    expect(document.documentElement.classList.contains("profile-scroll-locked")).toBe(false);
    expect(root.querySelector(".officer-morph-surface, .officer-morph-photo")).toBeNull();
  });

  it.each(["button", "escape", "backdrop"])(
    "retires queued attendance scrolling as soon as %s dismissal begins",
    async (method) => {
      mount();
      opener.click();
      await finish();
      frames.clear();
      const panel = root.querySelector<HTMLElement>(".dialog-panel")!;
      const scroll = vi.spyOn(panel, "scrollTo");
      scroll.mockClear();
      root.querySelector<HTMLButtonElement>("#dialogMetricToggle")!.click();
      expect(frames.size).toBe(1);
      const staleFrame = [...frames.values()][0];
      if (method === "button") close();
      else if (method === "escape") dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
      else dialog.click();
      expect(dialog.dataset.morphPhase).toBe("closing");
      // A callback already delivered before cancellation must also be harmless.
      staleFrame(0);
      expect(scroll).not.toHaveBeenCalled();
      expect(frames.size).toBe(0);
      await finish();
      expectClosed();
    },
  );

  it.each([false, true])(
    "still scrolls an active disclosure with reduced motion %s",
    async (useReduced) => {
      reduced = useReduced;
      mount();
      opener.click();
      await finish();
      frames.clear();
      const panel = root.querySelector<HTMLElement>(".dialog-panel")!;
      const scroll = vi.spyOn(panel, "scrollTo");
      scroll.mockClear();
      Object.defineProperty(root.querySelector("#attendanceDisclosure"), "offsetTop", {
        value: 420,
      });
      root.querySelector<HTMLButtonElement>("#dialogMetricToggle")!.click();
      const frame = [...frames.values()][0];
      expect(frame).toBeDefined();
      frame(0);
      expect(scroll).toHaveBeenCalledExactlyOnceWith({
        top: 402,
        behavior: useReduced ? "auto" : "smooth",
      });
      close();
      await finish();
      expectClosed();
    },
  );

  it("keeps reduced-motion close behavior intact", async () => {
    reduced = true;
    mount();
    opener.click();
    await finish();
    close();
    resize();
    await finish();
    expectClosed();
  });
});
