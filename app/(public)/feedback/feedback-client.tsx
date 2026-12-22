"use client";

import { useRef } from "react";
import { FeedbackFields, useFeedbackDraft } from "@/components/public/feedback-form";
import { usePublicPickerMotion } from "@/components/public/morph-dialog";

/** The same form as the feedback dialog, set directly on the page. */
export function FeedbackPageForm() {
  const draft = useFeedbackDraft();
  const typeRef = useRef<HTMLSelectElement>(null);
  usePublicPickerMotion(typeRef);

  return (
    <form
      className={`feedback-form feedback-page-form${draft.anonymous ? " is-anonymous" : ""}`}
      id="feedbackForm"
      aria-labelledby="feedbackTitle"
      onSubmit={draft.handleSubmit}
      onChangeCapture={draft.draftChanged}
    >
      <FeedbackFields draft={draft} typeRef={typeRef} />
      <div className="feedback-actions">
        <button
          className="feedback-submit"
          type="submit"
          disabled={draft.isSubmitting}
          aria-disabled={draft.isSubmitting}
        >
          {draft.isSubmitting ? "Sending…" : "Send feedback"}
        </button>
        <p className="feedback-page-status" role="status" aria-live="polite" aria-atomic="true">
          {draft.status}
        </p>
      </div>
    </form>
  );
}
