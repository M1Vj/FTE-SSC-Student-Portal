import { notFound } from "next/navigation";
import { StudentRosterSection } from "@/components/admin/settings/student-roster-section";
import { isCorrectionsE2ESandbox } from "@/server/admin/e2e-test-mode";
import { getAdminAccess } from "@/server/admin/permissions";
import { getRosterAccess } from "@/server/admin/settings-roster-access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function StudentRosterPage() {
  const { canView, props } = await getRosterAccess(await getAdminAccess());
  if (!canView) notFound();
  // The local sandbox has no roster database, so it opens the in-memory sample.
  if (process.env.NODE_ENV !== "production" && isCorrectionsE2ESandbox()) {
    const { RosterHarness } = await import("@/components/admin/settings/roster/harness");
    return <RosterHarness count={240} readOnly={false} />;
  }
  return <StudentRosterSection {...props} />;
}
