"use server";

import type { DocumentParent } from "@/domain/document-uploads";
import { DocumentError } from "@/server/admin/document-storage";
import {
  documentScope,
  findDocument,
  guardDocuments,
  parseDocumentParent,
  removeDocument,
  setDocumentVisibility,
  signUploadedDocument,
} from "@/server/admin/document-uploads";
import { getAdminAccess } from "@/server/admin/permissions";
import { fail, ok } from "@/server/admin/result";
import { revalidateAfterAdminChange, revalidateTrashList } from "@/server/admin/revalidate";

function documentFailure(error: unknown) {
  return error instanceof DocumentError
    ? fail(error.code, error.message)
    : fail("upstream_error", "Documents are unavailable. Try again.");
}

export async function documentDownloadAction(parent: DocumentParent, id: string) {
  try {
    const checked = parseDocumentParent(parent?.section, parent?.id);
    const guard = await guardDocuments(checked.section);
    if (!guard.ok) return guard;
    const scope = await documentScope(checked);
    const document = await findDocument(scope, id);
    if (document.removing) return fail("not_found", "Document was not found.");
    const url = await signUploadedDocument(document, async () => {
      if (!(await getAdminAccess()).sections.includes(checked.section)) return;
      const current = await documentScope(checked);
      if (current.id !== scope.id || current.termId !== scope.termId) return;
      const file = await findDocument(current, id);
      if (!file.removing) return file;
    });
    return ok(guard.mode, url);
  } catch (error) {
    return documentFailure(error);
  }
}

export async function setDocumentVisibilityAction(
  parent: DocumentParent,
  id: string,
  isPublic: boolean,
  reason?: string,
) {
  try {
    const checked = parseDocumentParent(parent?.section, parent?.id);
    const guard = await guardDocuments(checked.section);
    if (!guard.ok) return guard;
    if (typeof isPublic !== "boolean") return fail("invalid_input", "Choose Public or Private.");
    const scope = await documentScope(checked);
    const document = await findDocument(scope, id);
    const saved = await setDocumentVisibility(
      scope,
      document,
      isPublic,
      !isPublic && (await getAdminAccess()).isSuperAdmin,
      reason,
      guard.data,
    );
    revalidateAfterAdminChange(checked.section);
    return ok(guard.mode, saved);
  } catch (error) {
    return documentFailure(error);
  }
}

export async function removeDocumentAction(
  parent: DocumentParent,
  id: string,
  reason?: string,
  expected?: { termId: string; name: string },
) {
  let section: DocumentParent["section"] | undefined;
  try {
    const checked = parseDocumentParent(parent?.section, parent?.id);
    const guard = await guardDocuments(checked.section);
    if (!guard.ok) return guard;
    const access = await getAdminAccess();
    if (access.isSuperAdmin !== true)
      return fail("forbidden", "Only a super admin can permanently delete documents.");
    if (
      expected !== undefined &&
      (typeof expected?.termId !== "string" ||
        !expected.termId ||
        typeof expected?.name !== "string" ||
        !expected.name)
    )
      return fail("invalid_input", "The expected document identity is invalid.");
    const scope = await documentScope(checked);
    if (expected && scope.termId !== expected.termId)
      return fail("conflict", "The document term has changed. Review the request again.");
    const document = await findDocument(scope, id);
    if (expected && document.name !== expected.name)
      return fail("conflict", "The document name has changed. Review the request again.");
    section = checked.section;
    const result = await removeDocument(
      scope,
      document,
      true,
      reason,
      guard.data,
      expected !== undefined,
    );
    revalidateTrashList();
    return ok(guard.mode, { id: document.id, ...result });
  } catch (error) {
    return documentFailure(error);
  } finally {
    if (section) revalidateAfterAdminChange(section);
  }
}
