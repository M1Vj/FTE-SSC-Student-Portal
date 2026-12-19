/**
 * Admin motion system (v3 ART §6) — pure, DOM-free timings for eased open/close.
 *
 * One set of durations and easings, mirrored as CSS custom properties
 * (--adm-motion-*) in styles/admin-kit.css; every kit animation reads them.
 * Only transform and opacity animate; exit runs at 70% of the enter duration.
 * Under reduced motion every duration resolves to 0 (instant state changes).
 *
 * This module holds zero React/DOM so vitest can cover it under the node
 * environment. The `useDismissible` hook in `./admin-dismissible` wires these
 * timings to real components.
 */

export const MOTION_MS = {
  /** Hover and press (buttons, nav items). */
  hover: 120,
  /** Popovers, menus and toasts. */
  popover: 180,
  /** Route-change page fade (opacity only). */
  page: 160,
  /** Sliding nav indicator. */
  nav: 200,
  /** Dialogs. */
  dialog: 220,
} as const;

export type MotionSurface = keyof typeof MOTION_MS;

export const MOTION_EASE = {
  /** Entering: ease-out. */
  enter: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  /** Exiting: ease-in, at 70% of the enter duration. */
  exit: "cubic-bezier(0.4, 0, 1, 1)",
} as const;

/** Exit duration for a surface: 70% of its enter beat, rounded. */
export function exitMsFor(enterMs: number): number {
  return Math.round(enterMs * 0.7);
}

export const ADMIN_MOTION = {
  /** Dialog enter beat (the dismiss system's reference surface). */
  enterMs: MOTION_MS.dialog,
  /** Dialog exit beat: 70% of enter. */
  exitMs: exitMsFor(MOTION_MS.dialog),
  enterEasing: MOTION_EASE.enter,
  exitEasing: MOTION_EASE.exit,
  enterClass: "admin-motion-enter",
  exitClass: "admin-motion-exit",
} as const;

export type DismissPhase = "closed" | "open" | "closing";

export type DismissEvent =
  | { type: "open" }
  | { type: "request-close" }
  | { type: "exit-finished" }
  | { type: "cancel" };

/**
 * Finite-state machine for animated dismissal. Pure so it stays testable:
 * open -> request-close -> closing -> exit-finished -> closed.
 * `cancel` re-opens from closing (e.g. the user re-selects during exit).
 */
export function dismissTransition(phase: DismissPhase, event: DismissEvent): DismissPhase {
  switch (event.type) {
    case "open":
      return "open";
    case "request-close":
      return phase === "open" ? "closing" : phase;
    case "exit-finished":
      return phase === "closing" ? "closed" : phase;
    case "cancel":
      return phase === "closing" ? "open" : phase;
  }
}

/** Exit beat in ms. Forced to 0 under reduced motion so nothing animates. */
export function resolveExitMs(reducedMotion: boolean | null | undefined): number {
  return reducedMotion ? 0 : ADMIN_MOTION.exitMs;
}

/** Enter beat for a surface in ms. Forced to 0 under reduced motion. */
export function resolveEnterMs(
  surface: MotionSurface,
  reducedMotion: boolean | null | undefined,
): number {
  return reducedMotion ? 0 : MOTION_MS[surface];
}

/** True only in a browser whose user prefers reduced motion. Safe in SSR. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
