import "../../../../styles/admin-page-projects.css";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { EventsExplorer } from "@/components/admin/events/events-explorer";
import { EventsLoadError } from "@/components/admin/events/events-load-error";

export default async function AdminEventsPage() {
  const access = await requireAdminSection("events");
  const reader = adminReader.for(access);
  const loaded = await Promise.all([reader.listEvents(), reader.listTerms()]).catch(() => null);
  if (!loaded) return <EventsLoadError />;
  return <EventsExplorer events={loaded[0]} terms={loaded[1]} />;
}
