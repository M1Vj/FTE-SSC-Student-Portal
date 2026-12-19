import "../../../../../styles/admin-page-project-editor.css";
import "../../../../../styles/admin-page-events.css";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { getAdminStore } from "@/server/admin/get-store";
import { EventEditorClient } from "@/components/admin/events/event-editor-client";
import { EventsLoadError } from "@/components/admin/events/events-load-error";

export default async function NewEventPage() {
  const access = await requireAdminSection("events");
  const reader = adminReader.for(access);
  const loaded = await Promise.all([
    reader.listTerms(),
    reader.getCurrentTerm().catch(() => null),
    getAdminStore().getAdminSettings(),
  ]).catch(() => null);
  if (!loaded) return <EventsLoadError />;
  return (
    <EventEditorClient
      event={null}
      terms={loaded[0]}
      currentTermId={loaded[1]?.id ?? loaded[0][0]?.id ?? ""}
      allowCorrections={loaded[2].allowCorrections}
    />
  );
}
