"use client";

import Link from "next/link";

/** No fixture records or claim that the council has not published its records. */
export function PublicDataUnavailable() {
  return (
    <div className="public-information-page">
      <div className="public-information-hero" role="status">
        <h1>Public records are temporarily unavailable.</h1>
        <p>Reload this page or ask the council for help.</p>
      </div>
      {/* An empty URL requests this path and query again, even before hydration. */}
      <a
        className="ds-button ds-button--quiet"
        href=""
        onClick={(event) => {
          if (
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          // A reload also keeps the section fragment, which the server never receives.
          window.location.reload();
        }}
      >
        Try again
      </a>
      <p className="public-information-note">
        <Link href="/contact">Contact the council</Link>
      </p>
    </div>
  );
}
