import { notFound, redirect } from "next/navigation";
import { StudentRosterSection } from "@/components/admin/settings/student-roster-section";
import { getAdminAccess } from "@/server/admin/permissions";
import { getSettingsRosterAccess } from "@/server/admin/settings-roster-access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function StudentRosterPage() {
  const access = await getAdminAccess();
  if (access.isSuperAdmin || access.sections.includes("settings")) {
    redirect("/admin/settings?tab=roster");
  }
  const { props } = await getSettingsRosterAccess(access);
  if (!props.operatorAuthorized) notFound();
  return <StudentRosterSection {...props} />;
}
