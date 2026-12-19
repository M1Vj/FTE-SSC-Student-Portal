"use client";

// Root decision (D5): KEEP /feedback as the consolidation point for suggestions
// & feedback instead of deleting it or bouncing to home content. Feedback entry
// is dialog-driven (the global #feedback FAB owns the form), so this route
// renders that same entry inline: one honest heading, a short prototype-only
// note, and an open-dialog CTA that clicks the global trigger. When the FAB
// is absent the CTA says so visibly and offers a plain <a> to /contact
// (term preserved) instead of failing silently. No network
// submit happens here; the dialog submit stays a local no-op (preventDefault +
// toast). Term query is preserved client-side for the back link.
import Link from "next/link";
import { useEffect, useState } from "react";

export default function FeedbackPage() {
  // Keep the initial back link identical on the server and client.
  const [termQuery, setTermQuery] = useState("");
  useEffect(() => {
    const term = new URLSearchParams(window.location.search).get("term");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- URL state is read after hydration.
    setTermQuery(term ? `?term=${encodeURIComponent(term)}` : "");
  }, []);

  const [fabMissing, setFabMissing] = useState(false);

  const openDialog = () => {
    const trigger = document.getElementById("feedback");
    if (trigger) {
      trigger.click();
      return;
    }
    // Guard, never silent: when the global FAB is absent the page must say so
    // and offer the plain contact fallback below.
    setFabMissing(true);
  };

  return (
    <div className="public-information-page">
      <Link className="event-back" href={`/${termQuery}`}>
        ← Student Portal
      </Link>
      <h1>Suggestions &amp; feedback</h1>
      <p>
        Share a suggestion, concern, or question about the Student Portal. Sent privately to the
        student council.
      </p>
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
      <p className="public-information-note">
        Prefer browsing first? <Link href={`/${termQuery}`}>Return to the Student Portal</Link>.
      </p>
    </div>
  );
}
