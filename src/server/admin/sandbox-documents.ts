import "server-only";

import type { DocumentParent, UploadedDocument } from "@/domain/document-uploads";
import { DOCUMENT_BUCKET, documentObjectPath } from "./document-storage";
import type { SandboxTrashCapture } from "./sandbox-trash";

export type DocumentScope = DocumentParent & { termId: string; locked: boolean };
type SandboxRow = UploadedDocument & { scope: DocumentScope; requestKey?: string };
const state = globalThis as typeof globalThis & { fteDocumentRows?: Map<string, SandboxRow> };
export const sandboxDocumentRows = (state.fteDocumentRows ??= new Map());

export function captureSandboxDocumentRows(capture: SandboxTrashCapture) {
  capture.map("document_uploads", sandboxDocumentRows, false, (row) => ({
    ...row,
    removing: false,
    requestKey: undefined,
  }));
}

export function detachSandboxDocuments(termId: string, parent?: DocumentParent): string[] {
  const paths: string[] = [];
  for (const [id, document] of sandboxDocumentRows) {
    const { scope } = document;
    if (scope.termId !== termId) continue;
    if (parent && (scope.section !== parent.section || scope.id !== parent.id)) continue;
    paths.push(`${DOCUMENT_BUCKET}/${documentObjectPath(document)}`);
    sandboxDocumentRows.delete(id);
  }
  return paths;
}
