"use client";

import {
  morphPublicDialog,
  disposePublicDialogMotion,
  usePublicPickerMotion,
} from "./morph-dialog";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from "react";
import { createFeedbackSubmissionState } from "./feedback-submission";
import { useToast } from "@/components/ui/toast";

const FEEDBACK_TYPES = ["Suggestion", "Concern", "Question", "Other"] as const;
type FeedbackType = (typeof FEEDBACK_TYPES)[number];
const MOBILE_SCROLL_HIDE_THRESHOLD = 80;
const MOBILE_REVEAL_UPWARD_PX = 16;

function isHashSectionSettled(): boolean {
  const rawHash = window.location.hash.slice(1);
  if (!rawHash) return false;
  const hashId =
    rawHash === "document-scope-projects" ||
    /^(?:records|reports|finance|receipts)(?:-|$)/u.test(rawHash)
      ? "documents"
      : rawHash;
  const target = document.getElementById(hashId);
  if (!target) return false;
  const top = target.getBoundingClientRect().top;
  return top >= -16 && top <= 128;
}

export function FeedbackDialog({ hideTrigger = false }: { hideTrigger?: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [type, setType] = useState<FeedbackType>("Suggestion");
  const [anonymous, setAnonymous] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // FOCUS-RESTORE: the dialog can be opened by programmatic invokers (footer
  // button, mobile-menu entry) that .click() the FAB without moving focus, so
  // remember the real invoker at open; triggerRef stays as the fallback.
  const openerRef = useRef<HTMLElement | null>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  usePublicPickerMotion(selectRef);
  const closingRef = useRef(false);
  // D-feedback-double guard: submits POST to /api/feedback. A rapid
  // double-click must not queue two requests / two toasts.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionStatus, setSubmissionStatus] = useState("");
  const submission = useRef(createFeedbackSubmissionState());
  const mountedRef = useRef(true);
  // Honeypot: bots fill it, people never see it. Wired as a real input so a
  // bot-filled value reaches the server branch that accepts without storing.
  const [website, setWebsite] = useState("");

  const openFeedback = () => {
    const invoker = document.activeElement;
    openerRef.current =
      invoker instanceof HTMLElement && invoker !== document.body ? invoker : null;
    closingRef.current = false;
    submission.current.viewChanged();
    setIsClosing(false);
    setOpen(true);
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.dataset.morph = "true";
      if (!dialog.open) dialog.showModal();
      morphPublicDialog(
        dialog,
        openerRef.current?.matches("button") ? openerRef.current : triggerRef.current,
        true,
        undefined,
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      );
    }
    requestAnimationFrame(() => {
      // Focus guard: after fallback selection verify the target is actually
      // visible (offsetParent), else focus the first focusable element so
      // keyboard users never land on a hidden node or <body>.
      const dialog = dialogRef.current;
      const select = selectRef.current;
      if (select && select.offsetParent !== null) {
        select.focus({ preventScroll: true });
        return;
      }
      dialog
        ?.querySelector<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )
        ?.focus({ preventScroll: true });
    });
  };

  const closeFeedback = (options: { restoreFocus?: boolean } = {}) => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open || closingRef.current) return;
    closingRef.current = true;
    submission.current.viewChanged();

    const restore = options.restoreFocus ?? true;
    const finishClose = () => {
      closingRef.current = false;
      if (dialog.open) {
        dialog.close();
      }
      setIsClosing(false);
      setOpen(false);
      if (restore) {
        const opener = openerRef.current;
        openerRef.current = null;
        if (opener?.isConnected === true && opener !== triggerRef.current) {
          opener.focus({ preventScroll: true });
        } else if (triggerRef.current) {
          triggerRef.current.focus({ preventScroll: true });
        }
      }
    };

    setIsClosing(true);
    morphPublicDialog(
      dialog,
      hideTrigger ? openerRef.current : triggerRef.current,
      false,
      finishClose,
    );
  };

  useEffect(() => {
    mountedRef.current = true;
    const dialog = dialogRef.current;
    return () => {
      mountedRef.current = false;
      if (dialog) disposePublicDialogMotion(dialog);
    };
  }, []);

  useEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    if (hideTrigger) {
      delete trigger.dataset.scrollHidden;
      return;
    }
    const mobile = window.matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)");
    let frame = 0;
    let previousY = Math.max(0, window.scrollY);
    let upwardTravel = 0;
    let cachedEndThreshold = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight - 2,
    );
    let hidden = trigger.dataset.scrollHidden === "true";
    let bodyResizeObserver: ResizeObserver | undefined;
    const setScrollHidden = (nextHidden: boolean) => {
      if (hidden === nextHidden) return;
      hidden = nextHidden;
      if (nextHidden) trigger.dataset.scrollHidden = "true";
      else delete trigger.dataset.scrollHidden;
    };
    const refreshEndThreshold = () => {
      cachedEndThreshold = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight - 2,
      );
    };
    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const atEnd = y >= cachedEndThreshold;
      if (!mobile.matches || atEnd || y <= MOBILE_SCROLL_HIDE_THRESHOLD) {
        upwardTravel = 0;
        setScrollHidden(false);
        previousY = y;
        return;
      }
      if (y > previousY) {
        upwardTravel = 0;
        setScrollHidden(true);
      } else {
        if (y < previousY) upwardTravel += previousY - y;
        if (window.location.hash && isHashSectionSettled()) {
          upwardTravel = 0;
          setScrollHidden(true);
        } else if (upwardTravel >= MOBILE_REVEAL_UPWARD_PX) {
          upwardTravel = 0;
          setScrollHidden(false);
        }
      }
      previousY = y;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const handleResize = () => {
      refreshEndThreshold();
      schedule();
    };
    const handleLanding = () => {
      refreshEndThreshold();
      upwardTravel = 0;
      schedule();
    };
    const disconnectResizeObserver = () => {
      bodyResizeObserver?.disconnect();
      bodyResizeObserver = undefined;
    };
    const syncMedia = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      previousY = Math.max(0, window.scrollY);
      upwardTravel = 0;
      if (mobile.matches) {
        refreshEndThreshold();
        if (typeof ResizeObserver !== "undefined" && document.body) {
          disconnectResizeObserver();
          bodyResizeObserver = new ResizeObserver(refreshEndThreshold);
          bodyResizeObserver.observe(document.body);
        }
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", handleResize, { passive: true });
        window.addEventListener("hashchange", handleLanding);
        window.addEventListener("popstate", handleLanding);
        window.addEventListener("public-section-landed", handleLanding);
        const atEnd = previousY >= cachedEndThreshold;
        setScrollHidden(previousY > MOBILE_SCROLL_HIDE_THRESHOLD && !atEnd);
      } else {
        disconnectResizeObserver();
        window.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", handleResize);
        window.removeEventListener("hashchange", handleLanding);
        window.removeEventListener("popstate", handleLanding);
        window.removeEventListener("public-section-landed", handleLanding);
        setScrollHidden(false);
      }
    };
    syncMedia();
    mobile.addEventListener("change", syncMedia);
    return () => {
      disconnectResizeObserver();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("hashchange", handleLanding);
      window.removeEventListener("popstate", handleLanding);
      window.removeEventListener("public-section-landed", handleLanding);
      mobile.removeEventListener("change", syncMedia);
      if (frame) cancelAnimationFrame(frame);
      delete trigger.dataset.scrollHidden;
    };
  }, [hideTrigger]);

  const handleAnonymousChange = (checked: boolean) => {
    setAnonymous(checked);
    if (checked) {
      setName("");
      setEmail("");
    }
  };

  const handleCancel = (e: SyntheticEvent<HTMLDialogElement, Event>) => {
    e.preventDefault();
    closeFeedback();
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      closeFeedback();
    }
  };

  const handleDialogKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeFeedback();
      return;
    }
    if (e.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (active === first || !dialog.contains(active))) {
      e.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The request guard survives closing and reopening the dialog.
    if (closingRef.current) return;
    const form = e.currentTarget;
    if (!form.reportValidity()) return;
    const request = submission.current.begin();
    if (!request) return;
    setIsSubmitting(true);
    setSubmissionStatus("");

    const finish = (outcome: "sent" | "rate-limited" | "unconfirmed") => {
      const success = outcome === "sent";
      const result = submission.current.settle(request, success);
      if (!result || !mountedRef.current) return;
      setIsSubmitting(false);
      if (!success) {
        setSubmissionStatus(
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
      if (result.closeDialog) {
        toast("Your feedback was sent to the council.");
        closeFeedback();
      } else {
        setSubmissionStatus(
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

  return (
    <>
      <button
        ref={triggerRef}
        id="feedback"
        data-id="feedbackFab"
        className="feedback-fab public-feedback-trigger"
        type="button"
        style={hideTrigger ? { display: "none" } : undefined}
        aria-haspopup="dialog"
        aria-controls="public-feedback-dialog"
        aria-expanded={open}
        aria-label="Suggestions & feedback"
        onClick={openFeedback}
      >
        <span className="feedback-fab-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" width="21" height="21" aria-hidden="true">
            <path
              d="M6.7 17.2 4 20v-4.2A7.2 7.2 0 0 1 2.8 12C2.8 7.6 6.9 4 12 4s9.2 3.6 9.2 8-4.1 8-9.2 8c-1.9 0-3.7-.5-5.3-1.4"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              className="feedback-fab-plus"
              d="M8 11.8h8M12 8v7.6"
              stroke="currentColor"
              strokeWidth="1.55"
              strokeLinecap="round"
            />
            <path
              className="feedback-fab-message"
              d="M8 10h8M8 14h5"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span className="feedback-fab-label public-feedback-trigger-label">
          Suggestions &amp; feedback
        </span>
      </button>

      <dialog
        ref={dialogRef}
        id="public-feedback-dialog"
        className={`feedback-dialog public-feedback-dialog${isClosing ? " is-closing" : ""}`}
        aria-modal="true"
        aria-labelledby="feedbackTitle"
        aria-describedby="feedbackDescription"
        onCancel={handleCancel}
        onKeyDown={handleDialogKeyDown}
        onClick={handleBackdropClick}
      >
        <form
          className={`feedback-form public-feedback-form${anonymous ? " is-anonymous" : ""}`}
          id="feedbackForm"
          onSubmit={handleSubmit}
          onChangeCapture={() => {
            submission.current.draftChanged();
            setSubmissionStatus("");
          }}
        >
          <header className="feedback-head" role="presentation">
            <div>
              <h2 id="feedbackTitle">Suggestions &amp; feedback</h2>
              <p id="feedbackDescription" className="feedback-description">
                Sent privately to the student council.
              </p>
            </div>
            <button
              className="feedback-close public-dialog-close"
              id="feedbackClose"
              type="button"
              aria-label="Close"
              onClick={() => closeFeedback()}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                <path
                  d="m6 6 12 12M18 6 6 18"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </header>

          <div className="feedback-body">
            <fieldset className="feedback-type">
              <legend>Feedback type</legend>
              <div className="feedback-select-wrap">
                <select
                  ref={selectRef}
                  className="feedback-select"
                  id="feedbackType"
                  aria-label="Feedback type"
                  name="type"
                  value={type}
                  onChange={(e) => setType(e.target.value as FeedbackType)}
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
                  checked={anonymous}
                  onChange={(e) => handleAnonymousChange(e.target.checked)}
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
                      value={name}
                      disabled={anonymous}
                      onChange={(e) => setName(e.target.value)}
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
                      value={email}
                      disabled={anonymous}
                      onChange={(e) => setEmail(e.target.value)}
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
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>
          </div>

          {/* Honeypot: invisible to people, catches bots. No layout effect. */}
          <input
            type="text"
            name="website"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            style={{ display: "none" }}
          />
          <div className="feedback-actions">
            <button
              className="public-feedback-cancel"
              type="button"
              onClick={() => closeFeedback()}
            >
              Cancel
            </button>
            <button
              className="feedback-submit public-feedback-submit"
              type="submit"
              disabled={isSubmitting || isClosing}
              aria-disabled={isSubmitting || isClosing}
            >
              {isSubmitting ? "Sending…" : "Send feedback"}
            </button>
          </div>
          <p role="status" aria-live="polite" aria-atomic="true">
            {submissionStatus}
          </p>
        </form>
      </dialog>
    </>
  );
}
