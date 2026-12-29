"use client";
import "../../../../styles/admin-clearance.css";
import "../../../../styles/clearance-print.css";
import { ClearanceOperatorSetup } from "./operator-setup";
import { InstalledClearanceDesk } from "./installed-desk";
import { InstalledClearancePrint } from "./installed-print";

const DEFAULT_CASE_ID = "00000000-0000-4000-8000-000000000001";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

/** Development-only E2E harness mounting the real clearance UI components. */
export function ClearanceHarness({
  mode,
  caseId,
  setupAvailable = false,
}: {
  mode: "setup" | "desk" | "print";
  caseId?: string;
  setupAvailable?: boolean;
}) {
  if (mode === "setup") {
    return (
      <ClearanceOperatorSetup deskAvailable deskHref="/admin/clearance?view=desk" canManageRoster />
    );
  }
  if (mode === "desk") {
    return <InstalledClearanceDesk setupAvailable={setupAvailable} />;
  }
  const resolvedCaseId = caseId && UUID.test(caseId) ? caseId : DEFAULT_CASE_ID;
  return <InstalledClearancePrint caseId={resolvedCaseId} afterCaseId={null} />;
}
