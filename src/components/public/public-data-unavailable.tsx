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
      <button
        className="ds-button ds-button--quiet"
        type="button"
        onClick={() => window.location.reload()}
      >
        Try again
      </button>
      <p className="public-information-note">
        <Link href="/contact">Contact the council</Link>
      </p>
    </div>
  );
}
