import { ButtonLink } from "@/components/admin/ui";
import { PageTitle } from "@/components/admin/ui/page-title";

export default function AdminNotFound() {
  return (
    <section className="admin-error-state" aria-labelledby="admin-not-found-title">
      <PageTitle title="Page not found" />
      <h2 id="admin-not-found-title">This admin page isn’t here</h2>
      <div className="admin-error-actions">
        <ButtonLink variant="primary" href="/admin">
          Go to Dashboard
        </ButtonLink>
      </div>
    </section>
  );
}
