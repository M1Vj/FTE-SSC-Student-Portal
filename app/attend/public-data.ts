import "server-only";
import {
  attendanceActions,
  eventAttendanceHref,
  type ServiceAttendanceLink,
} from "@/domain/student-services";
import {
  cachedPublicAttendance,
  publicAttendance,
} from "@/server/event-attendance/public-metadata";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";

export async function loadAttendancePage(code: string, cached: boolean) {
  const [event, settings] = await Promise.all([
    cached ? cachedPublicAttendance(code) : publicAttendance(code),
    getRenderedSiteSettings(),
  ]);
  return event
    ? {
        event,
        initialTime: Date.now(),
        studentPlaceholders: settings.studentDetailPlaceholders,
      }
    : null;
}

export async function discoverAttendanceHref(
  links: readonly ServiceAttendanceLink[],
  publicEventId: string,
) {
  const now = Date.now();
  const registration = eventAttendanceHref(links, publicEventId, true, now);
  if (registration) return registration;

  const candidates = await Promise.all(
    links
      .filter((link) => link.publicEventId === publicEventId && link.status !== "draft")
      .map(async (link) => {
        const event = await cachedPublicAttendance(link.code).catch(() => null);
        return event ? { ...link, actions: attendanceActions(event, now) } : link;
      }),
  );
  return eventAttendanceHref(candidates, publicEventId, true, now);
}
