import "server-only";
import { eventAttendanceHref, loadStudentServices } from "@/domain/student-services";
import type { SiteSettings } from "@/domain/site-settings";
import { isOpen } from "@/domain/payments";
import { cachedPublicPayables } from "@/server/payments/public-cache";
import { cachedPublicAttendanceLinks } from "@/server/event-attendance/public-metadata";

export function studentServices(settings: SiteSettings, publicEventIds: readonly string[]) {
  return loadStudentServices(settings, publicEventIds, {
    payments: async () =>
      (await cachedPublicPayables()).filter((payable) => isOpen(payable)).length,
    attendance: cachedPublicAttendanceLinks,
  });
}

export async function publicEventAttendance(publicEventId: string, enabled: boolean) {
  if (!enabled) return null;
  try {
    return eventAttendanceHref(await cachedPublicAttendanceLinks(), publicEventId, enabled);
  } catch {
    return null;
  }
}
