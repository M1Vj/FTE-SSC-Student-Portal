"use client";

import { morphPublicDialog, disposePublicDialogMotion } from "./morph-dialog";

import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { scheduleAdminLoginInitialFocus } from "./admin-login-initial-focus";
import { AccessForm } from "./access-form";
import { AccessSignoutNotice } from "./access-entry";

type AdminLoginVariant = "header" | "menu";

type AdminLoginTriggerProps = {
  className?: string;
  children?: ReactNode;
  variant?: AdminLoginVariant;
  onOpen?: () => void;
  emailConfigured?: boolean;
};

const subscribeToDocument = () => () => undefined;
const getDocumentBody = () => document.body;
const getServerBody = () => null;

/**
 * Owner P24 (2026-10-04): one shared dialog instance per document.
 *
 * The header "Admin login" entry, the no-JS navigation fallback and the mobile
 * menu each render an `AdminLoginTrigger`. When every trigger owned its own
 * `<dialog>`, a single page mounted two or three closed dialogs, so the page
 * carried duplicate `input[name="username"]` fields, duplicate ids and a second
 * hidden `role="dialog"` for assistive tech. The triggers are now pure buttons
 * that publish an open request into this module store; `AdminLoginDialogHost`
 * renders the single dialog and is mounted once by PublicShell.
 */
const DIALOG_ID = "public-admin-login-dialog";
const TITLE_ID = "public-admin-login-dialog-title";
const NOTE_ID = "public-admin-login-dialog-note";

type AdminLoginDialogState = {
  open: boolean;
  closing: boolean;
  emailConfigured: boolean;
  variant: AdminLoginVariant;
  trigger: HTMLButtonElement | null;
  opener: HTMLElement | null;
  /** Bumped on every open request so a repeated trigger restarts the morph. */
  epoch: number;
  /** Stable id of the trigger that opened it, so only that one reports expanded. */
  triggerId: string | null;
  signoutPartial: boolean;
};

const idleDialogState: AdminLoginDialogState = {
  open: false,
  closing: false,
  emailConfigured: false,
  variant: "header",
  trigger: null,
  opener: null,
  epoch: 0,
  triggerId: null,
  signoutPartial: false,
};

let dialogState = idleDialogState;
const dialogListeners = new Set<() => void>();

function publishDialogState(next: AdminLoginDialogState) {
  dialogState = next;
  for (const listener of dialogListeners) listener();
}

function subscribeToDialogState(listener: () => void) {
  dialogListeners.add(listener);
  return () => {
    dialogListeners.delete(listener);
  };
}

export function requestAdminLoginDialog(options: {
  trigger: HTMLButtonElement | null;
  triggerId: string;
  emailConfigured: boolean;
  variant: AdminLoginVariant;
  onOpen?: () => void;
  signoutPartial?: boolean;
}) {
  const active = document.activeElement;
  // Programmatic activation leaves focus on <body>; the trigger is then the
  // honest return target, so closing never strands focus on the page body.
  const opener = active instanceof HTMLElement && active !== document.body ? active : null;
  options.onOpen?.();
  publishDialogState({
    open: true,
    closing: false,
    emailConfigured: options.emailConfigured,
    variant: options.variant,
    trigger: options.trigger,
    triggerId: options.triggerId,
    opener: opener ?? options.trigger,
    epoch: dialogState.epoch + 1,
    signoutPartial: options.signoutPartial ?? false,
  });
}

function canTakeFocus(node: HTMLElement | null | undefined): node is HTMLElement {
  if (!node?.isConnected) return false;
  if (node.closest('[aria-hidden="true"], [inert]')) return false;
  if (typeof node.checkVisibility === "function") {
    return node.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true });
  }
  // Engines without checkVisibility fall back to laid-out boxes, so a control
  // inside a collapsed surface is still rejected.
  return node.getClientRects().length > 0;
}

/**
 * Owner P24 focus return, as a pure chooser so it is unit tested rather than
 * only observed in a browser. A candidate qualifies when it is connected, not
 * inside an inert or aria-hidden subtree, and is actually rendered; the walk
 * order is opener, then the variant fallback, then the trigger, then the menu
 * button, so focus lands somewhere a keyboard can continue from.
 */
export function chooseAdminLoginFocusTarget(
  candidates: readonly (HTMLElement | null)[],
): HTMLElement | null {
  for (const candidate of candidates) {
    if (canTakeFocus(candidate)) return candidate;
  }
  return null;
}

function isAdminLoginDialogOpenOnServer() {
  return false;
}

function isThisTriggerExpanded(triggerId: string) {
  return () => dialogState.open && dialogState.triggerId === triggerId;
}

/** True when a control inside the dialog can hold focus right now: rendered,
 * not display-hidden or visibility-hidden, and outside an inert or
 * aria-hidden subtree. Shared by the focus trap and the focus-return chooser. */
function isFocusableInDialog(node: HTMLElement): boolean {
  if (node.getClientRects().length === 0) return false;
  if (node.closest('[aria-hidden="true"], [inert]')) return false;
  // An aria-disabled control must not receive focus as a return target.
  if (node.getAttribute("aria-disabled") === "true") return false;
  if (typeof node.checkVisibility === "function") {
    return node.checkVisibility({
      checkVisibilityCSS: true,
      checkOpacity: false,
      contentVisibilityAuto: true,
    });
  }
  return true;
}

export function AdminLoginTrigger({
  className,
  children = "Admin login",
  variant = "header",
  onOpen,
  emailConfigured = false,
}: AdminLoginTriggerProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  // useId, not the ref: reading a ref during render is what React's compiler
  // rules forbid, and the id is what decides which trigger reports expanded.
  const triggerId = useId().replaceAll(":", "");
  const open = useSyncExternalStore(
    subscribeToDialogState,
    isThisTriggerExpanded(triggerId),
    isAdminLoginDialogOpenOnServer,
  );
  const dialogId = DIALOG_ID;

  return (
    <button
      ref={triggerRef}
      type="button"
      className={`public-admin-login-trigger ${className ?? ""} ${variant === "menu" ? "public-menu-admin" : "public-header-admin"}`}
      aria-haspopup="dialog"
      aria-controls={dialogId}
      aria-expanded={open}
      data-admin-login-trigger={triggerId}
      onClick={() =>
        requestAdminLoginDialog({
          trigger: triggerRef.current,
          triggerId,
          emailConfigured,
          variant,
          onOpen,
        })
      }
    >
      {children}
    </button>
  );
}

export function AdminLoginDialogHost() {
  const state = useSyncExternalStore(
    subscribeToDialogState,
    () => dialogState,
    () => idleDialogState,
  );
  const portalRoot = useSyncExternalStore(subscribeToDocument, getDocumentBody, getServerBody);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const closingRef = useRef(false);

  const { emailConfigured } = state;

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog) disposePublicDialogMotion(dialog);
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    if (!state.open || state.closing) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    closingRef.current = false;
    const opener = state.opener;
    openerRef.current = opener instanceof HTMLElement ? opener : state.trigger;
    dialog.dataset.morph = "true";
    if (!dialog.open) dialog.showModal();
    morphPublicDialog(
      dialog,
      state.trigger,
      true,
      undefined,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    const openedEpoch = state.epoch;
    return scheduleAdminLoginInitialFocus(
      dialog,
      () =>
        dialogRef.current === dialog &&
        dialogState.epoch === openedEpoch &&
        dialogState.open &&
        !dialogState.closing,
    );
  }, [state]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!state.closing || !dialog?.open || closingRef.current) return;
    closingRef.current = true;
    // A close superseded by a reopen (the trigger is still reachable while the
    // surface animates out) must not slam the dialog shut after it finishes.
    const closingEpoch = state.epoch;
    const finish = () => {
      if (dialogState.epoch !== closingEpoch) return;
      if (dialog.open) dialog.close();
      closingRef.current = false;
      publishDialogState({ ...dialogState, open: false, closing: false });
      const opener = openerRef.current;
      openerRef.current = null;
      // The opener can vanish with the surface it lived on: the mobile menu
      // closes as the dialog opens, so focus must land somewhere a keyboard can
      // continue from instead of silently dropping to the document body.
      const menuButton = document.querySelector<HTMLElement>(
        '.public-menu-trigger[aria-label="Menu"]',
      );
      const desktopTrigger = document.querySelector<HTMLElement>(
        "header.public-site-header:not(.public-navigation-fallback) .public-header-admin",
      );
      const portalBrand = document.querySelector<HTMLElement>(
        "header.public-site-header:not(.public-navigation-fallback) .public-brand",
      );
      const target = chooseAdminLoginFocusTarget([
        opener,
        state.variant === "menu" ? menuButton : null,
        state.trigger,
        menuButton,
        desktopTrigger,
        portalBrand,
      ]);
      target?.focus({ preventScroll: true });
    };
    morphPublicDialog(dialog, state.trigger, false, finish);
  }, [state]);

  const closeDialog = () => {
    const dialog = dialogRef.current;
    if (!dialog?.open || dialogState.closing) return;
    // The store's own `closing` flag is the synchronous claim, so a keydown
    // Escape that also reaches the browser's cancel event cannot publish a
    // second identical close. `closingRef` stays the effect's exit latch: it is
    // set where the exit starts, and reading it here would swallow the start.
    publishDialogState({ ...dialogState, closing: true });
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    closeDialog();
  };

  // Backdrop dismissal fires on the completed click, not on pointerdown: a
  // pointerdown that starts inside the sheet and ends on the backdrop must not
  // close it, and unlike pointerdown a click is cancelable.
  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) closeDialog();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Tab") {
      // The trap wraps between exactly the nodes the focus-return chooser
      // considers focusable, so a control the chooser would never focus is never
      // a wrap boundary either.
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter(isFocusableInDialog);
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeDialog();
    }
  };

  if (!portalRoot) return null;

  return createPortal(
    <dialog
      id={DIALOG_ID}
      ref={dialogRef}
      className={`public-admin-login-dialog${state.closing ? " is-closing" : ""}`}
      aria-modal="true"
      aria-labelledby={TITLE_ID}
      aria-describedby={NOTE_ID}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
    >
      <div className="admin-login-dialog-content">
        <header className="feedback-head" role="presentation">
          <h2 className="public-dialog-heading" id={TITLE_ID}>
            Admin sign in
          </h2>
          <button
            type="button"
            className="feedback-close public-dialog-close"
            aria-label="Close"
            onClick={closeDialog}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="m6 6 12 12M18 6 6 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        <div className="admin-login-dialog-body">
          {state.signoutPartial ? <AccessSignoutNotice /> : null}
          <AccessForm emailConfigured={emailConfigured} />
          <p id={NOTE_ID} className="admin-login-dialog-note">
            Need account access? Contact your SSC administrator.
          </p>
        </div>
      </div>
    </dialog>,
    portalRoot,
  );
}
