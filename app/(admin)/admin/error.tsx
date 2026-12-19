"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Button, ButtonLink } from "@/components/admin/ui";

const ACTIVE_DIALOG = "dialog[open], .adm-dialog[open]";
const ACTIVE_OVERLAY = `${ACTIVE_DIALOG}, .adm-popover__panel:not([inert]):not([aria-hidden=true])`;

const RECOVERY_NOTICE = "This page couldn’t load. Try again or use the recovery link.";

export default function AdminError({
  error,
  reset,
  retry,
}: {
  error: unknown;
  reset: () => void;
  retry?: () => void;
}) {
  const supportCode =
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string"
      ? error.digest
      : undefined;
  const pathname = usePathname();
  const onDashboard = pathname?.replace(/\/+$/, "") === "/admin";
  const heading = useRef<HTMLHeadingElement>(null);
  const retryPath = useRef<string | null>(null);
  const preservedFocusStatus = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const dialogOpen = document.querySelector(ACTIVE_DIALOG) !== null;
    const overlayOpen = document.querySelector(ACTIVE_OVERLAY) !== null;
    // Keep the live region mounted before writing its message, and avoid
    // repeating the heading on the ordinary path where it receives focus.
    if (preservedFocusStatus.current) {
      preservedFocusStatus.current.textContent = overlayOpen && !dialogOpen ? RECOVERY_NOTICE : "";
    }
    if (!overlayOpen) heading.current?.focus();
    if (!dialogOpen) return;

    // A native modal makes the background inert. Watch both close and removal:
    // a dialog detached by React cannot deliver its close event to the document.
    let frame: number | null = null;
    const observer = new MutationObserver(() => {
      if (frame !== null || document.querySelector(ACTIVE_DIALOG)) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        if (document.querySelector(ACTIVE_DIALOG)) return;
        if (preservedFocusStatus.current) {
          preservedFocusStatus.current.textContent = RECOVERY_NOTICE;
        }
        observer.disconnect();
      });
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  useEffect(() => {
    return () => {
      const attemptedPath = retryPath.current;
      if (attemptedPath === null) return;
      // Retry removes the focused button. Wait until the recovered content is
      // mounted, without stealing focus from navigation or another control.
      requestAnimationFrame(() => {
        if (
          window.location.pathname === attemptedPath &&
          document.activeElement === document.body &&
          !document.querySelector(`[data-admin-error-focus], ${ACTIVE_OVERLAY}`)
        ) {
          document.getElementById("admin-page-title")?.focus({ preventScroll: true });
        }
      });
    };
  }, []);

  return (
    <section className="admin-error-state" aria-labelledby="admin-error-title">
      <span className="admin-kit-sr-only" role="status" ref={preservedFocusStatus} />
      <h2 id="admin-error-title" ref={heading} tabIndex={-1} data-admin-error-focus="">
        This page couldn’t load
      </h2>
      <p>
        Try loading this page again. If it still doesn’t load, keep the support code if one is
        shown.
      </p>
      <p id="admin-reload-warning">Reloading may discard unsaved changes.</p>
      <div className="admin-error-actions">
        <Button
          type="button"
          variant="primary"
          onClick={() => {
            retryPath.current = window.location.pathname;
            // A server render failure needs fresh route data, not just a local reset.
            (retry ?? reset)();
          }}
        >
          Try again
        </Button>
        <Button
          type="button"
          variant="secondary"
          aria-describedby="admin-reload-warning"
          onClick={() => window.location.reload()}
        >
          Reload this page
        </Button>
        <ButtonLink variant="secondary" href={onDashboard ? "/" : "/admin"}>
          {onDashboard ? "Go to the public board" : "Back to dashboard"}
        </ButtonLink>
      </div>
      {supportCode && <small className="admin-error-digest">Support code: {supportCode}</small>}
    </section>
  );
}
