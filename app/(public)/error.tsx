"use client";

import { useEffect, useRef } from "react";

export default function PublicError({
  reset,
  retry,
}: {
  error: unknown;
  reset: () => void;
  retry?: () => void;
}) {
  const retryUrl = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      const attemptedUrl = retryUrl.current;
      if (!attemptedUrl) return;
      // Recovery removes the focused Retry button. Restore focus to the
      // public shell's persistent main only if nothing else received it.
      requestAnimationFrame(() => {
        if (
          window.location.href === attemptedUrl &&
          document.activeElement === document.body &&
          !document.querySelector("[data-public-error], dialog[open]")
        ) {
          document.getElementById("main-content")?.focus({ preventScroll: true });
        }
      });
    };
  }, []);

  function handleRetry() {
    retryUrl.current = window.location.href;
    (retry ?? reset)();
  }

  return (
    <div className="main-content" role="alert" data-public-error="">
      <p className="eyebrow">Error</p>
      <h1>The record could not load.</h1>
      <p className="page-summary">Please try again.</p>
      <button className="button button-primary" type="button" onClick={handleRetry}>
        Try again
      </button>
    </div>
  );
}
