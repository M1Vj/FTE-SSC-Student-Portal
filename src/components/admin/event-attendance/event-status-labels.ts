import type { AttendanceEvent } from "@/domain/event-attendance";

export const EVENT_STATUS_LABELS: Record<AttendanceEvent["status"], string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed",
};
