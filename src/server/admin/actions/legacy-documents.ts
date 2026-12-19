"use server";

import { guardMutation } from "@/server/admin/guard";
import { deleteLegacyDocument } from "@/server/admin/legacy-documents";
import { fail, ok } from "@/server/admin/result";
import { revalidateAfterAdminChange, revalidateTrashList } from "@/server/admin/revalidate";
import { parseId, parseReasonText } from "@/server/admin/validation";

export async function deleteLegacyDocumentAction(
  section: unknown,
  rawTermId: unknown,
  rawId: unknown,
  confirmText: unknown,
  rawReason: unknown,
) {
  if (section !== "finances" && section !== "records")
    return fail("invalid_input", "Choose a document catalog.");
  const termId = parseId(rawTermId, 128);
  const id = parseId(rawId, 128);
  if (!termId.ok || termId.value !== rawTermId || !id.ok || id.value !== rawId)
    return fail("invalid_input", "The document entry or term is invalid.");
  if (
    typeof confirmText !== "string" ||
    !confirmText.length ||
    confirmText.length > 2048 ||
    /\p{Cc}/u.test(confirmText)
  )
    return fail("invalid_input", "Type the name shown exactly.", {
      confirmText: "Type the name shown exactly.",
    });
  const reason = parseReasonText(rawReason);
  if (!reason.ok) return fail("invalid_input", "A reason is required.", reason.fieldErrors);
  if (/\p{Cc}/u.test(reason.value)) return fail("invalid_input", "Write the reason on one line.");

  const guard = await guardMutation("admin-hard-delete");
  if (!guard.ok) return guard;

  let projectsChanged = false;
  try {
    const result = await deleteLegacyDocument(section, termId.value, id.value, confirmText, {
      ...guard.data,
      reason: reason.value,
    });
    if (result.status === "term_changed")
      return fail("conflict", "The current term changed. Reload before deleting this entry.");
    if (result.status !== "deleted")
      return fail(
        "conflict",
        "The document entry changed or was already deleted. Reload to review.",
      );
    projectsChanged = result.projectsChanged;
    revalidateTrashList();
    return ok(guard.mode, { id: id.value, trashId: result.trashId });
  } catch {
    // A network error can occur after the database has committed.
    projectsChanged = true;
    return fail("upstream_error", "The document entry could not be deleted. Reload and try again.");
  } finally {
    revalidateAfterAdminChange(section);
    if (projectsChanged) revalidateAfterAdminChange("projects");
  }
}
