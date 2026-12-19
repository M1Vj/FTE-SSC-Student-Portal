import type { PublicationStatus } from "./fixture";

export type LegacyDocumentSection = "finances" | "records";

export type LegacyDocumentDeletion =
  | { status: "term_changed" | "entry_changed" }
  | { status: "deleted"; projectsChanged: boolean; trashId: string };

export type LegacyDocumentEntry = {
  id: string;
  title: string;
  type: string;
  date: string;
  status: PublicationStatus;
  fileKind: "bundled" | "linked" | null;
};

export type LegacyDocumentCatalog = {
  termId: string;
  entries: readonly LegacyDocumentEntry[];
};
