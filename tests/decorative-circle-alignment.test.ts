import { afterEach, describe, expect, it, vi } from "vitest";
import { DecorativeCircleAlignment } from "@/components/public/decorative-circle-alignment";

const effect = vi.hoisted(() => ({ cleanup: undefined as (() => void) | undefined }));
vi.mock("react", () => ({
  useLayoutEffect: (mount: () => () => void) => {
    effect.cleanup = mount();
  },
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

function surface(selector: string, left: number, width: number, copyLeft: number) {
  const rect = { left: copyLeft, width: 40 };
  const copy = { getBoundingClientRect: () => rect };
  return {
    rect,
    element: {
      querySelector: (match: string) => (match === selector ? copy : null),
      getBoundingClientRect: () => ({ left, width }),
      clientLeft: 0,
      clientWidth: width,
    },
  };
}

function mount({ heroPresent = true } = {}) {
  const style = new Map<string, string>();
  const shell = {};
  const hero = surface(".home-hero-copy", 10, 100, 30);
  const fixture = { footer: null as ReturnType<typeof surface> | null };
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  let resize!: () => void;
  let mutate!: () => void;
  const observeSize = vi.fn();
  const unobserveSize = vi.fn();
  const observeChildren = vi.fn();
  const unobserveChildren = vi.fn();
  vi.stubGlobal("document", {
    documentElement: {
      style: {
        setProperty: (key: string, value: string) => style.set(key, value),
        removeProperty: (key: string) => style.delete(key),
      },
    },
    querySelector: (selector: string) => {
      if (selector === "[data-public-shell]") return shell;
      if (selector === ".public-footer") return fixture.footer?.element ?? null;
      if (selector === ".home-hero .event-hero" && heroPresent) return hero.element;
      return null;
    },
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = observeSize;
      disconnect = unobserveSize;
      constructor(callback: () => void) {
        resize = callback;
      }
    },
  );
  vi.stubGlobal(
    "MutationObserver",
    class {
      observe = observeChildren;
      disconnect = unobserveChildren;
      constructor(callback: () => void) {
        mutate = callback;
      }
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => frames.delete(frame));
  DecorativeCircleAlignment();

  return {
    style,
    shell,
    hero,
    fixture,
    observeSize,
    unobserveSize,
    observeChildren,
    unobserveChildren,
    frames,
    resize: () => resize(),
    mutate: () => mutate(),
    flush() {
      for (const [key, callback] of [...frames]) {
        frames.delete(key);
        callback(0);
      }
    },
  };
}

afterEach(() => {
  effect.cleanup?.();
  effect.cleanup = undefined;
  vi.unstubAllGlobals();
});

const heroCenter = "--circle-copy-center-hero";
const footerCenter = "--circle-copy-center-footer";
const footerOffset = "--circle-copy-offset-footer";

describe("decorative circle alignment after structural changes", () => {
  it("aligns a footer revealed on the same path and ignores later unchanged pairs", () => {
    const h = mount();
    expect(h.style.get(heroCenter)).toBe("40px");
    expect(h.style.has(footerCenter)).toBe(false);
    expect(h.observeChildren).toHaveBeenCalledWith(h.shell, {
      childList: true,
      subtree: true,
    });
    h.fixture.footer = surface(".public-footer-signature", 200, 160, 230);
    h.mutate();
    h.mutate();
    expect(h.frames.size).toBe(1);
    h.flush();
    expect(h.style.get(footerCenter)).toBe("50px");
    expect(h.style.get(footerOffset)).toBe("-30px");

    const observations = h.observeSize.mock.calls.length;
    h.mutate();
    h.flush();
    expect(h.observeSize).toHaveBeenCalledTimes(observations);
    h.hero.rect.left = 45;
    h.resize();
    expect(h.style.get(heroCenter)).toBe("55px");
  });

  it("reobserves a replaced signature within the same footer", () => {
    const h = mount({ heroPresent: false });
    const footer = surface(".public-footer-signature", 200, 160, 230);
    h.fixture.footer = footer;
    h.mutate();
    h.flush();
    expect(h.style.get(footerCenter)).toBe("50px");
    expect(h.style.get(footerOffset)).toBe("-30px");

    const observations = h.observeSize.mock.calls.length;
    const disconnects = h.unobserveSize.mock.calls.length;
    const nextRect = { left: 260, width: 40 };
    const nextCopy = { getBoundingClientRect: () => nextRect };
    footer.element.querySelector = (selector) =>
      selector === ".public-footer-signature" ? nextCopy : null;

    h.mutate();
    h.flush();
    expect(h.style.get(footerCenter)).toBe("80px");
    expect(h.style.get(footerOffset)).toBe("0px");
    expect(h.observeSize.mock.calls.slice(observations)).toEqual([[footer.element], [nextCopy]]);
    expect(h.unobserveSize).toHaveBeenCalledTimes(disconnects + 1);

    nextRect.left = 280;
    h.resize();
    expect(h.style.get(footerCenter)).toBe("100px");
    expect(h.style.get(footerOffset)).toBe("20px");
    h.mutate();
    h.flush();
    expect(h.observeSize).toHaveBeenCalledTimes(observations + 2);
    expect(h.unobserveSize).toHaveBeenCalledTimes(disconnects + 1);
  });

  it("replaces and clears footer values without a hero, and fences disposed callbacks", () => {
    const h = mount({ heroPresent: false });
    h.fixture.footer = surface(".public-footer-signature", 200, 160, 230);
    h.mutate();
    h.flush();
    expect(h.style.get(footerCenter)).toBe("50px");
    expect(h.style.has(heroCenter)).toBe(false);
    h.fixture.footer = surface(".public-footer-signature", 200, 160, 260);
    h.mutate();
    h.flush();
    expect(h.style.get(footerCenter)).toBe("80px");
    h.fixture.footer = null;
    h.mutate();
    h.flush();
    expect(h.style.has(footerCenter)).toBe(false);
    expect(h.style.has(footerOffset)).toBe(false);

    h.fixture.footer = surface(".public-footer-signature", 200, 160, 230);
    h.mutate();
    h.flush();
    expect(h.style.get(footerCenter)).toBe("50px");
    h.fixture.footer = surface(".public-footer-signature", 200, 160, 260);
    h.mutate();
    const queued = Array.from(h.frames.values())[0];
    expect(queued).toBeDefined();
    effect.cleanup?.();
    effect.cleanup = undefined;
    expect(h.unobserveChildren).toHaveBeenCalledTimes(1);
    expect(h.unobserveSize).toHaveBeenCalled();
    expect(h.frames.size).toBe(0);
    queued?.(0);
    h.resize();
    h.mutate();
    h.flush();
    expect(h.style.size).toBe(0);
    expect(h.frames.size).toBe(0);
  });
});
