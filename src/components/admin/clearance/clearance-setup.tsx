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
  canManageAccounts = false,
}: {
  setupAvailable?: boolean;
  deskAvailable?: boolean;
  canSign?: boolean;
  canManageAccounts?: boolean;
}) {
  usePageTitle({ title: "Clearance" });
  if (!setupAvailable) {
    const showDesk = deskAvailable && canSign;
    return (
      <Card
        title={showDesk ? "Signing desk" : "Clearance setup"}
        className="clearance-disconnected"
      >
        <div className="clearance-operator-setup">
          <p role="status">
            {showDesk
              ? "You can review students and sign at the desk. Checklist setup is unavailable."
              : "Clearance setup is unavailable. Ask your SSC system administrator to check access."}
          </p>
          <nav aria-label="Clearance navigation" className="clearance-operator-setup__nav">
            {showDesk && (
              <ButtonLink variant="primary" href="/admin/clearance?view=desk">
                Open signing desk
              </ButtonLink>
            )}
            {canManageAccounts ? (
              <>
                <ButtonLink variant={showDesk ? "secondary" : "primary"} href="/admin/settings">
                  Open Settings
                </ButtonLink>
                <ButtonLink variant="ghost" href="/admin/settings?tab=accounts">
                  Officer accounts
                </ButtonLink>
              </>
            ) : (
              <ButtonLink href="/admin">Go to Dashboard</ButtonLink>
            )}
          </nav>
        </div>
      </Card>
    );
  }
  return (
    <div className="clearance-overview">
      <p className="clearance-overview__lead">
        Set up the checklist once per term. A student is cleared when all requirements are met and
        every required officer has signed off.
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
              <ButtonLink href="/admin/roster">Manage student roster</ButtonLink>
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
