export type AdminSection =
  | "dashboard"
  | "messages"
  | "projects"
  | "events"
  | "event-attendance"
  | "finances"
  | "payments"
  | "records"
  | "meetings"
  | "officers"
  | "clearance"
  | "settings";

export const ALL_ADMIN_SECTIONS: readonly AdminSection[] = [
  "dashboard",
  "messages",
  "projects",
  "events",
  "event-attendance",
  "finances",
  "payments",
  "records",
  "meetings",
  "officers",
  "clearance",
  "settings",
];

export const ADMIN_SECTION_HREF: Record<AdminSection, string> = {
  dashboard: "/admin",
  messages: "/admin/messages",
  projects: "/admin/projects",
  events: "/admin/events",
  "event-attendance": "/admin/event-attendance",
  finances: "/admin/finances",
  payments: "/admin/payments",
  records: "/admin/records",
  meetings: "/admin/meetings",
  officers: "/admin/officers",
  clearance: "/admin/clearance",
  settings: "/admin/settings",
};

export function isAdminSection(value: string): value is AdminSection {
  return (ALL_ADMIN_SECTIONS as readonly string[]).includes(value);
}
