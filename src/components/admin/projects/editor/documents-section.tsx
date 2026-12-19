"use client";

import { DocumentList } from "@/components/admin/shared/document-list";
import type { LinkedDocDraft } from "../project-editor-helpers";

export function DocumentsSection({
  projectSlug,
  allowCorrections,
  removalLocked,
  linkedRecords,
  canonicalRecordIds,
}: {
  projectSlug: string;
  allowCorrections: boolean;
  removalLocked: boolean;
  linkedRecords: readonly LinkedDocDraft[];
  canonicalRecordIds: readonly string[];
}) {
  return (
    <DocumentList
      key={projectSlug}
      id="section-documents"
      help="project-editor.documents"
      parent={{ section: "projects", id: projectSlug }}
      allowCorrections={allowCorrections}
      removalLocked={removalLocked}
      linkedRecords={linkedRecords}
      canonicalRecordIds={canonicalRecordIds}
    />
  );
}
