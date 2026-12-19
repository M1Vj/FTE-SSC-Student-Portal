import { requireAdminSection } from "@/server/admin/permissions";
import { getAdminStore } from "@/server/admin/get-store";
import { AttendanceUpgrade } from "@/components/admin/event-attendance/attendance-upgrade";
import "../../../../../../styles/admin-event-attendance.css";
export default async function AttendanceUpgradePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  await requireAdminSection("event-attendance");
  const [{ code }, settings] = await Promise.all([params, getAdminStore().getAdminSettings()]);
  return <AttendanceUpgrade code={code} allowCorrections={settings.allowCorrections} />;
}
