import { afterEach, expect, it, vi } from "vitest";
import { observeSectionArrivals } from "../src/components/public/section-arrival";

afterEach(() => vi.unstubAllGlobals());

function fixture({ startsVisible = false } = {}) {
  let notify: IntersectionObserverCallback = () => undefined;
  let change = () => undefined;
  const preference = {
    matches: false,
    addEventListener: vi.fn((_type, listener) => {
      change = listener;
    }),
    removeEventListener: vi.fn(),
  };
  const disconnect = vi.fn();
  const mobile = {
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal("matchMedia", (query: string) =>
    query.includes("prefers-reduced-motion") ? preference : mobile,
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        notify = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  const completions: (() => void)[] = [];
  const animations: { cancel: ReturnType<typeof vi.fn>; finished: Promise<void> }[] = [];
  const rows = Array.from({ length: 8 }, () => ({
    animate: vi.fn((_frames: Keyframe[]) => {
      void _frames;
      let resolve!: () => void;
      const finished = new Promise<void>((done) => {
        resolve = done;
      });
      completions.push(resolve);
      const animation = { finished, cancel: vi.fn(resolve) };
      animations.push(animation);
      return animation;
    }),
  }));
  const dispose = observeSectionArrivals(
    { querySelectorAll: () => rows } as unknown as HTMLElement,
    ".row",
  );
  const intersect = (visible: boolean, targets = rows) =>
    notify(
      targets.map((target) => ({
        target,
        isIntersecting: visible,
      })) as unknown as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    );
  // The browser always reports the starting state first.
  intersect(startsVisible);
  return {
    rows,
    completions,
    animations,
    dispose,
    intersect,
    preference,
    mobile,
    change: () => change(),
    disconnect,
  };
}

it("starts no offscreen work and bounds arrivals to four transform-only animations", async () => {
  const f = fixture();
  expect(f.animations).toHaveLength(0);
  f.intersect(true);
  expect(f.animations).toHaveLength(4);
  for (const row of f.rows.slice(0, 4))
    expect(row.animate.mock.calls[0][0]).toEqual([
      { transform: "translateY(12px)" },
      { transform: "none" },
    ]);
  f.completions[0]();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(f.animations).toHaveLength(5);
  f.dispose?.();
});

it("preserves the mobile memory policy by leaving touch arrivals static", () => {
  const f = fixture();
  f.mobile.matches = true;
  f.intersect(true);
  expect(f.animations).toHaveLength(0);
  f.dispose?.();
  expect(f.mobile.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
});

it("cancels departed rows, drops invisible queued rows, and never replays them", async () => {
  const f = fixture();
  f.intersect(true);
  f.intersect(false);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(f.animations).toHaveLength(4);
  expect(f.animations.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
  f.intersect(true, f.rows.slice(0, 4));
  expect(f.animations).toHaveLength(4);
  f.dispose?.();
  expect(f.disconnect).toHaveBeenCalledOnce();
});

it("honors reduced motion on entry and cancels running work when the preference changes", () => {
  const f = fixture();
  f.preference.matches = true;
  f.intersect(true);
  expect(f.animations).toHaveLength(0);
  f.preference.matches = false;
  f.intersect(true);
  expect(f.animations).toHaveLength(4);
  f.preference.matches = true;
  f.change();
  expect(f.animations.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
  f.dispose?.();
});

it("leaves rows that are on screen from the start still", () => {
  const f = fixture({ startsVisible: true });
  f.intersect(true);
  expect(f.animations).toHaveLength(0);
  f.dispose?.();
});
