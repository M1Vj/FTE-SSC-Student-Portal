import "../../../../../styles/admin-page-project-editor.css";
import "../../../../../styles/admin-page-events.css";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { getAdminStore } from "@/server/admin/get-store";
import { EventEditorClient } from "@/components/admin/events/event-editor-client";
import { EventsLoadError, NoEventTerms } from "@/components/admin/events/events-load-error";

export default async function NewEventPage() {
  const access = await requireAdminSection("events");
  const reader = adminReader.for(access);
  const loaded = await Promise.all([
    reader.listTerms(),
    reader.getCurrentTerm().catch(() => null),
    getAdminStore().getAdminSettings(),
  ]).catch(() => null);
  if (!loaded) return <EventsLoadError />;
  const [terms, current, settings] = loaded;
  if (terms.length === 0) return <NoEventTerms />;
  // The store lists oldest first. A failed current-term read must not silently
  // attach a new event to an arbitrary term that cannot be changed later.
  const selected =
    terms.find((term) => term.id === current?.id) ??
    terms.find((term) => term.isCurrent && term.isPublished) ??
    (terms.length === 1 && terms[0]?.publicationStatus !== "archived" ? terms[0] : undefined);
  return (
    <EventEditorClient
      event={null}
      terms={terms}
      currentTermId={selected?.id ?? ""}
      allowCorrections={settings.allowCorrections}
    />
  );
}
