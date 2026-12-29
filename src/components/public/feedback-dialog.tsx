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
import {
  createFeedbackSubmissionState,
  feedbackIssue,
  feedbackOutcome,
  feedbackRateNotice,
} from "./feedback-submission";
import { useToast } from "@/components/ui/toast";

const FEEDBACK_TYPES = ["Suggestion", "Concern", "Question", "Other"] as const;
type FeedbackType = (typeof FEEDBACK_TYPES)[number];
const MOBILE_SCROLL_HIDE_THRESHOLD = 80;
const MOBILE_REVEAL_UPWARD_PX = 16;
const SENT_NOTICE = "Your feedback was sent to the council.";

// Reuse the published term resolved by the page or the public footer.
// Never copy the rest of the URL, which can include private parameters.
function feedbackContactHref() {
  const contact =
    document.querySelector<HTMLAnchorElement>("a[data-feedback-contact]") ??
    document.querySelector<HTMLAnchorElement>('footer a[href^="/contact"]');
  const terms = new URLSearchParams(contact?.search ?? window.location.search).getAll("term");
  return terms.length === 1 && terms[0]
    ? `/contact?term=${encodeURIComponent(terms[0])}`
    : "/contact";
}

function useFeedbackExitGuard(active: boolean, pending: boolean) {
  useEffect(() => {
    if (!active) return;
    let approvedClick: number | undefined;
    const canLeave = () =>
      window.confirm(
        pending
          ? "Feedback is still sending. Leaving may prevent you from seeing the delivery result. Leave anyway?"
          : "Your feedback draft may be lost if you leave this page. Leave anyway?",
      );
    const warnOnExit = (event: BeforeUnloadEvent) => {
      // A plain link can also unload the document in this same turn.
      if (approvedClick !== undefined) return;
      event.preventDefault();
      event.returnValue = true;
    };
    // Next links can replace the page without a beforeunload event.
    const guardLink = (event: globalThis.MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof window.Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !link ||
        link.hasAttribute("download") ||
        (link.target && link.target !== "_self") ||
        link.origin !== window.location.origin ||
        link.pathname.startsWith("/api/") ||
        (link.pathname === window.location.pathname && link.search === window.location.search)
      )
        return;
      if (!canLeave()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else {
        approvedClick = window.setTimeout(() => {
          approvedClick = undefined;
        }, 0);
      }
    };
    const guardHistory = (event: NavigateEvent) => {
      if (
        event.navigationType === "traverse" &&
        event.destination.sameDocument &&
        event.cancelable &&
        !event.hashChange &&
        !event.defaultPrevented &&
        !canLeave()
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warnOnExit);
    window.addEventListener("click", guardLink, true);
    window.navigation?.addEventListener("navigate", guardHistory);
    return () => {
      window.clearTimeout(approvedClick);
      window.removeEventListener("beforeunload", warnOnExit);
      window.removeEventListener("click", guardLink, true);
      window.navigation?.removeEventListener("navigate", guardHistory);
    };
  }, [active, pending]);
}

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
  const [notice, setNotice] = useState<string | { text: string; seconds: number }>("");
  const submissionStatus = typeof notice === "string" ? notice : notice.text;
  const [contactHref, setContactHref] = useState("/contact");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const focusFailure = useRef(false);
  const submission = useRef(createFeedbackSubmissionState());
  const mountedRef = useRef(true);
  // Honeypot: bots fill it, people never see it. Wired as a real input so a
  // bot-filled value reaches the server branch that accepts without storing.
  const [website, setWebsite] = useState("");
  const hasDraft = Boolean(name || email || message || isSubmitting || unconfirmed);
  useFeedbackExitGuard(hasDraft, isSubmitting);

  useEffect(() => {
    if (typeof notice === "string") return;
    const timer = window.setTimeout(() => {
      const expired = unconfirmed
        ? "The wait is over. Your earlier message may have arrived. Check with the council before sending again."
        : "You can try sending again now. Your draft is still here.";
      setNotice((current) => (current === notice ? expired : current));
    }, notice.seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [notice, unconfirmed]);

  useEffect(() => {
    window.dispatchEvent(new window.Event("feedback-status-change"));
  }, [submissionStatus]);

  useEffect(() => {
    if (!focusFailure.current || isSubmitting) return;
    focusFailure.current = false;
    if (!dialogRef.current?.open || closingRef.current) return;
    statusRef.current?.focus();
  }, [isSubmitting, submissionStatus]);

  const openFeedback = () => {
    setContactHref(feedbackContactHref());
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
      if (!dialog?.open || closingRef.current) return;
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
    if (closingRef.current || isSubmitting) return;
    const form = e.currentTarget;
    if (!form.reportValidity()) return;
    const issue = feedbackIssue(anonymous ? "" : name, anonymous ? "" : email, message);
    if (issue) {
      setNotice(issue.text);
      form.querySelector<HTMLElement>(`[name="${issue.field}"]`)?.focus();
      return;
    }
    const request = submission.current.begin();
    if (!request) return;
    setIsSubmitting(true);
    setNotice("Sending… Closing this form won’t cancel delivery. Edits stay in this draft.");

    const finish = (
      outcome: Awaited<ReturnType<typeof feedbackOutcome>>,
      retryAfter: string | null = null,
    ) => {
      const success = outcome === "sent";
      const result = submission.current.settle(request, success);
      if (!result || !mountedRef.current) return;
      setIsSubmitting(false);
      const hidden = closingRef.current || !dialogRef.current?.open;
      if (!success) {
        // Disabling Send can drop keyboard focus onto the document. Leave anyone
        // who has already moved to edit their draft in the field they chose.
        const active = document.activeElement;
        focusFailure.current =
          !hidden &&
          (active === document.body ||
            active === dialogRef.current ||
            active === form.querySelector('[type="submit"]'));
        const uncertain = outcome === "unconfirmed" || outcome === "unavailable";
        if (uncertain) setUnconfirmed(true);
        if (hidden) {
          toast(
            uncertain || unconfirmed
              ? "We couldn’t confirm delivery. Reopen feedback to review your draft."
              : "Feedback wasn’t sent. Reopen the form to review your draft.",
          );
        }
        setNotice(
          outcome === "rate-limited"
            ? feedbackRateNotice(retryAfter)
            : outcome === "invalid"
              ? "The form wasn’t accepted. Check your entries. Your draft is still here."
              : outcome === "unavailable"
                ? "The feedback service is unavailable. We couldn't confirm delivery. Your draft is still here."
                : "We couldn't confirm delivery. Your draft is still here. Check with the council before sending again.",
        );
        return;
      }
      setUnconfirmed(false);
      const receipt = result.resetDraft
        ? SENT_NOTICE
        : "Your earlier feedback was sent to the council. This edited draft has not been sent.";
      setNotice(receipt);
      if (result.resetDraft) {
        setType("Suggestion");
        setAnonymous(false);
        setName("");
        setEmail("");
        setMessage("");
      }
      if (result.closeDialog || hidden) {
        toast(receipt);
      }
      if (result.closeDialog) closeFeedback();
    };

    const payload = {
      name: anonymous ? "" : name.trim(),
      email: anonymous ? "" : email.trim(),
      topic: type,
      message: message.trim(),
      website,
    };

    void (async () => {
      try {
        const response = await fetch("/api/feedback", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(30_000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        finish(await feedbackOutcome(response), response.headers.get("Retry-After"));
      } catch {
        finish("unconfirmed");
      }
    })();
  };

  const contactLink = (
    <a href={contactHref} target="_blank" rel="noopener noreferrer">
      Contact the council (opens in a new tab)
    </a>
  );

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
        aria-describedby={submissionStatus ? "feedbackStatus" : undefined}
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
          {submissionStatus === SENT_NOTICE ? " · Sent" : isSubmitting ? " · Sending…" : null}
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
            if (!isSubmitting && typeof notice === "string") setNotice("");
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
                  aria-describedby={submissionStatus ? "feedbackStatus" : undefined}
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
                <span id="anonymousHelp">
                  This clears your name and email, so the council can’t reply by email. Omit
                  identifying details from your message.
                </span>
              </span>
              <span className="anon-switch">
                <input
                  id="anonymousFeedback"
                  type="checkbox"
                  aria-label="Submit anonymously"
                  aria-describedby="anonymousHelp"
                  checked={anonymous}
                  onChange={(e) => handleAnonymousChange(e.target.checked)}
                />
                <span className="anon-switch-track" aria-hidden="true" />
              </span>
            </label>

            <div className="identity-collapse" id="identityCollapse" aria-hidden={anonymous}>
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
                    <span id="feedbackEmailLabel">
                      Email <small>(optional)</small>
                    </span>
                    <input
                      className="feedback-input"
                      id="feedbackEmail"
                      name="email"
                      aria-labelledby="feedbackEmailLabel"
                      aria-describedby="feedbackEmailHelp"
                      type="email"
                      autoComplete="email"
                      placeholder="name@example.com"
                      value={email}
                      disabled={anonymous}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                    <small id="feedbackEmailHelp">Include an email if you’d like a reply.</small>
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
                placeholder="What would you like the council to know?"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>
            {!unconfirmed && <p className="feedback-field">{contactLink}</p>}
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
          <p
            ref={statusRef}
            id="feedbackStatus"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            tabIndex={-1}
          >
            {submissionStatus}
          </p>
          <div className="feedback-actions">
            {unconfirmed && (
              <p id="feedbackRetry">
                Your message may have arrived. Sending again could create a duplicate. {contactLink}
              </p>
            )}
            <button
              className="public-feedback-cancel"
              type="button"
              onClick={() => closeFeedback()}
            >
              {hasDraft ? "Close form" : "Cancel"}
            </button>
            <button
              className="feedback-submit public-feedback-submit"
              type="submit"
              aria-describedby={unconfirmed ? "feedbackRetry" : undefined}
              disabled={isSubmitting || isClosing}
              aria-disabled={isSubmitting || isClosing}
            >
              {isSubmitting ? "Sending…" : unconfirmed ? "Send again" : "Send feedback"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
