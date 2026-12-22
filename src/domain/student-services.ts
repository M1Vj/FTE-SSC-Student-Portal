import type { SiteSettings } from "./site-settings";
import { sessionOpen, type PublicAttendanceEvent } from "./event-attendance";
import { excuseDeadline } from "./event-excuses";

/** Server-side discovery metadata only. No student or registration information. */
export type ServiceAttendanceLink = {
  code: string;
  publicEventId: string | null;
  status: "draft" | "open" | "closed";
  registrationOpensAt?: string;
  registrationClosesAt?: string;
  sessionOpensAt?: string;
  sessionClosesAt?: string;
  actions?: ReturnType<typeof attendanceActions>;
};
export type StudentServicesState = {
  showPayments: boolean;
  showAttendance: boolean;
  paymentOpen: boolean;
  /** Collections taking payments now. Undefined when the store could not be read. */
  openPayments?: number;
  attendanceHref: string | null;
  /** Published events whose registration is open now. */
  openAttendance: number;
};
type Visibility = Pick<SiteSettings, "showPayments" | "showAttendance">;

function openRegistration(event: ServiceAttendanceLink, now: number) {
  return (
    event.status === "open" &&
    now >= Date.parse(event.registrationOpensAt ?? event.sessionOpensAt ?? "") &&
    now < Date.parse(event.registrationClosesAt ?? event.sessionClosesAt ?? "")
  );
}

export function attendanceActions(event: PublicAttendanceEvent, now: number) {
  const full = { ...event, roster: [] };
  const first = event.sessions[0];
  return {
    registration: openRegistration(
      {
        ...event,
        publicEventId: null,
        sessionOpensAt: first?.opensAt,
        sessionClosesAt: first?.closesAt,
      },
      now,
    ),
    pin: event.selfCheckIn === true && event.sessions.some((s) => sessionOpen(full, s, now)),
    excuse: event.status !== "draft" && now <= Date.parse(excuseDeadline(full)),
  };
}

export function eventAttendanceHref(
  events: readonly ServiceAttendanceLink[],
  publicEventId: string,
  enabled: boolean,
  now = Date.now(),
): string | null {
  if (!enabled) return null;
  const event = events.find(
    (event) =>
      event.publicEventId === publicEventId &&
      event.status !== "draft" &&
      (event.actions
        ? event.actions.registration || event.actions.pin || event.actions.excuse
        : openRegistration(event, now)),
  );
  return event ? `/attend/${event.code}` : null;
}

export async function loadStudentServices(
  settings: Visibility,
  publicEventIds: readonly string[],
  stores: {
    payments: () => Promise<number>;
    attendance: () => Promise<readonly ServiceAttendanceLink[]>;
  },
  now = Date.now(),
): Promise<StudentServicesState> {
  const [openPayments, events] = await Promise.all([
    settings.showPayments ? stores.payments().catch(() => undefined) : undefined,
    settings.showAttendance ? stores.attendance().catch(() => []) : [],
  ]);
  const published = new Set(publicEventIds);
  const open = events.filter(
    (event) =>
      event.publicEventId && published.has(event.publicEventId) && openRegistration(event, now),
  );
  return {
    showPayments: settings.showPayments,
    showAttendance: settings.showAttendance,
    paymentOpen: (openPayments ?? 0) > 0,
    openPayments,
    attendanceHref:
      open.length === 1 ? `/attend/${open[0]!.code}` : open.length > 1 ? "/events" : null,
    openAttendance: open.length,
  };
}
