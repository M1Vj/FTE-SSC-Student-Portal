"use client";

import { useState, useSyncExternalStore } from "react";

// The shell owns the one form. Only its fixed, non-personal status copy
// belongs on this page, including when we return after the toast is gone.
function subscribeToStatus(update: () => void) {
  window.addEventListener("feedback-status-change", update);
  return () => window.removeEventListener("feedback-status-change", update);
}

function readStatus() {
  return document.getElementById("feedbackStatus")?.textContent ?? "";
}

export function FeedbackDialogTrigger({ termQuery }: { termQuery: string }) {
  const [fabMissing, setFabMissing] = useState(false);
  const status = useSyncExternalStore(subscribeToStatus, readStatus, () => "");

  const openDialog = (event: React.MouseEvent<HTMLButtonElement>) => {
    const trigger = document.getElementById("feedback");
    if (trigger) {
      setFabMissing(false);
      event.currentTarget.focus({ preventScroll: true });
      trigger.click();
      return;
    }
    // Guard, never silent: when the global FAB is absent the page must say so
    // and offer the plain contact fallback below.
    setFabMissing(true);
  };

  return (
    <>
      <button
        type="button"
        className="public-information-action"
        data-testid="feedback-page-open-dialog"
        aria-haspopup="dialog"
        aria-controls="public-feedback-dialog"
        aria-describedby={status ? "feedback-page-status" : undefined}
        onClick={openDialog}
      >
        Share feedback <span aria-hidden="true">↗</span>
      </button>
      {status && (
        <p className="public-information-note" id="feedback-page-status">
          {status}
        </p>
      )}
      {fabMissing ? (
        <p
          className="public-information-note"
          data-testid="feedback-fab-missing-note"
          role="status"
        >
          The form is unavailable right now. Visit the{" "}
          <a href={`/contact${termQuery}`}>contact page</a> for other ways to reach the council.
        </p>
      ) : (
        <p className="public-information-note">
          Prefer another way to reach the council?{" "}
          <a data-feedback-contact="" href={`/contact${termQuery}`}>
            Contact
          </a>
        </p>
      )}
    </>
  );
}
