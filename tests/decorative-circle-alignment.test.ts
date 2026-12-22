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
  const fixture = {
    hero: heroPresent ? surface(".home-hero-copy", 10, 100, 30) : null,
  } as { hero: ReturnType<typeof surface> | null };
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
      if (selector === ".home-hero .event-hero") return fixture.hero?.element ?? null;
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
const heroOffset = "--circle-copy-offset-hero";

describe("decorative circle alignment after structural changes", () => {
  it("aligns a hero revealed on the same path and ignores later unchanged pairs", () => {
    const h = mount({ heroPresent: false });
    expect(h.style.has(heroCenter)).toBe(false);
    expect(h.observeChildren).toHaveBeenCalledWith(h.shell, {
      childList: true,
      subtree: true,
    });
    const hero = surface(".home-hero-copy", 200, 160, 230);
    h.fixture.hero = hero;
    h.mutate();
    h.mutate();
    expect(h.frames.size).toBe(1);
    h.flush();
    expect(h.style.get(heroCenter)).toBe("50px");
    expect(h.style.get(heroOffset)).toBe("-30px");

    const observations = h.observeSize.mock.calls.length;
    h.mutate();
    h.flush();
    expect(h.observeSize).toHaveBeenCalledTimes(observations);
    hero.rect.left = 245;
    h.resize();
    expect(h.style.get(heroCenter)).toBe("65px");
  });

  it("aligns a hero that is present from the start", () => {
    const h = mount();
    expect(h.style.get(heroCenter)).toBe("40px");
  });

  it("reobserves a replaced copy block within the same hero", () => {
    const h = mount({ heroPresent: false });
    const hero = surface(".home-hero-copy", 200, 160, 230);
    h.fixture.hero = hero;
    h.mutate();
    h.flush();
    expect(h.style.get(heroCenter)).toBe("50px");
    expect(h.style.get(heroOffset)).toBe("-30px");

    const observations = h.observeSize.mock.calls.length;
    const disconnects = h.unobserveSize.mock.calls.length;
    const nextRect = { left: 260, width: 40 };
    const nextCopy = { getBoundingClientRect: () => nextRect };
    hero.element.querySelector = (selector) => (selector === ".home-hero-copy" ? nextCopy : null);

    h.mutate();
    h.flush();
    expect(h.style.get(heroCenter)).toBe("80px");
    expect(h.style.get(heroOffset)).toBe("0px");
    expect(h.observeSize.mock.calls.slice(observations)).toEqual([[hero.element], [nextCopy]]);
    expect(h.unobserveSize).toHaveBeenCalledTimes(disconnects + 1);

    nextRect.left = 280;
    h.resize();
    expect(h.style.get(heroCenter)).toBe("100px");
    expect(h.style.get(heroOffset)).toBe("20px");
    h.mutate();
    h.flush();
    expect(h.observeSize).toHaveBeenCalledTimes(observations + 2);
    expect(h.unobserveSize).toHaveBeenCalledTimes(disconnects + 1);
  });

  it("replaces and clears values, and fences disposed callbacks", () => {
    const h = mount({ heroPresent: false });
    h.fixture.hero = surface(".home-hero-copy", 200, 160, 230);
    h.mutate();
    h.flush();
    expect(h.style.get(heroCenter)).toBe("50px");
    h.fixture.hero = surface(".home-hero-copy", 200, 160, 260);
    h.mutate();
    h.flush();
    expect(h.style.get(heroCenter)).toBe("80px");
    h.fixture.hero = null;
    h.mutate();
    h.flush();
    expect(h.style.has(heroCenter)).toBe(false);
    expect(h.style.has(heroOffset)).toBe(false);

    h.fixture.hero = surface(".home-hero-copy", 200, 160, 230);
    h.mutate();
    h.flush();
    expect(h.style.get(heroCenter)).toBe("50px");
    h.fixture.hero = surface(".home-hero-copy", 200, 160, 260);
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
