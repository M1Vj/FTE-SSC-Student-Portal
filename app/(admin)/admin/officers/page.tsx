import { Suspense } from "react";
import {
  OfficersLoadError,
  OfficersLoading,
} from "@/components/admin/officers/officers-page-states";
import { OfficersExplorer } from "@/components/admin/officers/officers-explorer";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { officerWithPortrait } from "@/server/admin/officer-portraits";
import { getWriteCapability } from "@/server/admin/get-store";
import "../../../../styles/admin-page-officers.css";

export default async function AdminOfficersPage() {
  const access = await requireAdminSection("officers");
  const scoped = adminReader.for(access);

  let data: {
    officers: readonly AdminOfficer[];
    meetings: readonly AdminMeeting[];
    termId: string;
  } | null = null;
  try {
    // H3: meetings are a separate section; Officers-only readers get none.
    const [officers, meetings, term] = await Promise.all([
      scoped.listOfficers(),
      access.sections.includes("meetings") ? scoped.listMeetings() : Promise.resolve([]),
      scoped.getCurrentTerm(),
    ]);
    data = {
      officers: officers.map((officer) =>
        officerWithPortrait(officer, getWriteCapability().mode === "sandbox"),
      ),
      meetings,
      termId: term.id,
    };
  } catch (error) {
    // Server side only: the officer still sees the shared retry state, but the
    // cause must not disappear with the swallowed exception.
    console.error("admin/officers failed to load officers", error);
    data = null;
  }

  if (!data) return <OfficersLoadError />;

  return (
    <Suspense fallback={<OfficersLoading />}>
      <OfficersExplorer
        officers={structuredClone(data.officers)}
        meetings={structuredClone(data.meetings)}
        canViewMeetings={access.sections.includes("meetings")}
        expectedTermId={data.termId}
      />
    </Suspense>
  );
}
