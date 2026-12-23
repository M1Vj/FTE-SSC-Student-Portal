"use client";

export default function AttendanceErrorPage({ retry }: { retry: () => void }) {
  return (
    <section className="ea-public" role="alert">
      <h1>Attendance could not load</h1>
      <p>Please try again or ask an officer for help.</p>
      <button type="button" onClick={() => retry()}>
        Try again
      </button>
    </section>
  );
}
