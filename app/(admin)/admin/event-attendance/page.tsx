import { requireAdminSection } from "@/server/admin/permissions";
import { EventAttendanceAdmin } from "@/components/admin/event-attendance/event-attendance-admin";
import { getAdminStore } from "@/server/admin/get-store";
import { DEFAULT_ATTENDANCE_PRIVACY_NOTICE } from "@/domain/event-attendance-privacy";
import "../../../../styles/admin-event-attendance.css";
export default async function EventAttendancePage() {
  await requireAdminSection("event-attendance");
  const store = getAdminStore();
  const [term, settings] = await Promise.all([store.getCurrentTerm(), store.getSiteSettings()]);
  const publicEvents = (await store.listPublicEvents(term.id)).map(({ id, title }) => ({
    id,
    title,
  }));
  return (
    <EventAttendanceAdmin
      publicEvents={publicEvents}
      defaultPrivacyNotice={settings.attendancePrivacyNotice ?? DEFAULT_ATTENDANCE_PRIVACY_NOTICE}
    />
  );
}
