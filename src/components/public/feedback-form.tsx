"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { createFeedbackSubmissionState } from "./feedback-submission";

const FEEDBACK_TYPES = ["Suggestion", "Concern", "Question", "Other"] as const;
type FeedbackType = (typeof FEEDBACK_TYPES)[number];

/**
 * One feedback draft and its request, shared by the dialog and the Feedback
 * page. `onSent` runs when the message that was sent is still the one on
 * screen; without it the form says so in place.
 */
export function useFeedbackDraft({
  onSent,
  isBlocked,
}: {
  onSent?: () => void;
  isBlocked?: () => boolean;
} = {}) {
  const [type, setType] = useState<FeedbackType>("Suggestion");
  const [anonymous, setAnonymous] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  // Honeypot: bots fill it, people never see it. Wired as a real input so a
  // bot-filled value reaches the server branch that accepts without storing.
  const [website, setWebsite] = useState("");
  // D-feedback-double guard: submits POST to /api/feedback. A rapid
  // double-click must not queue two requests / two toasts.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState("");
  const submission = useRef(createFeedbackSubmissionState());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBlocked?.()) return;
    if (!e.currentTarget.reportValidity()) return;
    const request = submission.current.begin();
    if (!request) return;
    setIsSubmitting(true);
    setStatus("");

    const finish = (outcome: "sent" | "rate-limited" | "unconfirmed") => {
      const success = outcome === "sent";
      const result = submission.current.settle(request, success);
      if (!result || !mountedRef.current) return;
      setIsSubmitting(false);
      if (!success) {
        setStatus(
          outcome === "rate-limited"
            ? "Too many attempts. Wait a minute before trying again. Your draft is still here."
            : "We couldn't confirm your message was sent. Your draft is still here.",
        );
        return;
      }
      if (result.resetDraft) {
        setType("Suggestion");
        setAnonymous(false);
        setName("");
        setEmail("");
        setMessage("");
      }
      if (result.closeDialog && onSent) {
        onSent();
      } else {
        setStatus(
          result.resetDraft
            ? "Your feedback was sent to the council."
            : "Your earlier feedback was sent to the council. This edited draft has not been sent.",
        );
      }
    };

    const payload = {
      name: anonymous ? "" : name,
      email: anonymous ? "" : email,
      topic: type,
      message,
      website,
    };

    void (async () => {
      try {
        const response = await fetch("/api/feedback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        finish(response.ok ? "sent" : response.status === 429 ? "rate-limited" : "unconfirmed");
      } catch {
        finish("unconfirmed");
      }
    })();
  };

  return {
    type,
    setType,
    anonymous,
    setAnonymous: (checked: boolean) => {
      setAnonymous(checked);
      if (checked) {
        setName("");
        setEmail("");
      }
    },
    name,
    setName,
    email,
    setEmail,
    message,
    setMessage,
    website,
    setWebsite,
    isSubmitting,
    status,
    handleSubmit,
    /** The person edited the form, so an older result no longer describes it. */
    draftChanged: () => {
      submission.current.draftChanged();
      setStatus("");
    },
    /** The dialog was opened or closed. */
    viewChanged: () => submission.current.viewChanged(),
  };
}

export type FeedbackDraft = ReturnType<typeof useFeedbackDraft>;

export function FeedbackFields({
  draft,
  typeRef,
}: {
  draft: FeedbackDraft;
  typeRef: RefObject<HTMLSelectElement | null>;
}) {
  return (
    <>
      <div className="feedback-body">
        <fieldset className="feedback-type">
          <legend>Feedback type</legend>
          <div className="feedback-select-wrap">
            <select
              ref={typeRef}
              className="feedback-select"
              id="feedbackType"
              aria-label="Feedback type"
              name="type"
              value={draft.type}
              onChange={(e) => draft.setType(e.target.value as FeedbackType)}
            >
              {FEEDBACK_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </fieldset>

        <label className="anonymous-row">
          <span className="anonymous-copy">
            <strong>Submit anonymously</strong>
          </span>
          <span className="anon-switch">
            <input
              id="anonymousFeedback"
              type="checkbox"
              aria-label="Submit anonymously"
              checked={draft.anonymous}
              onChange={(e) => draft.setAnonymous(e.target.checked)}
            />
            <span className="anon-switch-track" aria-hidden="true" />
          </span>
        </label>

        <div className="identity-collapse" id="identityCollapse">
          <div>
            <div className="identity-grid">
              <label className="feedback-field">
                <span>
                  Name <small>(optional)</small>
                </span>
                <input
                  className="feedback-input"
                  id="feedbackName"
                  name="name"
                  autoComplete="name"
                  placeholder="Your name"
                  value={draft.name}
                  disabled={draft.anonymous}
                  onChange={(e) => draft.setName(e.target.value)}
                />
              </label>
              <label className="feedback-field">
                <span>
                  Email <small>(optional)</small>
                </span>
                <input
                  className="feedback-input"
                  id="feedbackEmail"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={draft.email}
                  disabled={draft.anonymous}
                  onChange={(e) => draft.setEmail(e.target.value)}
                />
              </label>
            </div>
          </div>
        </div>

        <label className="feedback-field">
          <span>Message</span>
          <textarea
            className="feedback-textarea"
            id="feedbackMessage"
            name="message"
            required
            placeholder="What should the council improve?"
            value={draft.message}
            onChange={(e) => draft.setMessage(e.target.value)}
          />
        </label>
      </div>

      {/* Honeypot: invisible to people, catches bots. No layout effect. */}
      <input
        type="text"
        name="website"
        value={draft.website}
        onChange={(e) => draft.setWebsite(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        style={{ display: "none" }}
      />
    </>
  );
}
