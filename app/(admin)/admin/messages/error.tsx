"use client";

import { Button, ButtonLink } from "@/components/admin/ui";
import { PageTitle } from "@/components/admin/ui/page-title";

export default function AdminMessagesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="admin-error-state" role="alert" aria-labelledby="messages-error-title">
      <PageTitle title="Something went wrong" />
      <span className="admin-error-label">Messages</span>
      <h2 id="messages-error-title">Messages could not load</h2>
      <p>Your filter selection is unaffected. Try again or return to the dashboard.</p>
      <div className="admin-error-actions">
        <Button variant="primary" onClick={reset}>
          Try again
        </Button>
        <ButtonLink variant="secondary" href="/admin">
          Back to dashboard
        </ButtonLink>
      </div>
      {error.digest && <small className="admin-error-digest">Support code: {error.digest}</small>}
    </section>
  );
}
