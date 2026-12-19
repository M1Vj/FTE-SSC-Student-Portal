import "server-only";

import { DOCUMENT_ID } from "@/domain/document-uploads";

import type {
  LegacyDocumentCatalog,
  LegacyDocumentDeletion,
  LegacyDocumentEntry,
  LegacyDocumentSection,
} from "@/domain/legacy-documents";
import { getDataMode } from "./data-mode";
import { DocumentError } from "./document-storage";
import { documentRest } from "./document-uploads";
import { getAdminStore } from "./get-store";
import { deleteSandboxLegacyDocument, listSandboxLegacyDocuments } from "./sandbox-store";
import type { MutationCtx } from "./store";

function legacyQuery(section: LegacyDocumentSection, termId: string) {
  const finances = section === "finances";
  const table = finances ? "finance_documents" : "reports";
  const filter = new URLSearchParams({ council_id: "eq.fte-ssc", term_id: `eq.${termId}` });
  if (finances) filter.set("upload_bytes", "is.null");
  return { table, filter, typeColumn: finances ? "format" : "type" };
}

function fileKind(path: string | undefined): LegacyDocumentEntry["fileKind"] {
  if (!path) return null;
  return /^\/documents\/[A-Za-z0-9._-]+\.pdf$/i.test(path) ? "bundled" : "linked";
}

export async function listLegacyDocumentCatalog(
  section: LegacyDocumentSection,
  termId?: string,
): Promise<LegacyDocumentCatalog> {
  termId ??= (await getAdminStore().getCurrentTerm()).id;
  if (getDataMode() === "sandbox") {
    const entries = listSandboxLegacyDocuments(section, termId).map((row) => ({
      id: row.id,
      title: row.title,
      type: "format" in row ? row.format : row.type,
      date: row.date,
      status: row.status,
      fileKind: fileKind(row.filePath),
    }));
    return { termId, entries };
  }
  const { table, filter, typeColumn } = legacyQuery(section, termId);
  filter.set("select", `id,title,${typeColumn},doc_date,status,file_path`);
  filter.set("order", "doc_date.desc,id.asc");
  const entries = (await documentRest(`${table}?${filter}`, "GET")).map(
    (row): LegacyDocumentEntry => {
      const { id, title, doc_date: date, status, file_path: path } = row;
      const type = row[typeColumn];
      if (
        typeof id !== "string" ||
        typeof title !== "string" ||
        typeof type !== "string" ||
        typeof date !== "string" ||
        (status !== "Published" && status !== "Draft" && status !== "Archived")
      )
        throw new DocumentError("Document entries are unavailable.", "upstream_error");
      return {
        id,
        title,
        type,
        date,
        status,
        fileKind: fileKind(typeof path === "string" ? path : undefined),
      };
    },
  );
  return { termId, entries };
}

export async function deleteLegacyDocument(
  section: LegacyDocumentSection,
  termId: string,
  id: string,
  title: string,
  ctx: MutationCtx,
): Promise<LegacyDocumentDeletion> {
  if (getDataMode() === "sandbox")
    return deleteSandboxLegacyDocument(section, termId, id, title, ctx);
  const result = await documentRest<Record<string, unknown> | null>(
    "rpc/admin_delete_legacy_document",
    "POST",
    { p_section: section, p_term_id: termId, p_id: id, p_title: title },
    ctx,
  );
  if (result?.status === "term_changed" || result?.status === "entry_changed")
    return { status: result.status };
  if (
    result?.status === "deleted" &&
    typeof result.projectsChanged === "boolean" &&
    typeof result.trashId === "string" &&
    DOCUMENT_ID.test(result.trashId)
  )
    return { status: "deleted", projectsChanged: result.projectsChanged, trashId: result.trashId };
  throw new DocumentError("The document deletion could not be verified.", "upstream_error");
}
