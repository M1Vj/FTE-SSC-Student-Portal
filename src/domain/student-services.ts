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
  /** Whether payment discovery completed. Optional for callers using the legacy state shape. */
  paymentAvailability?: "open" | "closed" | "unknown";
  attendanceUnavailable?: boolean;
  attendanceHref: string | null;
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
    records: event.status !== "draft" && event.sessions.some((s) => now >= Date.parse(s.opensAt)),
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
  if (event) return `/attend/${event.code}`;
  // Only full public metadata can establish past sessions. Never advertise a
  // closed registration from a summary link, or crowd out an available task.
  const past = events.find(
    (item) =>
      item.publicEventId === publicEventId && item.status !== "draft" && item.actions?.records,
  );
  return past ? `/attend/${past.code}?mode=registration` : null;
}

export function paymentAvailability(
  state: Pick<StudentServicesState, "paymentOpen" | "paymentAvailability">,
) {
  return state.paymentAvailability ?? (state.paymentOpen ? "open" : "closed");
}

export function paymentCtaLabel(
  state: Pick<StudentServicesState, "paymentOpen" | "paymentAvailability">,
) {
  const availability = paymentAvailability(state);
  return availability === "open"
    ? "Pay fees"
    : availability === "unknown"
      ? "Fee collections unavailable"
      : "Fee collections";
}

export async function loadStudentServices(
  settings: Visibility,
  publicEventIds: readonly string[],
  stores: {
    payments: () => Promise<boolean>;
    attendance: () => Promise<readonly ServiceAttendanceLink[]>;
  },
  now = Date.now(),
): Promise<StudentServicesState> {
  const [paymentResult, events] = await Promise.all([
    settings.showPayments
      ? stores.payments().then(
          (open) => ({ open, availability: open ? ("open" as const) : ("closed" as const) }),
          () => ({ open: false, availability: "unknown" as const }),
        )
      : { open: false, availability: "closed" as const },
    settings.showAttendance ? stores.attendance().catch(() => null) : [],
  ]);
  const published = new Set(publicEventIds);
  const open = (events ?? []).filter(
    (event) =>
      event.publicEventId && published.has(event.publicEventId) && openRegistration(event, now),
  );
  return {
    showPayments: settings.showPayments,
    showAttendance: settings.showAttendance,
    paymentOpen: paymentResult.open,
    paymentAvailability: paymentResult.availability,
    ...(events === null ? { attendanceUnavailable: true } : {}),
    attendanceHref:
      open.length === 1 ? `/attend/${open[0]!.code}` : open.length > 1 ? "/events" : null,
  };
}
