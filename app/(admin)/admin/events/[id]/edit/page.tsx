import "../../../../../../styles/admin-page-project-editor.css";
import "../../../../../../styles/admin-page-events.css";
import { notFound } from "next/navigation";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { getAdminStore } from "@/server/admin/get-store";
import { EventEditorClient } from "@/components/admin/events/event-editor-client";
import { EventsLoadError } from "@/components/admin/events/events-load-error";

export default async function EventEditPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminSection("events");
  const reader = adminReader.for(access);
  const { id } = await params;
  const loaded = await Promise.all([
    reader.getEvent(id),
    reader.listTerms(),
    getAdminStore().getAdminSettings(),
  ]).catch(() => null);
  if (!loaded) return <EventsLoadError />;
  const [event, terms, settings] = loaded;
  if (!event) notFound();
  return (
    <EventEditorClient
      event={event}
      terms={terms}
      currentTermId={event.termId}
      allowCorrections={settings.allowCorrections}
    />
  );
}
