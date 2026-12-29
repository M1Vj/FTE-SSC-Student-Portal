import { Suspense } from "react";
import { MeetingsPageClient } from "@/components/admin/meetings/meetings-page-client";
import { LoadingRegion } from "@/components/admin/ui/states";
import { getManilaDateKey } from "@/components/admin/meetings/meeting-helpers";
import type { AdminAttendanceOption, AdminMeeting } from "@/domain/admin-data";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import "../../../../styles/admin-page-meetings.css";

async function MeetingsLoader() {
  const access = await requireAdminSection("meetings");
  const reader = adminReader.for(access);

  let meetings: readonly AdminMeeting[] = [];
  let officers: readonly AdminAttendanceOption[] = [];
  let currentTermId = "";
  try {
    [meetings, officers, currentTermId] = await Promise.all([
      reader.listMeetings(),
      reader.listAttendanceOptions(),
      reader.getCurrentTerm().then((term) => term.id),
    ]);
  } catch {
    const { MeetingsLoadError } = await import("@/components/admin/meetings/meetings-load-error");
    return <MeetingsLoadError />;
  }

  let allowCorrections = false;
  try {
    allowCorrections = (await adminReader.getAdminSettings()).allowCorrections === true;
  } catch {
    allowCorrections = false;
  }

  const today = getManilaDateKey(new Date());
  return (
    <MeetingsPageClient
      meetings={structuredClone(meetings)}
      officers={structuredClone(officers)}
      today={today}
      expectedTermId={currentTermId}
      allowCorrections={allowCorrections}
    />
  );
}

export default function AdminMeetingsPage() {
  return (
    <div className="meetings-page">
      <Suspense fallback={<LoadingRegion label="Loading meetings" message="Loading meetings…" />}>
        <MeetingsLoader />
      </Suspense>
    </div>
  );
}
