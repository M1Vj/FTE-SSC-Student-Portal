import "server-only";
import { eventAttendanceHref, loadStudentServices } from "@/domain/student-services";
import type { SiteSettings } from "@/domain/site-settings";
import { isOpen } from "@/domain/payments";
import { listPayables } from "@/server/payments/store";
import { listPublicAttendanceLinks } from "@/server/event-attendance/store";

export function studentServices(settings: SiteSettings, publicEventIds: readonly string[]) {
  return loadStudentServices(settings, publicEventIds, {
    payments: async () => (await listPayables()).some((payable) => isOpen(payable)),
    attendance: listPublicAttendanceLinks,
  });
}

export async function publicEventAttendance(publicEventId: string, enabled: boolean) {
  if (!enabled) return null;
  try {
    return eventAttendanceHref(await listPublicAttendanceLinks(), publicEventId, enabled);
  } catch {
    return null;
  }
}
