"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { prefersReducedMotion, resolveExitMs } from "../admin-motion";
import { Button, FooterButtonsContext, IconButton } from "./buttons";

/**
 * True while rendering inside a kit Dialog panel. A nested confirmation must
 * reuse that one dialog rather than mount a second one: two `<dialog>` elements
 * means two backdrops and two focus traps, which v3-lessons 6 forbids.
 */
const InsideDialogContext = createContext(false);
type DialogSubview = {
  title: string;
  truncateTitle?: boolean;
  body: ReactNode;
  footer?: ReactNode;
  canClose?: () => boolean;
};
const DialogSubviewContext = createContext<{
  show: (view: DialogSubview) => void;
  back: () => void;
} | null>(null);

export function useDialogSubview() {
  return useContext(DialogSubviewContext);
}

/** Lets a component choose an in-dialog confirmation over a second dialog. */
export function useIsInsideDialog(): boolean {
  return useContext(InsideDialogContext);
}

export type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  truncateTitle?: boolean;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  /** Legacy help id, retained for callers. Dialog titles do not show help. */
  help?: string;
  /** Rendered in the header before the close button (e.g. a HistoryButton). */
  history?: ReactNode;
  /** Rendered on the far left of the footer (e.g. a danger-ghost delete). */
  destructive?: ReactNode;
  /** Which element receives focus on open. Destructive confirmations focus Cancel. */
  initialFocus?: "title" | "cancel" | "close";
  /** Accessible name of the header close button; defaults to "Close". */
  closeLabel?: string;
  /** Called for Escape, backdrop, close-button and route-change closes sharing the leave decision. */
  onRequestClose?: (reason: "escape" | "backdrop" | "close" | "route") => void;
  /** Focus target after close, tried before the opener (e.g. a row the dialog just created). */
  returnFocus?: () => HTMLElement | null | undefined;
};
/** @deprecated v2: use Dialog. Only variant="menu" keeps bottom-sheet styling (More menu). */
export type SheetProps = DialogProps & { side?: "right" | "bottom"; variant?: "menu" };

/**
 * Focus-restore fallbacks for an opener that may unmount while the dialog is
 * open. Walks up from the opener for the control that owns the popup it came
 * from, which is the affordance the officer actually used. Nearest wins.
 *
 * Two shapes must be covered:
 * - the opener itself carries aria-expanded/aria-haspopup;
 * - the opener is a menu item inside a Popover panel. A Popover renders the
 *   trigger and the panel as SIBLINGS inside `.adm-popover`, so the trigger is
 *   not an ancestor of the item and an ancestor walk alone never finds it.
 *   Every ancestor that is a Popover root therefore contributes its own
 *   `[data-popover-trigger]`.
 */
function collectFocusFallbacks(active: Element | null): HTMLElement[] {
  const fallbacks: HTMLElement[] = [];
  if (!active) return fallbacks;
  let node: HTMLElement | null = active instanceof HTMLElement ? active : null;
  while (node && node !== document.body) {
    if (
      node.getAttribute("aria-expanded") !== null ||
      node.getAttribute("aria-haspopup") !== null
    ) {
      fallbacks.push(node);
    }
    if (node.classList.contains("adm-popover")) {
      const trigger = node.querySelector<HTMLElement>("[data-popover-trigger]");
      if (trigger) fallbacks.push(trigger);
    }
    node = node.parentElement;
  }
  return fallbacks;
}

function NativeDialog({
  open,
  onOpenChange,
  title,
  truncateTitle,
  description,
  children,
  footer,
  variant,
  size = "md",
  side = "right",
  history,
  destructive,
  initialFocus = "title",
  closeLabel = "Close",
  onRequestClose,
  returnFocus,
  focusView,
  scrollOffsets,
}: DialogProps & {
  variant: "dialog" | "sheet";
  side?: "right" | "bottom";
  /** Changing this value re-runs the open-focus step, without remounting. */
  focusView?: string;
  /** Scroll offsets keyed by view id, so Back returns to the same place. */
  scrollOffsets?: Map<string, number>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isUnmountingRef = useRef(false);
  const suppressCloseEventRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const fallbackFocusRef = useRef<HTMLElement[]>([]);
  const preferredFocusRef = useRef(returnFocus);
  useLayoutEffect(() => {
    preferredFocusRef.current = returnFocus;
  }, [returnFocus]);
  const wasOpenRef = useRef(false);
  const lastInitialFocusRef = useRef(initialFocus);
  const lastViewRef = useRef<string | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
  }, []);

  const restoreFocus = useCallback(() => {
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const previous = previousFocusRef.current;
    const fallbacks = fallbackFocusRef.current;
    previousFocusRef.current = null;
    fallbackFocusRef.current = [];
    const preferred = preferredFocusRef.current?.();
    if (preferred?.isConnected) {
      preferred.focus({ preventScroll: true });
      if (document.activeElement === preferred) return;
    }
    if (previous?.isConnected) {
      previous.focus({ preventScroll: true });
      if (document.activeElement === previous) return;
    }
    // The opener can be gone by close time: a shell menu, a More-actions popover
    // or a row that re-rendered unmounts it before the dialog does. Restore to
    // the nearest surviving popup trigger (the menu's own button), then to the
    // page heading, so focus never falls to the body.
    for (const candidate of fallbacks) {
      if (candidate.isConnected) {
        candidate.focus({ preventScroll: true });
        if (document.activeElement === candidate) return;
      }
    }
    const pageTitle = document.getElementById("admin-page-title");
    pageTitle?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      clearCloseTimer();
      // Capture whether this pass is the opening one BEFORE the block below
      // flips wasOpenRef: reading the ref after that point always sees true
      // and the focus step below would never run for a plain Dialog.
      const wasOpening = !wasOpenRef.current;
      if (wasOpening) {
        // document.body as the "opener" means focus was nowhere meaningful
        // (or the opener already unmounted before capture): record nothing so
        // the fallback chain, not the body, receives focus on close.
        const active =
          document.activeElement instanceof HTMLElement && document.activeElement !== document.body
            ? document.activeElement
            : null;
        previousFocusRef.current = active;
        fallbackFocusRef.current = collectFocusFallbacks(active);
        wasOpenRef.current = true;
      }
      // Native autofocus runs synchronously. Snapshot the still-connected
      // opener and its popup trigger before opening the modal.
      if (!dialog.open) dialog.showModal();
      // A refreshed offset map alone is not a view change. Keep the user's
      // field and scroll position unless a new view or focus target takes over.
      if (
        !wasOpening &&
        lastViewRef.current === (focusView ?? null) &&
        lastInitialFocusRef.current === initialFocus
      ) {
        return;
      }
      const dialogEl = dialog;
      const focusTarget =
        initialFocus === "cancel"
          ? (Array.from(dialogEl.querySelectorAll<HTMLElement>("[data-dialog-cancel]")).find(
              (el) => !el.closest("[hidden], [inert]") && el.getClientRects().length > 0,
            ) ?? closeRef.current)
          : initialFocus === "close"
            ? closeRef.current
            : (titleRef.current ?? closeRef.current);
      const offsets = scrollOffsets;
      if (offsets) {
        const body = bodyRef.current;
        // Record where the outgoing view was scrolled to, then put the
        // incoming view back where it was left, so Back is non-destructive.
        if (body && !wasOpening && lastViewRef.current !== null) {
          offsets.set(lastViewRef.current, body.scrollTop);
        }
        if (body && focusView !== undefined) {
          body.scrollTop = offsets.get(focusView) ?? 0;
        }
      }
      lastViewRef.current = focusView ?? null;
      lastInitialFocusRef.current = initialFocus;
      focusTarget?.focus({ preventScroll: true });
      return;
    }

    if (!dialog.open) {
      restoreFocus();
      return;
    }

    if (closeTimerRef.current) return;
    const exitMs = resolveExitMs(prefersReducedMotion());
    if (exitMs === 0) {
      dialog.close();
      restoreFocus();
      return;
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      const currentDialog = dialogRef.current;
      if (currentDialog?.open) currentDialog.close();
      restoreFocus();
    }, exitMs);
  }, [clearCloseTimer, focusView, initialFocus, open, restoreFocus, scrollOffsets]);

  useEffect(() => {
    isUnmountingRef.current = false;
    const dialog = dialogRef.current;
    return () => {
      isUnmountingRef.current = true;
      clearCloseTimer();
      if (dialog?.open) {
        suppressCloseEventRef.current = true;
        dialog.close();
      }
      // Passive cleanup can run after the replacement page has already focused
      // a field. An outgoing dialog must not redirect it to the page heading.
      if (dialog?.isConnected || document.activeElement === document.body) restoreFocus();
    };
  }, [clearCloseTimer, restoreFocus]);

  function handleCancel(event: SyntheticEvent<HTMLDialogElement, Event>) {
    event.stopPropagation();
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    onRequestClose?.("escape");
    onOpenChange(false);
  }

  function handleClose(event: SyntheticEvent<HTMLDialogElement, Event>) {
    event.stopPropagation();
    if (event.target !== event.currentTarget) return;
    if (suppressCloseEventRef.current) {
      suppressCloseEventRef.current = false;
      return;
    }
    // close() queues its event. A controlled close has already restored focus,
    // and a quick reopen can have started another session on this same node.
    if (!open || event.currentTarget.open) return;
    clearCloseTimer();
    restoreFocus();
    if (!isUnmountingRef.current) {
      onOpenChange(false);
    }
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) {
      onRequestClose?.("backdrop");
      onOpenChange(false);
    }
  }

  function handleTabKey(event: ReactKeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const dialog = event.currentTarget;
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, object, embed, audio[controls], video[controls], [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (element) =>
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden" &&
        element.tabIndex >= 0 &&
        element.closest("[inert]") === null &&
        (!(element instanceof HTMLInputElement) ||
          element.type !== "radio" ||
          !element.name ||
          element ===
            Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
              .filter(
                (radio) =>
                  radio.name === element.name && radio.form === element.form && !radio.disabled,
              )
              .find(
                (radio, index, group) =>
                  radio.checked || (!group.some((candidate) => candidate.checked) && index === 0),
              )) &&
        // A radio inside a disabled fieldset matches the selector but takes
        // no focus; wrapping to it would walk the trap out of the dialog.
        element.closest("fieldset[disabled]") === null,
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;

    if (
      event.shiftKey &&
      (document.activeElement === first ||
        document.activeElement === titleRef.current ||
        document.activeElement === dialog)
    ) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      (document.activeElement === last || !dialog.contains(document.activeElement))
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  const isMenuSheet = variant === "sheet" && side === "bottom";
  const footerContent =
    footer || destructive ? (
      <footer className="adm-dialog__foot" role="presentation">
        <FooterButtonsContext.Provider value>
          {destructive ? <div className="adm-dialog__foot-destructive">{destructive}</div> : null}
          {footer ? <div className="adm-dialog__foot-actions">{footer}</div> : null}
        </FooterButtonsContext.Provider>
      </footer>
    ) : null;

  return (
    <InsideDialogContext.Provider value>
      <dialog
        ref={dialogRef}
        className={`adm-dialog adm-dialog--${size}${isMenuSheet ? " adm-dialog--menu" : ""}${open ? "" : " is-closing"}`}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onCancel={handleCancel}
        onKeyDown={handleTabKey}
        onClose={handleClose}
        onClick={handleBackdropClick}
      >
        <header className="adm-dialog__head" role="presentation">
          <h2 ref={titleRef} tabIndex={-1}>
            <span
              id={titleId}
              className={truncateTitle ? "adm-dialog__title--truncate" : undefined}
              title={truncateTitle ? title : undefined}
            >
              {title}
            </span>
          </h2>
          {history}
          <IconButton
            ref={closeRef}
            label={closeLabel}
            icon={
              <svg
                viewBox="0 0 16 16"
                width="20"
                height="20"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <path d="M3 3l10 10M13 3L3 13" />
              </svg>
            }
            className="adm-dialog__close"
            variant="ghost"
            onClick={() => {
              onRequestClose?.("close");
              onOpenChange(false);
            }}
          />
        </header>
        <div className="adm-dialog__body" ref={bodyRef}>
          {description ? (
            <p id={descriptionId} className="adm-dialog__desc">
              {description}
            </p>
          ) : null}
          {children}
        </div>
        {footerContent}
      </dialog>
    </InsideDialogContext.Provider>
  );
}

export function Dialog(
  props: DialogProps & {
    /** Changing this value re-runs the open-focus step, without remounting. */
    focusView?: string;
    /** Scroll offsets keyed by view id, so Back returns to the same place. */
    scrollOffsets?: Map<string, number>;
  },
) {
  const [subview, setSubview] = useState<DialogSubview | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const show = useCallback((view: DialogSubview) => {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSubview(view);
  }, []);
  const back = useCallback(() => {
    setSubview((current) => (current?.canClose?.() === false ? current : null));
  }, []);
  useLayoutEffect(() => {
    if (!subview && returnFocusRef.current) {
      returnFocusRef.current.focus({ preventScroll: true });
      returnFocusRef.current = null;
    }
  }, [subview]);
  return (
    <DialogSubviewContext.Provider value={{ show, back }}>
      <NativeDialog
        {...props}
        variant="dialog"
        title={subview?.title ?? props.title}
        truncateTitle={subview ? subview.truncateTitle : props.truncateTitle}
        help={subview ? undefined : props.help}
        history={
          props.history ? (
            <div hidden={!!subview} style={{ display: subview ? "none" : "contents" }}>
              {props.history}
            </div>
          ) : undefined
        }
        description={subview ? undefined : props.description}
        destructive={subview ? undefined : props.destructive}
        footer={
          props.footer || subview?.footer ? (
            <>
              <div hidden={!!subview} style={subview ? undefined : { display: "contents" }}>
                {props.footer}
              </div>
              {subview?.footer}
            </>
          ) : undefined
        }
        focusView={subview ? "kit-discard-subview" : props.focusView}
        initialFocus={subview ? "cancel" : props.initialFocus}
        onRequestClose={subview ? undefined : props.onRequestClose}
        onOpenChange={subview ? back : props.onOpenChange}
      >
        <div hidden={!!subview}>{props.children}</div>
        {subview?.body}
      </NativeDialog>
    </DialogSubviewContext.Provider>
  );
}

/** @deprecated v2: use Dialog for forms and details. Only variant="menu" stays a bottom sheet. */
export function Sheet({ side = "right", variant, ...props }: SheetProps) {
  return <NativeDialog {...props} variant="sheet" side={variant === "menu" ? "bottom" : side} />;
}

/** @deprecated v2: use Dialog for details. */
export const Drawer = Sheet;

/** The value useDialogStack publishes. scrollOffsets is optional for callers
 *  that build a stand-in stack in tests. */
export type DialogStackState = {
  stack: DialogStackView[];
  current: DialogStackView | null;
  depth: number;
  push: (view: DialogStackView) => void;
  pop: () => void;
  replace: (view: DialogStackView) => void;
  reset: (view?: DialogStackView | null) => void;
  scrollOffsets?: Map<string, number>;
};

export type DialogStackView = {
  id: string;
  title: string;
  /** Visible summary announced as this view's dialog description. */
  description?: string;
  /**
   * The view content. Pass a function when the body reads state that can
   * change while this view sits behind another one: an element is captured once
   * at push time and would keep rendering stale props, while a function is
   * called on every render.
   */
  body: ReactNode | (() => ReactNode);
  footer?: ReactNode;
  help?: string;
  /** Header action rendered immediately before Close, matching Dialog.history. */
  history?: ReactNode;
  /** Omit the automatic Back when the view supplies its own safe return. */
  showBack?: boolean;
  /** Legacy extra content at the top of the body. */
  headerExtra?: ReactNode;
};

/** Resolves a view body that may be a render function. */
function renderViewBody(body: DialogStackView["body"]): ReactNode {
  return typeof body === "function" ? body() : body;
}

/**
 * One-modal view stack: Detail -> History/Reason/Edit with Back.
 * Preserves each view's draft node and body scroll offset; exactly one
 * <Dialog> stays mounted while views change.
 */
export function useDialogStack(initial: DialogStackView | null = null) {
  const [stack, setStack] = useState<DialogStackView[]>(() => (initial ? [initial] : []));
  // A stable Map, not a ref: its identity must survive every render so the
  // dialog can save and restore offsets without a ref read during render.
  const [scrollOffsets] = useState(() => new Map<string, number>());

  // The outgoing view's scroll offset is saved by the Dialog's own view-change
  // effect (which owns the body node), so this updater stays pure: no DOM
  // reads inside setState, and no global query a second modal could skew.
  const push = useCallback((view: DialogStackView) => {
    setStack((prev) => [...prev, view]);
  }, []);

  const pop = useCallback(() => {
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const replace = useCallback((view: DialogStackView) => {
    setStack((prev) => (prev.length === 0 ? [view] : [...prev.slice(0, -1), view]));
  }, []);

  const reset = useCallback(
    (view: DialogStackView | null = null) => {
      scrollOffsets.clear();
      setStack(view ? [view] : []);
    },
    [scrollOffsets],
  );

  const current = stack[stack.length - 1] ?? null;

  return {
    stack,
    current,
    depth: stack.length,
    push,
    pop,
    replace,
    reset,
    /** Live map the Dialog reads to save and restore each view's scroll offset. */
    scrollOffsets,
  } satisfies DialogStackState;
}

export type DialogStackProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stack: DialogStackState;
  size?: "sm" | "md" | "lg";
  /**
   * Which element receives focus whenever a view opens or is pushed. Defaults to
   * the view heading, so a screen reader lands on the new view's title rather
   * than on an unchanged dialog. Pass "cancel" for destructive flows.
   */
  initialFocus?: DialogProps["initialFocus"];
  onBack?: () => void;
  onRequestClose?: (reason: "escape" | "backdrop" | "close" | "route") => void;
};

/** Renders the top of a useDialogStack inside exactly one Dialog. */
export function DialogStack({
  open,
  onOpenChange,
  stack,
  size = "md",
  initialFocus = "title",
  onBack,
  onRequestClose,
}: DialogStackProps) {
  const { current, depth, pop, scrollOffsets, stack: views } = stack;
  const currentInStack = current ? views.some((view) => view.id === current.id) : true;
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" && current && !currentInStack) {
      console.error(
        "DialogStack current view is absent from its stack; rendering current as fallback.",
      );
    }
  }, [current, currentInStack]);
  if (!current) return null;
  const renderedViews = currentInStack ? views : [...views, current];
  const goBack = () => {
    onBack?.();
    pop();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={current.title}
      description={current.description}
      size={size}
      help={current.help}
      history={
        <>
          {depth > 1 && current.showBack !== false ? (
            <Button variant="secondary" onClick={goBack} data-dialog-cancel="">
              Back
            </Button>
          ) : null}
          {current.history}
        </>
      }
      initialFocus={initialFocus}
      focusView={current.id}
      scrollOffsets={scrollOffsets}
      onRequestClose={onRequestClose}
      footer={current.footer}
    >
      {depth > 1 ? (
        <p className="admin-kit-sr-only" role="status">
          Viewing {current.title}
        </p>
      ) : null}
      {/* Every pushed view stays mounted but out of the accessibility tree, so
          an unsaved draft and the scroll offset survive push and Back. Only the
          current view is exposed. */}
      {renderedViews.map((view) => (
        <div key={view.id} hidden={view.id !== current.id}>
          {view.id === current.id ? current.headerExtra : null}
          {renderViewBody(view.id === current.id ? current.body : view.body)}
        </div>
      ))}
    </Dialog>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
  busy = false,
  danger = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  /** May resolve; a rejection is rendered in the dialog's own error slot. */
  onConfirm: () => void | Promise<void>;
  busy?: boolean;
  danger?: boolean;
  /** Optional extra content, e.g. what exactly will be destroyed. */
  children?: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous in-flight guard: `busy` arrives over a render round-trip, so
  // two rapid presses before it flips would run the confirmation twice.
  const submittingRef = useRef(false);
  const errorId = useId();

  const confirm = async () => {
    if (busy || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm();
    } catch {
      // The dialog stays open so the officer keeps their place and sees why
      // the destructive step did not happen.
      setError("That did not go through. Nothing was changed. Try again.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && (busy || submittingRef.current)) return;
        if (!next) setError(null);
        onOpenChange(next);
      }}
      title={title}
      description={description}
      // A destructive confirmation opens on Cancel so a stray Enter cannot
      // destroy data (WAI-ARIA APG: initial focus on the least destructive action).
      initialFocus={danger ? "cancel" : "title"}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            data-dialog-cancel=""
            onClick={() => onOpenChange(false)}
            disabled={busy || submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={danger ? "danger" : "primary"}
            loading={busy || submitting}
            disabled={busy || submitting}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="adm-confirm-dialog">
        {children}
        {error ? (
          <p role="alert" id={errorId} className="admin-kit-field__error adm-confirm-dialog__error">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
