"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useToast as useSharedToast } from "../../ui/toast";

export type ToastTone = "default" | "success" | "warning" | "danger";
export type ToastAction = { label: string; onAction: () => void };
export type ToastOptions = { tone?: ToastTone; durationMs?: number; action?: ToastAction };
export type ToastNotice = {
  id: number;
  message: string;
  tone: ToastTone;
  durationMs: number;
  action?: ToastAction;
};
export type ToastFunction = (message: string, options?: ToastOptions) => void;

type ToastTimer = {
  handle: ReturnType<typeof setTimeout> | null;
  startedAt: number;
  remaining: number;
};
type PauseReason = "pointer" | "focus";
const ToastContext = createContext<ToastFunction | null>(null);
const noopToast: ToastFunction = () => undefined;

export function Toast({
  message,
  tone = "default",
  action,
  onDismiss,
}: {
  message: string;
  tone?: ToastTone;
  action?: ToastAction;
  onDismiss?: () => void;
}) {
  return (
    <div
      className={`admin-kit-toast admin-kit-toast--${tone}`}
      role={tone === "danger" ? "alert" : "status"}
      aria-live={tone === "danger" ? "assertive" : "polite"}
    >
      <span>{message}</span>
      {action ? (
        <button
          className="admin-kit-toast__action"
          type="button"
          onClick={() => {
            action.onAction();
            onDismiss?.();
          }}
        >
          {action.label}
        </button>
      ) : null}
      {onDismiss ? (
        <button
          className="admin-kit-toast__dismiss"
          type="button"
          aria-label="Dismiss notification"
          title="Dismiss notification"
          onClick={onDismiss}
        >
          <span aria-hidden="true">×</span>
        </button>
      ) : null}
    </div>
  );
}

export function ToastProvider({
  children,
  position = "bottom-right",
  label = "Notifications",
}: {
  children: ReactNode;
  position?: "top-right" | "bottom-right";
  label?: string;
}) {
  const [notices, setNotices] = useState<readonly ToastNotice[]>([]);
  const timersRef = useRef(new Map<number, ToastTimer>());
  const pauseReasonsRef = useRef(new Set<PauseReason>());
  const nextIdRef = useRef(0);
  const regionRef = useRef<HTMLDivElement>(null);

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer?.handle) clearTimeout(timer.handle);
    timersRef.current.delete(id);
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);

  const startTimer = useCallback(
    (id: number, remaining: number) => {
      const prior = timersRef.current.get(id);
      if (prior?.handle) clearTimeout(prior.handle);
      const handle = setTimeout(() => dismiss(id), Math.max(0, remaining));
      timersRef.current.set(id, { handle, startedAt: Date.now(), remaining });
    },
    [dismiss],
  );

  const notify = useCallback<ToastFunction>(
    (message, options) => {
      const id = ++nextIdRef.current;
      const durationMs = Math.max(1000, options?.durationMs ?? (options?.action ? 10000 : 5000));
      const notice: ToastNotice = {
        id,
        message,
        tone: options?.tone ?? "default",
        durationMs,
        ...(options?.action ? { action: options.action } : {}),
      };
      setNotices((current) => [...current, notice]);
      if (pauseReasonsRef.current.size > 0) {
        timersRef.current.set(id, { handle: null, startedAt: Date.now(), remaining: durationMs });
      } else {
        startTimer(id, durationMs);
      }
    },
    [startTimer],
  );

  const pauseTimer = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (!timer?.handle) return;
    clearTimeout(timer.handle);
    timersRef.current.set(id, {
      ...timer,
      handle: null,
      remaining: Math.max(0, timer.remaining - (Date.now() - timer.startedAt)),
    });
  }, []);

  const resumeTimer = useCallback(
    (id: number) => {
      const timer = timersRef.current.get(id);
      if (!timer || timer.handle) return;
      startTimer(id, timer.remaining);
    },
    [startTimer],
  );

  const updatePauseReason = useCallback(
    (reason: PauseReason, shouldPause: boolean) => {
      const wasPaused = pauseReasonsRef.current.size > 0;
      if (shouldPause) pauseReasonsRef.current.add(reason);
      else pauseReasonsRef.current.delete(reason);
      const isPaused = pauseReasonsRef.current.size > 0;
      if (!wasPaused && isPaused) {
        for (const id of timersRef.current.keys()) pauseTimer(id);
      } else if (wasPaused && !isPaused) {
        for (const id of timersRef.current.keys()) resumeTimer(id);
      }
    },
    [pauseTimer, resumeTimer],
  );

  const handlePointerEnter = useCallback(() => {
    if (window.matchMedia("(hover: hover)").matches) updatePauseReason("pointer", true);
  }, [updatePauseReason]);
  const handlePointerLeave = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (
        !(event.relatedTarget instanceof Node) ||
        !event.currentTarget.contains(event.relatedTarget)
      )
        updatePauseReason("pointer", false);
    },
    [updatePauseReason],
  );
  const handleFocus = useCallback(() => updatePauseReason("focus", true), [updatePauseReason]);
  const handleBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null))
        updatePauseReason("focus", false);
    },
    [updatePauseReason],
  );

  useEffect(
    () => () => {
      for (const timer of timersRef.current.values()) {
        if (timer.handle) clearTimeout(timer.handle);
      }
      timersRef.current.clear();
    },
    [],
  );

  useEffect(() => {
    const region = regionRef.current;
    if (!region) return;
    if (notices.length === 0 || position !== "bottom-right") {
      region.style.removeProperty("--adm-toast-clearance");
      return;
    }
    const shell = region.closest(".admin-shell");
    if (!shell) return;
    const bars = shell.querySelectorAll<HTMLElement>(
      ".admin-tabbar, .project-editor-savebar, .admin-kit-form-actions",
    );
    const measure = () => {
      let clearance = 0;
      const viewportHeight = window.innerHeight;
      for (const bar of bars) {
        if (getComputedStyle(bar).display === "none") continue;
        if (bar.matches(".admin-kit-form-actions:not(.is-dirty)")) continue;
        const rect = bar.getBoundingClientRect();
        if (rect.height > 0 && rect.bottom > viewportHeight / 2 && rect.top < viewportHeight) {
          clearance = Math.max(clearance, viewportHeight - rect.top);
        }
      }
      region.style.setProperty("--adm-toast-clearance", `${Math.ceil(clearance)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const bar of bars) observer.observe(bar);
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [notices.length, position]);

  const region = (
    <div
      ref={regionRef}
      className="admin-kit-toast-region"
      data-position={position}
      role="region"
      aria-label={label}
      onMouseEnter={handlePointerEnter}
      onMouseLeave={handlePointerLeave}
      onFocusCapture={handleFocus}
      onBlurCapture={handleBlur}
    >
      {notices.map((notice) => (
        <Toast
          key={notice.id}
          message={notice.message}
          tone={notice.tone}
          action={notice.action}
          onDismiss={() => dismiss(notice.id)}
        />
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={notify}>
      {children}
      {region}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastFunction {
  const kitToast = useContext(ToastContext);
  const sharedToast = useSharedToast();
  return kitToast ?? sharedToast ?? noopToast;
}
