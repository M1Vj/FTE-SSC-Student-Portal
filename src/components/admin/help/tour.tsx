"use client";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { opaqueAccountKey, useAdminIdentity } from "../ui/admin-identity";
import { tours } from "./tours";
import { content as settingsContent } from "./content/settings";
import type { TourDef, TourStep } from "./help-entry";

export const TOURS_OFF_KEY = "fte-admin-tours-off";
const sessionPreferences = new WeakMap<Window, boolean>();

export function tourKey(page: string, version: number) {
  return "fte-admin-tour:" + page + ":v" + String(version);
}

export function toursDisabled() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(TOURS_OFF_KEY) === "1";
  } catch {
    return sessionPreferences.get(window) ?? false;
  }
}

export function setToursDisabled(off: boolean) {
  if (typeof window === "undefined") return;
  sessionPreferences.set(window, off);
  try {
    window.localStorage.setItem(TOURS_OFF_KEY, off ? "1" : "0");
  } catch {
    /* session-only: preference lives in memory for this visit */
  }
  window.dispatchEvent(new CustomEvent("fte-admin-tours-pref", { detail: off }));
}

function tourPageForPath(pathname: string): string {
  const parts = pathname.split("/").filter((p) => p.length > 0);
  if (parts[0] !== "admin") return "dashboard";
  if (parts.length === 1) return "dashboard";
  if (parts[1] === "ui-kit") return "ui-kit";
  // /admin/projects/<slug>/edit is the editor, not the list.
  if (parts[1] === "projects" && parts[2] && parts[3] === "edit") return "project-editor";
  return parts[1];
}

/**
 * Identity of the contextual help currently shown by a page. Settings keeps
 * one pathname while its active tab and help entry change, so pathname alone
 * cannot tell a mounted tour that its target and copy are stale.
 */
export function tourContextKey(root?: ParentNode): string {
  const source = root ?? (typeof document === "undefined" ? null : document);
  if (!source) return "|";
  const help = source.querySelector<HTMLElement>("[data-tour='settings-help']");
  const tab = source.querySelector<HTMLElement>("[role='tab'][aria-selected='true']");
  return [help?.dataset.helpId ?? "", tab?.id ?? tab?.textContent?.trim() ?? ""].join("|");
}

type TourContextValue = { start: (page?: string) => boolean; available: boolean };

const TourContext = createContext<TourContextValue>({ start: () => false, available: false });

export function useTour() {
  return useContext(TourContext);
}

/**
 * Resolves a tour anchor to the first match that is actually on screen.
 * A selector such as [data-tour="nav-current"] exists twice at phone widths
 * (the collapsed rail and the tab bar), and querySelector would hand back the
 * hidden one, so the step would be skipped instead of highlighted.
 */
function firstVisibleTarget(selector: string): HTMLElement | null {
  if (!selector) return null;
  for (const el of document.querySelectorAll(selector)) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest("[hidden], [aria-hidden='true']")) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") continue;
    const box = el.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) return el;
  }
  return null;
}

const fallback: TourStep = {
  target: "",
  title: "Page guide",
  body: "There are no steps to highlight right now. Once the page loads, choose Take a tour in the account menu to try again.",
};

function availableSteps(tour: TourDef, isSuperAdmin: boolean): TourStep[] {
  const visible: TourStep[] = [];
  for (const step of tour.steps) {
    const target = firstVisibleTarget(step.target);
    if (!target) continue;
    if (target.dataset.tour === "settings-help") {
      const id = target.dataset.helpId ?? "";
      if (!isSuperAdmin && ["settings.accounts", "settings.email", "settings.terms"].includes(id))
        continue;
      const help = settingsContent[id];
      if (help) visible.push({ ...step, title: help.title, body: help.what });
    } else if (
      target.dataset.tour === "dashboard-welcome" &&
      (!firstVisibleTarget("[data-tour='dashboard-meetings']") ||
        !firstVisibleTarget("[data-tour='dashboard-spending']"))
    ) {
      visible.push({
        ...step,
        body: "Only sections you can access appear here. Ask a council administrator for more access.",
      });
    } else {
      visible.push(step);
    }
  }
  const pageStep = visible.some(
    (step) => !["[data-tour='nav-current']", "[data-tour='topbar-help']"].includes(step.target),
  );
  return pageStep ? visible : [fallback];
}

function targetRect(selector: string): {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width: number;
  height: number;
} | null {
  const el = firstVisibleTarget(selector);
  if (!el) return null;
  const box = el.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0 || getComputedStyle(el).visibility === "hidden")
    return null;
  const shellControl = el.closest(".admin-topbar, .admin-tabbar, .admin-sidebar");
  const topbar = document.querySelector(".admin-topbar")?.getBoundingClientRect();
  const tabbar = document.querySelector(".admin-tabbar")?.getBoundingClientRect();
  const ceiling = shellControl ? 8 : (topbar?.bottom ?? 0) + 8;
  const floor = shellControl
    ? window.innerHeight - 8
    : Math.min(window.innerHeight, tabbar?.height ? tabbar.top : window.innerHeight) - 8;
  const top = Math.max(ceiling, box.top);
  const bottom = Math.max(top, Math.min(floor, box.bottom));
  const left = Math.max(8, box.left);
  const right = Math.min(window.innerWidth - 8, box.right);
  return { top, bottom, left, right, width: Math.max(0, right - left), height: bottom - top };
}

/** True while the user is typing, a form is dirty, a save is pending, or a modal/menu is open. */
function suppressedNow(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    const tag = active.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || active.isContentEditable)
      return true;
  }
  if (
    document.querySelector(
      "dialog[open], [role='dialog'][data-modal='true'], [data-tour-dirty='true'], [data-tour-pending='true'], [aria-haspopup][aria-expanded='true']",
    )
  ) {
    return true;
  }
  return false;
}

export function TourProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const page = tourPageForPath(pathname);
  const identity = useAdminIdentity();
  const [storageKey, setStorageKey] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [active, setActive] = useState(false);
  const [modal, setModal] = useState(false);
  const [rect, setRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [popStyle, setPopStyle] = useState<{ top: number; left: number } | null>(null);
  const [visibleSteps, setVisibleSteps] = useState<TourStep[]>([]);
  const [contextKey, setContextKey] = useState("");
  const previousContextKey = useRef<string | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const replayFrame = useRef<number | null>(null);

  const tour = Object.hasOwn(tours, page) ? tours[page] : undefined;

  // A Settings tab can change through client state, browser Back, or a
  // responsive tab control without changing pathname. Observe the contextual
  // help identity so an active tour cannot retain the Accounts step after the
  // page returns to Homepage (or another tab).
  useEffect(() => {
    const read = () => (page === "settings" ? tourContextKey() : "");
    const update = () =>
      setContextKey((current) => {
        const next = read();
        return current === next ? current : next;
      });
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-selected", "data-help-id", "id"],
    });
    return () => observer.disconnect();
  }, [page, pathname]);

  useEffect(() => {
    const previous = previousContextKey.current;
    previousContextKey.current = contextKey;
    if (previous === null || previous === contextKey) return;
    if (replayFrame.current !== null) cancelAnimationFrame(replayFrame.current);
    replayFrame.current = null;
    openerRef.current = null;
    setActive(false);
    setModal(false);
    setRect(null);
    setPopStyle(null);
    setVisibleSteps([]);
  }, [contextKey]);

  useEffect(() => {
    let cancelled = false;
    opaqueAccountKey(identity.accountId).then((key) => {
      // The tour version is part of the key, so editing a tour's steps offers
      // the new copy again instead of silently keeping a stale "done" record.
      const versioned = tour ? tourKey(page, tour.version) : page;
      if (!cancelled) setStorageKey(key ? `fte-admin-tour:${key}:${versioned}` : null);
    });
    return () => {
      cancelled = true;
    };
  }, [identity.accountId, page, tour]);

  const markDone = useCallback((key: string | null) => {
    if (!key) return;
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      /* session fallback */
    }
  }, []);

  const close = useCallback(() => {
    // Release the background BEFORE moving focus: while the shell regions are
    // inert, focusing the opener is a no-op and focus falls to the body.
    const opener = openerRef.current;
    const useOpener = opener?.isConnected ? opener : null;
    openerRef.current = null;
    setActive(false);
    setRect(null);
    markDone(storageKey);
    if (modal) {
      requestAnimationFrame(() => {
        const opener =
          useOpener?.isConnected && useOpener !== document.body
            ? useOpener
            : document.querySelector<HTMLElement>("[data-tour='topbar-help'], #admin-page-title");
        opener?.focus({ preventScroll: true });
      });
    }
  }, [markDone, storageKey, modal, setActive, setRect]);

  const begin = useCallback(
    (manual = false) => {
      if (!tour || suppressedNow() || (!manual && toursDisabled())) return false;
      const visible = availableSteps(tour, identity.isSuperAdmin === true);
      setVisibleSteps(visible);
      openerRef.current ??=
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setIndex(0);
      const first = visible[0];
      if (manual)
        firstVisibleTarget(first.target)?.scrollIntoView({ block: "center", behavior: "instant" });
      setRect(targetRect(first.target));
      setPopStyle(null);
      setModal(manual);
      setActive(true);
      return true;
    },
    [
      tour,
      identity.isSuperAdmin,
      setVisibleSteps,
      setIndex,
      setRect,
      setPopStyle,
      setModal,
      setActive,
    ],
  );

  const start = useCallback(
    (target?: string) => {
      if (target && target !== page) return false;
      const activeElement = document.activeElement;
      openerRef.current =
        activeElement instanceof HTMLElement
          ? (activeElement
              .closest(".adm-popover")
              ?.querySelector<HTMLElement>("[data-popover-trigger]") ?? activeElement)
          : null;
      // The account menu closes in this event. Check suppression after that
      // render, rather than treating the initiating menu as an obstruction.
      if (replayFrame.current !== null) cancelAnimationFrame(replayFrame.current);
      replayFrame.current = requestAnimationFrame(() => {
        replayFrame.current = null;
        begin(true);
      });
      return true;
    },
    [begin, page],
  );

  useEffect(
    () => () => {
      if (replayFrame.current !== null) cancelAnimationFrame(replayFrame.current);
    },
    [],
  );

  useEffect(() => {
    const onPref = () => {
      const off = toursDisabled();
      if (off) {
        setActive(false);
        setRect(null);
      }
    };
    window.addEventListener("fte-admin-tours-pref", onPref);
    window.addEventListener("storage", onPref);
    return () => {
      window.removeEventListener("fte-admin-tours-pref", onPref);
      window.removeEventListener("storage", onPref);
    };
  }, []);

  useEffect(() => {
    if (!active || modal) return;
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && popRef.current?.contains(event.target)) return;
      close();
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissOutside, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissOutside, true);
    };
  }, [active, modal, close]);

  /* Keep the spotlight on the target while it moves. */
  useEffect(() => {
    if (!active || !tour) return;
    const update = () => {
      const step = visibleSteps[index];
      if (!step) {
        close();
        return;
      }
      const next = targetRect(step.target);
      if (!next && step.target) {
        const remaining = visibleSteps.slice(0, index).concat(visibleSteps.slice(index + 1));
        setVisibleSteps(remaining.length ? remaining : [fallback]);
        setIndex(Math.max(0, Math.min(index, remaining.length - 1)));
        return;
      }
      setRect(next);
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const popWidth = Math.min(320, vw - 32);
      const popHeight = Math.min(popRef.current?.offsetHeight ?? 220, vh - 32);
      if (!next) {
        setPopStyle({ top: (vh - popHeight) / 2, left: (vw - popWidth) / 2 });
        return;
      }
      const below = next.bottom + 8;
      const above = next.top - 8;
      const left = Math.max(16, Math.min(next.left, vw - popWidth - 16));
      const preferredTop = below + popHeight <= vh - 16 ? below : above - popHeight;
      setPopStyle({ top: Math.max(16, Math.min(preferredTop, vh - popHeight - 16)), left });
    };
    let frame: number | null = requestAnimationFrame(() => {
      frame = null;
      update();
    });
    const onScroll = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        update();
      });
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    const observer = new MutationObserver(onScroll);
    const host = popRef.current?.closest(".adm-tour")?.previousElementSibling;
    if (host)
      observer.observe(host, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "aria-hidden", "class", "style", "data-tour"],
      });
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [active, index, tour, visibleSteps, close]);

  const positioned = popStyle !== null;
  useEffect(() => {
    if (active && modal && positioned) popRef.current?.focus({ preventScroll: true });
  }, [active, modal, index, positioned]);

  useEffect(() => {
    if (!active || !modal) return;
    const rail = popRef.current
      ?.closest(".admin-shell")
      ?.querySelector<HTMLElement>(".admin-sidebar");
    if (!rail) return;
    const wasInert = rail.inert;
    rail.inert = true;
    return () => {
      rail.inert = wasInert;
    };
  }, [active, modal]);

  const value = useMemo(() => ({ start, available: !!tour }), [start, tour]);

  const step = visibleSteps[index];
  const total = visibleSteps.length;

  const pad = 8;
  const top = rect ? Math.max(rect.top - pad, 0) : 0;
  const left = rect ? Math.max(rect.left - pad, 0) : 0;
  const width = rect ? rect.width + pad * 2 : 0;
  const height = rect ? rect.height + pad * 2 : 0;
  const vw = typeof window === "undefined" ? 0 : window.innerWidth;

  return (
    <TourContext.Provider value={value}>
      <div className="admin-tour-host" inert={(active && modal) || undefined}>
        {children}
      </div>
      {active && step ? (
        <div className="adm-tour" role="dialog" aria-modal={modal} aria-label={`Tour: ${page}`}>
          <div
            className="adm-tour__mask"
            style={{ top: 0, left: 0, right: 0, height: top }}
            aria-hidden="true"
          />
          <div
            className="adm-tour__mask"
            style={{ top, left: 0, width: Math.max(left, 0), height }}
            aria-hidden="true"
          />
          <div
            className="adm-tour__mask"
            style={{ top, left: left + width, right: 0, height }}
            aria-hidden="true"
          />
          <div
            className="adm-tour__mask"
            style={{ top: top + height, left: 0, right: 0, bottom: 0 }}
            aria-hidden="true"
          />
          <div
            className="adm-tour__ring"
            hidden={!rect}
            style={{ top, left, width, height, maxWidth: vw ? vw - 1 : undefined }}
            aria-hidden="true"
          />
          <div
            ref={popRef}
            tabIndex={-1}
            className="adm-tour__pop"
            aria-live="polite"
            onKeyDown={(event) => {
              // Escape dismisses the tour from wherever focus is inside it.
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close();
                return;
              }
              if (event.key !== "Tab" || !modal) return;
              const focusable = Array.from(
                popRef.current?.querySelectorAll<HTMLElement>(
                  'button:not([disabled]), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
                ) ?? [],
              );
              if (focusable.length === 0) return;
              const first = focusable[0];
              const last = focusable[focusable.length - 1];
              const activeElement = document.activeElement;
              if (event.shiftKey && (activeElement === first || activeElement === popRef.current)) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
            style={
              popStyle
                ? {
                    top: popStyle.top,
                    left: popStyle.left,
                    right: "auto",
                    bottom: "auto",
                    width: 320,
                  }
                : { visibility: "hidden" }
            }
          >
            <div className="adm-tour__head">
              <p className="adm-tour__step">
                Step {index + 1} of {total}
              </p>
              <button
                type="button"
                className="adm-dialog__close"
                aria-label="Close"
                onClick={close}
              >
                <svg
                  viewBox="0 0 20 20"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <path d="m4 4 12 12M16 4 4 16" />
                </svg>
              </button>
            </div>
            <h2 className="adm-tour__title">{step.title}</h2>
            <p className="adm-tour__body">{step.body}</p>
            <div className="adm-tour__actions">
              {index > 0 ? (
                <button
                  type="button"
                  className="adm-btn adm-btn--secondary"
                  onClick={() => {
                    const prev = visibleSteps[index - 1];
                    setIndex(index - 1);
                    if (prev) {
                      firstVisibleTarget(prev.target)?.scrollIntoView({
                        block: "center",
                        behavior: "instant",
                      });
                      setRect(targetRect(prev.target));
                    }
                  }}
                >
                  Back
                </button>
              ) : null}
              <span className="adm-tour__spacer" />
              {index < total - 1 ? (
                <button
                  type="button"
                  className="adm-btn adm-btn--primary"
                  onClick={() => {
                    const next = visibleSteps[index + 1];
                    setIndex(index + 1);
                    if (next) {
                      firstVisibleTarget(next.target)?.scrollIntoView({
                        block: "center",
                        behavior: "instant",
                      });
                      setRect(targetRect(next.target));
                    }
                  }}
                >
                  Next
                </button>
              ) : (
                <button type="button" className="adm-btn adm-btn--primary" onClick={close}>
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </TourContext.Provider>
  );
}
