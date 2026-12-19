import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  createRoutePendingController,
  RouteLoadingFallback,
  scheduleRoutePendingReveal,
  type RoutePendingPhase,
} from "@/components/public/route-pending-overlay";

describe("public route loading fallback", () => {
  it("reserves a page-sized region and announces one branded loading state", () => {
    const markup = renderToStaticMarkup(createElement(RouteLoadingFallback));

    expect(markup).toContain('class="public-loader-reserve"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-label="Loading page"');
    expect(markup).toContain('data-fte-brand-mark="animated"');
    expect(markup).toContain("Published portal information is loading.");
  });

  it("does not reveal during a fast navigation and reveals after 150 ms", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    try {
      const reveal = vi.fn();
      const fast = scheduleRoutePendingReveal(reveal);
      vi.advanceTimersByTime(100);
      clearTimeout(fast);
      vi.advanceTimersByTime(100);
      expect(reveal).not.toHaveBeenCalled();
      scheduleRoutePendingReveal(reveal);
      vi.advanceTimersByTime(149);
      expect(reveal).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(reveal).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("exits immediately on arrival and clears pending overlays on Back navigation", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    try {
      let phase: RoutePendingPhase = "hidden";
      const setPhase = (
        next: RoutePendingPhase | ((value: RoutePendingPhase) => RoutePendingPhase),
      ) => {
        phase = typeof next === "function" ? next(phase) : next;
      };
      const controller = createRoutePendingController({
        reducedMotion: () => false,
        setPhase,
        getFallbackCount: () => 0,
      });

      // Slow forward navigation reveals overlay, then arrival + immediate return to origin exits cleanly.
      controller.start("/?term=ay-2026-2027-first-semester");
      vi.advanceTimersByTime(150);
      expect(phase).toBe("visible");
      controller.arrive("/projects/project-basa?term=ay-2026-2027-first-semester");
      expect(phase).toBe("exiting");
      controller.arrive("/?term=ay-2026-2027-first-semester");
      expect(phase).toBe("exiting");
      vi.advanceTimersByTime(250);
      expect(phase).toBe("hidden");

      // Browser Back (popstate -> cancel) before destination arrival dismisses a revealed overlay.
      controller.start("/?term=ay-2026-2027-first-semester");
      vi.advanceTimersByTime(150);
      expect(phase).toBe("visible");
      controller.cancel();
      expect(phase).toBe("exiting");
      vi.advanceTimersByTime(250);
      expect(phase).toBe("hidden");

      // Browser Back before the 150 ms reveal cancels the pending timer so the overlay never opens.
      controller.start("/?term=ay-2026-2027-first-semester");
      vi.advanceTimersByTime(100);
      controller.cancel();
      vi.advanceTimersByTime(200);
      expect(phase).toBe("hidden");

      controller.dispose();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("keeps an active route fallback armed across route arrival until the fallback unmounts", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    try {
      let phase: RoutePendingPhase = "hidden";
      let fallbacks = 0;
      const setPhase = (
        next: RoutePendingPhase | ((value: RoutePendingPhase) => RoutePendingPhase),
      ) => {
        phase = typeof next === "function" ? next(phase) : next;
      };
      const controller = createRoutePendingController({
        reducedMotion: () => false,
        setPhase,
        getFallbackCount: () => fallbacks,
      });

      controller.start("/?term=ay-2026-2027-first-semester");
      fallbacks = 1;
      controller.fallbackChange();
      controller.arrive("/projects/project-basa?term=ay-2026-2027-first-semester");
      vi.advanceTimersByTime(150);
      expect(phase).toBe("visible");

      fallbacks = 0;
      controller.fallbackChange();
      expect(phase).toBe("exiting");
      vi.advanceTimersByTime(250);
      expect(phase).toBe("hidden");

      // cancel() while an active fallback is mounted keeps the fallback active until unmount.
      fallbacks = 1;
      controller.fallbackChange();
      vi.advanceTimersByTime(150);
      expect(phase).toBe("visible");
      controller.cancel();
      expect(phase).toBe("visible");
      fallbacks = 0;
      controller.fallbackChange();
      expect(phase).toBe("exiting");

      // Starting a new navigation mid-exit cancels the exit timer and reveals cleanly after 150 ms.
      controller.start("/?term=ay-2026-2027-first-semester");
      vi.advanceTimersByTime(150);
      expect(phase).toBe("visible");
      controller.arrive("/projects/project-basa?term=ay-2026-2027-first-semester");
      expect(phase).toBe("exiting");
      vi.advanceTimersByTime(250);
      expect(phase).toBe("hidden");

      controller.dispose();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("hides immediately without an exit delay when reduced motion is enabled", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    try {
      let phase: RoutePendingPhase = "hidden";
      const setPhase = (
        next: RoutePendingPhase | ((value: RoutePendingPhase) => RoutePendingPhase),
      ) => {
        phase = typeof next === "function" ? next(phase) : next;
      };
      const controller = createRoutePendingController({
        reducedMotion: () => true,
        setPhase,
        getFallbackCount: () => 0,
      });

      controller.start("/?term=ay-2026-2027-first-semester");
      vi.advanceTimersByTime(150);
      expect(phase).toBe("visible");
      controller.arrive("/projects/project-basa?term=ay-2026-2027-first-semester");
      expect(phase).toBe("hidden");

      controller.start("/?term=ay-2026-2027-first-semester");
      vi.advanceTimersByTime(150);
      expect(phase).toBe("visible");
      controller.cancel();
      expect(phase).toBe("hidden");

      controller.dispose();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
