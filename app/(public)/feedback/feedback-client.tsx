"use client";

import { useState } from "react";

export function FeedbackDialogTrigger({ termQuery }: { termQuery: string }) {
  const [fabMissing, setFabMissing] = useState(false);

  const openDialog = () => {
    const trigger = document.getElementById("feedback");
    if (trigger) {
      setFabMissing(false);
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
        onClick={openDialog}
      >
        Share feedback <span aria-hidden="true">↗</span>
      </button>
      {fabMissing ? (
        <p
          className="public-information-note"
          data-testid="feedback-fab-missing-note"
          role="status"
        >
          The feedback dialog is unavailable right now. You can still reach the council through the
          plain <a href={`/contact${termQuery}`}>contact page</a>.
        </p>
      ) : null}
    </>
  );
}
