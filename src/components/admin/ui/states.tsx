"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { EmptyState as SharedEmptyState } from "./core";

/** One polite live region for save results, counts and background updates. */
export function useAnnounce(): (message: string) => void {
  const id = useId().replaceAll(":", "");
  // Per-instance timer: every hook instance writes to its own live region,
  // so two near-simultaneous announcers never destroy each other's message.
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRef = useRef("");
  useEffect(() => {
    if (!document.getElementById(`adm-live-${id}`)) {
      const region = document.createElement("div");
      region.id = `adm-live-${id}`;
      region.className = "admin-kit-sr-only admin-kit-sr-only--global";
      region.setAttribute("role", "status");
      document.body.appendChild(region);
    }
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        // Flush the pending message synchronously so it is not lost.
        const region = document.getElementById(`adm-live-${id}`);
        if (region && latestRef.current) region.textContent = latestRef.current;
        timerRef.current = null;
      }
      const region = document.getElementById(`adm-live-${id}`);
      if (latestRef.current && region) {
        // Save results often unmount their form in the same event. Keep the
        // status long enough for assistive technology to observe the update.
        setTimeout(() => region.remove(), 5000);
      } else region?.remove();
    };
  }, [id]);
  return useCallback(
    (message: string) => {
      latestRef.current = message;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        const region = document.getElementById(`adm-live-${id}`);
        if (region) region.textContent = message;
      }, 60);
    },
    [id],
  );
}

export function LoadingRegion({
  label,
  message = "Loading…",
}: {
  label: string;
  message?: string;
}) {
  // Page content loads as a skeleton of the real layout (never a spinner).
  return (
    <div className="adm-state adm-state--loading" role="status" aria-label={label}>
      <span className="admin-kit-sr-only">{message}</span>
      <span aria-hidden="true" aria-busy="true" className="adm-loading-bars">
        <span className="admin-kit-skeleton" />
        <span className="admin-kit-skeleton" />
        <span className="admin-kit-skeleton" />
      </span>
    </div>
  );
}

export function RefreshingIndicator({ label = "Refreshing…" }: { label?: string }) {
  return (
    <span className="adm-refreshing" role="status">
      <span className="adm-state__spinner adm-state__spinner--small" aria-hidden="true" />
      {label}
    </span>
  );
}

export function EmptyState({
  variant,
  title,
  body,
  action,
  embedded = false,
  icon,
}: {
  variant: "true-empty" | "no-matches";
  title: string;
  body: string;
  action?: ReactNode;
  embedded?: boolean;
  /** 20px line icon rendered in the 40px primary-soft medallion. */
  icon?: ReactNode;
}) {
  return (
    <SharedEmptyState
      className="adm-empty"
      variant={variant}
      title={title}
      description={body}
      embedded={embedded}
      icon={icon}
    >
      {action}
    </SharedEmptyState>
  );
}

export function LoadError({ what, onRetry }: { what: string; onRetry?: () => void }) {
  return (
    <div className="adm-state adm-state--error" role="alert">
      <p className="adm-state__title">Could not load {what}</p>
      <p className="adm-state__body">Check your connection and try again. Nothing was lost.</p>
      {onRetry ? (
        <button type="button" className="adm-btn adm-btn--secondary" onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function AccessDenied({ action }: { action?: ReactNode }) {
  return (
    <div className="adm-state" role="status" aria-label="Access denied">
      <p className="adm-state__title">You do not have access to this section</p>
      <p className="adm-state__body">Ask a super admin for access to the sections you need.</p>
      {action}
    </div>
  );
}

export function ConflictNotice({ onReload }: { onReload: () => void }) {
  return (
    <div className="adm-state adm-state--warning" role="alert">
      <p className="adm-state__title">Someone else changed this first</p>
      <p className="adm-state__body">Reload to see their changes, then try yours again.</p>
      <button type="button" className="adm-btn adm-btn--secondary" onClick={onReload}>
        Reload
      </button>
    </div>
  );
}

export function PendingButton({
  pending,
  children,
  pendingLabel,
  tone = "primary",
  type = "button",
  className,
  disabled,
  onClick,
  "aria-describedby": describedBy,
  ...safeRest
}: {
  pending: boolean;
  children: ReactNode;
  pendingLabel: string;
  /** Visual tone; the pending contract (stable label, spinner, no dim) holds for both. */
  tone?: "primary" | "danger";
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  // v3 ART §4: the visible label stays so the accessible name never changes;
  // pending state is a spinner plus aria-busy, never dimming or a label swap.
  // Safety props apply AFTER the rest spread so callers cannot override them.
  const statusId = useId().replaceAll(":", "");
  return (
    <button
      {...safeRest}
      type={type}
      className={["adm-btn", tone === "danger" ? "adm-btn--danger" : "adm-btn--primary", className]
        .filter(Boolean)
        .join(" ")}
      disabled={disabled}
      aria-disabled={pending || disabled || undefined}
      onClick={(event) => {
        if (pending || disabled) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      aria-busy={pending || undefined}
      aria-describedby={pending ? (describedBy ?? `adm-pending-${statusId}`) : describedBy}
    >
      {pending ? <span className="adm-btn__spinner" aria-hidden="true" /> : null}
      <span>{children}</span>
      {pending && !describedBy ? (
        <span id={`adm-pending-${statusId}`} className="admin-kit-sr-only" aria-hidden="true">
          {pendingLabel}
        </span>
      ) : null}
    </button>
  );
}

export function ErrorSummaryHandle({
  errors,
  title,
  className = "adm-error-summary",
  headingId,
}: {
  errors: ReadonlyArray<{ id: string; message: string; label?: string }>;
  title?: string;
  className?: string;
  headingId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.length > 0) ref.current?.focus();
  }, [errors.length]);
  if (errors.length === 0) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className={className}
      aria-labelledby={title ? headingId : undefined}
    >
      {title ? (
        <h2 id={headingId}>{title}</h2>
      ) : (
        <p className="adm-error-summary__title">
          There {errors.length === 1 ? "is 1 problem" : `are ${errors.length} problems`} to fix
        </p>
      )}
      <ul>
        {errors.map((error, index) => (
          <li key={`${error.id}-${index}`}>
            <a
              href={`#${error.id}`}
              onClick={(event) => {
                const field = document.getElementById(error.id);
                if (!field) return;
                event.preventDefault();
                field.focus();
              }}
            >
              {error.label ?? error.message}
            </a>
            {error.label ? `: ${error.message}` : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function useErrorSummary() {
  const [errors, setErrors] = useState<ReadonlyArray<{ id: string; message: string }>>([]);
  return { errors, setErrors, ErrorSummary: <ErrorSummaryHandle errors={errors} /> };
}
