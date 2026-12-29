import { notFound } from "next/navigation";
import { ClearanceHarness } from "@/components/admin/clearance/harness";
import { RosterHarness } from "@/components/admin/settings/roster/harness";
import { StudentRosterSection } from "@/components/admin/settings/student-roster-section";
import { KitShowcase } from "@/components/admin/ui/kit-showcase";
import { isCorrectionsE2ESandbox } from "@/server/admin/e2e-test-mode";
import { requireAdminSection } from "@/server/admin/permissions";

export default async function AdminUIKitPage({
  searchParams,
}: {
  searchParams?: Promise<{
    rosterHarness?: string;
    clearanceHarness?: string;
    caseId?: string;
    setupAvailable?: string;
    sample?: string;
    readOnly?: string;
    transport?: string;
  }>;
} = {}) {
  await requireAdminSection("dashboard");
  if (process.env.NODE_ENV === "production") notFound();

  const params = await searchParams;
  if (isCorrectionsE2ESandbox() && params?.rosterHarness === "1") {
    return (
      <div className="admin-kit-route">
        {params.transport === "http" || params.transport === "off" ? (
          <StudentRosterSection connected={params.transport === "http"} canManageAccounts />
        ) : (
          <RosterHarness
            count={params.sample === "5000" ? 5000 : params.sample === "empty" ? 0 : 240}
            readOnly={params.readOnly === "1"}
          />
        )}
      </div>
    );
  }
  if (
    isCorrectionsE2ESandbox() &&
    (params?.clearanceHarness === "setup" ||
      params?.clearanceHarness === "desk" ||
      params?.clearanceHarness === "print")
  ) {
    return (
      <div className="admin-kit-route">
        <ClearanceHarness
          mode={params.clearanceHarness}
          caseId={params.caseId}
          setupAvailable={params.setupAvailable === "1"}
        />
      </div>
    );
  }

  return (
    <div className="admin-kit-route">
      <KitShowcase />
    </div>
  );
}
