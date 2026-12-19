"use client";
import "../../../../styles/admin-clearance-setup.css";
import { ButtonLink } from "../ui/buttons";
import { Card } from "../ui/core";
import { usePageTitle } from "../ui/page-title";

const SETUP_STEPS = [
  "Import the student roster",
  "Build the clearance checklist",
  "Approve it and make it live",
  "Create student clearance records",
] as const;

export function ClearanceSetup({
  setupAvailable = false,
  deskAvailable = false,
  canSign = false,
}: {
  setupAvailable?: boolean;
  deskAvailable?: boolean;
  canSign?: boolean;
}) {
  usePageTitle({ title: "Clearance" });
  if (!setupAvailable) {
    return (
      <Card title="Clearance setup" className="clearance-disconnected">
        <div className="clearance-operator-setup">
          <p role="status">
            Clearance isn’t set up for this term. Ask your SSC system administrator to enable it.
          </p>
          <nav aria-label="Clearance setup navigation" className="clearance-operator-setup__nav">
            <ButtonLink variant="primary" href="/admin/settings">
              Open Settings
            </ButtonLink>
            <ButtonLink variant="ghost" href="/admin/settings?tab=accounts">
              Officer accounts
            </ButtonLink>
          </nav>
        </div>
      </Card>
    );
  }
  return (
    <div className="clearance-overview">
      <p className="clearance-overview__lead">
        A student is cleared once every requirement on the checklist is met. Set it up once per
        term; officers review students and sign off from the desk once requirements are met.
      </p>
      <div className="clearance-overview__grid">
        <Card title="Set up this term" className="clearance-overview__card">
          <div className="clearance-operator-setup">
            <ol className="clearance-overview__steps">
              {SETUP_STEPS.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ol>
            <nav aria-label="Clearance setup navigation" className="clearance-operator-setup__nav">
              <ButtonLink variant="primary" href="/admin/clearance/setup">
                Set up clearance
              </ButtonLink>
              <ButtonLink href="/admin/settings/roster">Manage student roster</ButtonLink>
            </nav>
          </div>
        </Card>
        <Card title="Signing desk" className="clearance-overview__card">
          <div className="clearance-operator-setup">
            {!deskAvailable ? (
              <p className="clearance-operator-setup__hint">
                Officer signing desk is not active yet. Saving a draft will not release clearance.
              </p>
            ) : canSign ? (
              <>
                <p>Review students and sign off once their requirements are met.</p>
                <nav aria-label="Signing desk" className="clearance-operator-setup__nav">
                  <ButtonLink href="/admin/clearance?view=desk">Open signing desk</ButtonLink>
                </nav>
              </>
            ) : (
              <p>
                Officers review students and sign off from the desk once requirements are met.
                Settings → Officer accounts controls access.
              </p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
