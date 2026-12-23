"use client";

export default function PaymentErrorPage({ retry }: { retry: () => void }) {
  return (
    <section className="pay-panel" role="alert">
      <h1>Payments could not load</h1>
      <p>Please try again or contact the council.</p>
      <button className="pay-button" type="button" onClick={() => retry()}>
        Try again
      </button>
    </section>
  );
}
