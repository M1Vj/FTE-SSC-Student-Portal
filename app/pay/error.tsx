"use client";
export default function PaymentErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="pay-panel">
      <h1>Payments could not load</h1>
      <p>Please try again or contact the council.</p>
      <button className="pay-button" onClick={reset}>
        Try again
      </button>
    </section>
  );
}
