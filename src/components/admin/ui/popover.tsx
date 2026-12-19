"use client";

import {
  cloneElement,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEventHandler,
  type ReactElement,
  type ReactNode,
} from "react";
import { useDismissible } from "../admin-dismissible";
import { ADMIN_MOTION } from "../admin-motion";

type TriggerProps = {
  onClick?: MouseEventHandler;
  "aria-haspopup"?: string;
  "data-popover-trigger"?: string;
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
};

export type PopoverProps = {
  trigger: ReactElement;
  children: ReactNode;
  align?: "start" | "end";
  width?: number;
  label?: string;
  role?: "dialog" | "menu";
  /** Role for the panel itself; "none" when the children render their own menu. Defaults to `role`. */
  panelRole?: "dialog" | "menu" | "none";
  onOpenChange?: (open: boolean) => void;
};

const PopoverCloseContext = createContext<() => void>(() => {});
const openPanels: HTMLDivElement[] = [];

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[role="menuitem"]:not([aria-disabled="true"])',
  '[role="menuitemradio"]:not([aria-disabled="true"])',
  '[role="menuitemcheckbox"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function isElementVisible(element: HTMLElement, panel: HTMLElement): boolean {
  for (
    let current: HTMLElement | null = element;
    current && current !== panel;
    current = current.parentElement
  ) {
    if (current.hidden) return false;
    const style = getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  const panelRect = panel.getBoundingClientRect();
  if (panelRect.width > 0 || panelRect.height > 0) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    if (element.offsetParent === null && getComputedStyle(element).position !== "fixed")
      return false;
  }
  return true;
}

export function usePopoverClose(): () => void {
  return useContext(PopoverCloseContext);
}

export function Popover({
  trigger,
  children,
  align = "start",
  width = 320,
  label,
  role = "dialog",
  panelRole,
  onOpenChange,
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const { render } = useDismissible(open);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const panelId = useId();

  const restoreRef = useRef(false);
  const close = useCallback(
    (restoreFocus: boolean) => {
      restoreRef.current = restoreFocus;
      setOpen(false);
      onOpenChange?.(false);
    },
    [onOpenChange],
  );

  const closeFromPanel = useCallback(() => close(true), [close]);

  const positionPanel = useCallback(
    (panel: HTMLDivElement | null) => {
      panelRef.current = panel;
      if (!panel) return;
      const root = rootRef.current;
      const triggerElement = root?.querySelector<HTMLElement>("[data-popover-trigger]");
      if (!triggerElement) return;
      const anchor = triggerElement.getBoundingClientRect();
      const viewportW = window.innerWidth;
      const viewportH = window.visualViewport?.height ?? window.innerHeight;
      const offset = 8;
      const inset = 16;
      // A popover inside a dialog must fit the dialog's content box, not the
      // viewport: at phone widths the viewport-wide panel would otherwise bury
      // the dialog's own body and footer. The trigger's containing dialog is
      // the topmost surface itsRect must stay inside of.
      const hostDialog = triggerElement.closest("dialog");
      const dialogBox = hostDialog?.getBoundingClientRect();
      const body = hostDialog?.querySelector<HTMLElement>(".adm-dialog__body");
      const gutter = body ? parseFloat(getComputedStyle(body).paddingInlineStart) || inset : inset;
      const budgetW =
        dialogBox && dialogBox.width > 0 ? dialogBox.width - gutter * 2 : viewportW - inset * 2;
      const maxW = Math.max(0, Math.min(width, budgetW));
      const laneTop = Math.max(inset, dialogBox ? dialogBox.top + gutter : inset);
      const laneBottom = Math.min(
        viewportH - inset,
        dialogBox ? dialogBox.bottom - gutter : viewportH - inset,
      );
      panel.style.maxInlineSize = `${maxW}px`;
      panel.style.width = `${Math.round(maxW)}px`;
      const scrollTop = panel.scrollTop;
      panel.style.maxBlockSize = "none";
      const naturalHeight = panel.offsetHeight;
      const below = Math.max(0, laneBottom - anchor.bottom - offset);
      const above = Math.max(0, anchor.top - offset - laneTop);
      // Shrink to the available side instead of clamping a tall panel over its
      // own trigger. Officers must be able to click Help again to dismiss it.
      const openAbove = naturalHeight > below && above > below;
      const maxH = openAbove ? above : below;
      panel.style.maxBlockSize = `${Math.floor(maxH)}px`;
      panel.scrollTop = scrollTop;
      const panelH = Math.min(naturalHeight, maxH);
      const top = openAbove
        ? Math.max(laneTop, anchor.top - offset - panelH)
        : Math.max(laneTop, anchor.bottom + offset);
      let left = align === "end" ? anchor.right - maxW : anchor.left;
      const laneW = dialogBox && dialogBox.width > 0 ? dialogBox.width : viewportW;
      const laneLeft = dialogBox && dialogBox.width > 0 ? dialogBox.left : 0;
      left = Math.min(
        Math.max(left, laneLeft + gutter),
        Math.max(laneLeft + gutter, laneLeft + laneW - maxW - gutter),
      );
      panel.style.top = `${Math.round(top)}px`;
      panel.style.left = `${Math.round(left)}px`;
      panel.style.width = `${Math.round(maxW)}px`;
    },
    [align, width],
  );

  const reposition = useCallback(() => {
    if (panelRef.current) positionPanel(panelRef.current);
  }, [positionPanel]);

  const toggle = useCallback(() => {
    const nextOpen = !open;
    setOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open || !restoreRef.current) return;
    restoreRef.current = false;
    if (triggerRef.current?.isConnected) triggerRef.current.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    const triggerElement = root?.querySelector<HTMLElement>("[data-popover-trigger]");
    if (triggerElement) triggerRef.current = triggerElement;
    const panel = panelRef.current;
    if (panel) openPanels.push(panel);
    const selectedCandidate = panel?.querySelector<HTMLElement>(
      '[role="menuitemradio"][aria-checked="true"]',
    );
    const selected =
      panel && selectedCandidate && isElementVisible(selectedCandidate, panel)
        ? selectedCandidate
        : null;
    const firstControl = panel
      ? Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).find((control) =>
          isElementVisible(control, panel),
        )
      : undefined;
    (selected ?? firstControl ?? panel)?.focus();

    const onPointerDown = (event: PointerEvent) => {
      if (root && !root.contains(event.target as Node)) close(false);
    };
    let focusOutFrame: number | null = null;
    const onFocusOut = () => {
      // Keyboard dismissal by walking away: when focus leaves the whole
      // trigger-plus-panel component, the popover closes and focus is NOT
      // stolen back (the officer deliberately moved on). The check is deferred
      // a frame because a view swap inside the panel (calendar month change)
      // briefly drops focus to the body while the next control mounts; closing
      // synchronously would kill the panel before it can refocus.
      const rootEl = root;
      if (focusOutFrame !== null) cancelAnimationFrame(focusOutFrame);
      focusOutFrame = requestAnimationFrame(() => {
        focusOutFrame = null;
        const active = document.activeElement;
        if (active instanceof Node && rootEl?.contains(active)) return;
        if (!rootEl?.isConnected) return;
        close(false);
      });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      if (
        event.key === "Escape" &&
        panel === openPanels.at(-1) &&
        active instanceof HTMLElement &&
        active.closest("dialog") === root?.closest("dialog")
      ) {
        event.preventDefault();
        event.stopPropagation();
        close(true);
        return;
      }
      if (!(active instanceof HTMLElement) || !root?.contains(active)) return;
      const activePanel = active.closest(".adm-popover__panel");
      if (activePanel && activePanel !== panel) return;
      // These panels are nonmodal. Native Tab order leaves them; focusout
      // dismisses without stealing focus. The containing dialog owns its trap.
      if (event.key === "Escape") {
        // This popover is the top layer: Escape closes it and nothing else.
        // stopPropagation alone is not enough because a native <dialog> ancestor
        // closes on the browser's default cancel action, which does not bubble.
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusout", onFocusOut);
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && panel?.contains(event.target)) return;
      reposition();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("scroll", reposition);
    return () => {
      if (panel) {
        const index = openPanels.indexOf(panel);
        if (index >= 0) openPanels.splice(index, 1);
      }
      if (focusOutFrame !== null) cancelAnimationFrame(focusOutFrame);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("scroll", reposition);
    };
  }, [open, close, reposition]);

  const labelledTrigger = cloneElement(trigger as ReactElement<TriggerProps>, {
    "data-popover-trigger": "",
    "aria-expanded": open,
    "aria-controls": open ? panelId : undefined,
    "aria-haspopup": role,
    onClick: (event) => {
      (trigger.props as TriggerProps).onClick?.(event);
      if (!event.defaultPrevented) toggle();
    },
  });

  return (
    <div ref={rootRef} className="adm-popover" data-align={align}>
      {labelledTrigger}
      {open || render ? (
        <div
          ref={positionPanel}
          id={panelId}
          role={panelRole === "none" ? undefined : (panelRole ?? role)}
          aria-label={
            panelRole === "none"
              ? undefined
              : (label ??
                (typeof trigger.props === "object" &&
                trigger.props !== null &&
                "aria-label" in trigger.props &&
                typeof trigger.props["aria-label"] === "string"
                  ? trigger.props["aria-label"]
                  : "Options"))
          }
          tabIndex={-1}
          inert={!open}
          aria-hidden={open ? undefined : true}
          className={`adm-popover__panel adm-popover__panel--${align} ${open ? ADMIN_MOTION.enterClass : ADMIN_MOTION.exitClass}`}
          style={{ width: `min(${width}px, calc(100vw - 32px))` }}
        >
          <PopoverCloseContext.Provider value={closeFromPanel}>
            {children}
          </PopoverCloseContext.Provider>
        </div>
      ) : null}
    </div>
  );
}
