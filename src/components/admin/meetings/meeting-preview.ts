import type { Officer } from "@/domain/fixture";
import { formatDateInput } from "@/components/admin/shared/date";

export type ManagedMeeting = {
  id: string;
  date: string;
  title?: string;
  time?: string;
  location?: string;
  status?: string;
  type?: string;
  attendeeIds?: string[];
};

export type MeetingPreviewInput = {
  title: string;
  date: string;
  time: string;
  location: string;
  type: string;
  publish: boolean;
};

export function buildMeetingPreview(
  form: MeetingPreviewInput,
  attendeeIds: readonly string[],
): Omit<ManagedMeeting, "id"> {
  return {
    date: formatDateInput(form.date),
    title: form.title.trim(),
    time: form.time.trim(),
    location: form.location.trim(),
    status: form.publish ? "Scheduled" : "Draft",
    type: form.type.trim(),
    attendeeIds: [...attendeeIds],
  };
}

export function meetingPreviewDetails(
  meeting: Pick<ManagedMeeting, "type" | "attendeeIds">,
  officers: readonly Pick<Officer, "id" | "name">[],
): string {
  const attendeeNames = (meeting.attendeeIds ?? []).map(
    (id) => officers.find((officer) => officer.id === id)?.name ?? "Unknown attendee",
  );
  return [
    meeting.type?.trim(),
    attendeeNames.length > 0 ? `Attendees: ${attendeeNames.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/* Meeting badges reuse existing status tokens only (no new CSS):
   Completed -> status-completed, Active -> status-ongoing,
   Scheduled -> status-published, Draft -> status-draft. */
export function meetingStatusClass(status: string | undefined): string {
  const key = (status ?? "Scheduled").toLowerCase();
  const token =
    key === "active"
      ? "ongoing"
      : key === "scheduled"
        ? "published"
        : key === "draft"
          ? "draft"
          : key === "completed"
            ? "completed"
            : "published";
  return `status status-${token}`;
}
