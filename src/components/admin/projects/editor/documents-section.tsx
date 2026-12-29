"use client";

import { DocumentList } from "@/components/admin/shared/document-list";
import type { LinkedDocDraft } from "../project-editor-helpers";

export function DocumentsSection({
  projectSlug,
  projectId,
  termId,
  allowCorrections,
  removalLocked,
  linkedRecords,
  canonicalRecordIds,
}: {
  projectSlug: string;
  projectId: string;
  termId: string | null;
  allowCorrections: boolean;
  removalLocked: boolean;
  linkedRecords: readonly LinkedDocDraft[];
  canonicalRecordIds: readonly string[];
}) {
  return (
    <DocumentList
      key={JSON.stringify([projectId, termId, projectSlug])}
      id="section-documents"
      help="project-editor.documents"
      parent={{ section: "projects", id: projectSlug, projectId, termId }}
      allowCorrections={allowCorrections}
      removalLocked={removalLocked}
      linkedRecords={linkedRecords}
      canonicalRecordIds={canonicalRecordIds}
    />
  );
}
