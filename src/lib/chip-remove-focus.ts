/**
 * Focus recovery for admin chip/remove buttons.
 *
 * Removing a chip unmounts its remove button, which drops keyboard focus to
 * <body>. These helpers move focus to a stable neighbor instead: the next
 * chip's remove button, the section's add control, or the section heading
 * (given tabindex="-1" so it can receive focus).
 */

export type ChipRemoveFocusTarget =
  | { kind: "chip"; index: number }
  | { kind: "add-control" }
  | { kind: "heading" };

/**
 * Pure resolution: which neighbor should receive focus after removing the
 * chip at `removedIndex` when `remainingCount` chips are left.
 * Always resolves to a focusable element kind — never "nowhere".
 */
export function resolveChipRemoveFocusTarget(
  removedIndex: number,
  remainingCount: number,
): ChipRemoveFocusTarget {
  if (remainingCount > 0) {
    return {
      kind: "chip",
      index: Math.min(Math.max(removedIndex, 0), remainingCount - 1),
    };
  }
  return { kind: "add-control" };
}

export interface FocusableElement {
  focus: (options?: { preventScroll?: boolean }) => void;
  tabIndex?: number;
}

export interface ChipRemoveScope {
  querySelectorAll: (selector: string) => ArrayLike<FocusableElement>;
  querySelector: (selector: string) => (FocusableElement & { tabIndex?: number }) | null;
}

export const CHIP_REMOVE_SELECTOR = 'button[aria-label^="Remove"]';
export const ADD_CONTROL_SELECTOR =
  'input:not([disabled]):not([aria-disabled="true"]), select:not([disabled]):not([aria-disabled="true"]), textarea:not([disabled]):not([aria-disabled="true"]), button:not([disabled]):not([aria-disabled="true"])';
export const HEADING_SELECTOR = "h1, h2, h3";

export function moveFocusAfterChipRemove(
  scope: ChipRemoveScope,
  removedIndex: number,
  remainingCount: number,
): { target: ChipRemoveFocusTarget; moved: boolean } {
  const target = resolveChipRemoveFocusTarget(removedIndex, remainingCount);
  if (target.kind === "chip") {
    const chips = scope.querySelectorAll(CHIP_REMOVE_SELECTOR);
    const el = chips[Math.min(target.index, chips.length - 1)];
    if (el) {
      el.focus({ preventScroll: true });
      return { target, moved: true };
    }
  }
  const candidates = Array.from(scope.querySelectorAll(ADD_CONTROL_SELECTOR));
  const interactives = candidates.filter((candidate) => {
    const getAttribute = (
      candidate as unknown as { getAttribute?: (name: string) => string | null }
    ).getAttribute;
    if (typeof getAttribute !== "function") return true;
    try {
      return getAttribute.call(candidate, "aria-disabled") !== "true";
    } catch {
      return true;
    }
  });
  const add = interactives[interactives.length - 1];
  if (add) {
    add.focus({ preventScroll: true });
    return { target: { kind: "add-control" }, moved: true };
  }
  const heading = scope.querySelector(HEADING_SELECTOR);
  if (heading) {
    try {
      if ((heading.tabIndex ?? 0) >= 0) heading.tabIndex = -1;
    } catch {
      /* ignore */
    }
    heading.focus({ preventScroll: true });
    return { target: { kind: "heading" }, moved: true };
  }
  return { target, moved: false };
}

/**
 * DOM entry point for admin remove-button handlers. Call with the clicked
 * button and the removed index right after the filtering setState; focus is
 * applied on the next animation frame so React has re-rendered.
 */
export function focusAfterChipRemove(
  clicked: HTMLButtonElement,
  removedIndex: number,
  remainingCount: number,
): void {
  if (typeof document === "undefined") return;
  const scope = (clicked.closest("section") ?? document) as unknown as ChipRemoveScope & {
    isConnected?: boolean;
  };
  requestAnimationFrame(() => {
    const root =
      scope.isConnected === false && typeof document !== "undefined"
        ? (document as unknown as ChipRemoveScope)
        : (scope as ChipRemoveScope);
    moveFocusAfterChipRemove(root, removedIndex, remainingCount);
  });
}
