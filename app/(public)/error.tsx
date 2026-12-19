"use client";

export default function PublicError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="main-content" role="alert">
      <p className="eyebrow">Error</p>
      <h1>The record could not load.</h1>
      <p className="page-summary">Please try again.</p>
      <button className="button button-primary" type="button" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
