import { ButtonLink } from "@/components/admin/ui/buttons";
import "../../../../../styles/admin-clearance-setup.css";

export default function ClearanceSetupNotFound() {
  return (
    <section className="admin-error-state" aria-labelledby="clearance-setup-unavailable">
      <h2 id="clearance-setup-unavailable">Clearance setup unavailable</h2>
      <p>Ask your SSC system administrator to check access for this term.</p>
      <div className="admin-error-actions">
        <ButtonLink variant="primary" href="/admin/clearance">
          Back to Clearance
        </ButtonLink>
        <ButtonLink href="/admin/settings">Open Settings</ButtonLink>
        <ButtonLink href="/admin">Go to Dashboard</ButtonLink>
      </div>
    </section>
  );
}
