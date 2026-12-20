"use server";

import "server-only";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminMessage } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, type AdminResult } from "@/server/admin/result";
import {
  normalizeExpectedUpdatedAt,
  parseFormData,
  parseId,
  parseMessageNote,
  parseMessageStatus,
  REASON_MAX_LENGTH,
} from "@/server/admin/validation";

export async function setMessageStatusAction(
  _prev: AdminResult<AdminMessage> | null,
  formData: FormData,
): Promise<AdminResult<AdminMessage>> {
  const fields = parseFormData(formData, ["id", "status", "reason", "expectedUpdatedAt"]);
  if (!fields.ok) return fail("invalid_input", "Message input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Message ID is invalid.", id.fieldErrors);
  const status = parseMessageStatus(fields.value.status);
  if (!status.ok) {
    return fail("invalid_input", "Status must be New, In review or Resolved.", status.fieldErrors);
  }
  const guarded = await guardMutation("admin-messages");
  if (!guarded.ok) return guarded;

  // Lane DAL4: forward the rendered version ("" counts as missing) and a
  // caller-supplied reason for the audit trail. The reason is an annotation,
  // not a correction reason, so any text is accepted up to the 500-character
  // audit convention; longer input is refused rather than silently cut.
  const version = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const rawReason = fields.value.reason?.trim() ? fields.value.reason.trim() : undefined;
  if (rawReason !== undefined && Array.from(rawReason).length > REASON_MAX_LENGTH) {
    return fail("invalid_input", "Reason must be at most 500 characters.", {
      reason: "Keep the reason to 500 characters or fewer.",
    });
  }
  const reason = rawReason;
  const result = await getAdminStore().setMessageStatus(id.value, status.value, {
    ...guarded.data,
    ...(reason !== undefined ? { reason } : {}),
    ...(version !== undefined ? { expectedUpdatedAt: version } : {}),
  });
  if (result.ok) {
    revalidateAfterAdminChange("messages");
  }
  return result;
}

export async function addMessageNoteAction(
  _previous: AdminResult<AdminMessage> | null,
  formData: FormData,
): Promise<AdminResult<AdminMessage>> {
  // Notes append to a message without comparing versions: they carry no
  // expectedUpdatedAt (parseFormData allowlists only id+note). The write
  // still bumps the message version in both stores, so after a note save the
  // caller must adopt the returned updatedAt before the next status write.
  const fields = parseFormData(formData, ["id", "note"]);
  if (!fields.ok)
    return fail("invalid_input", "Message note input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Message ID is invalid.", id.fieldErrors);
  const note = parseMessageNote(fields.value.note);
  if (!note.ok) return fail("invalid_input", "Message note is invalid.", note.fieldErrors);
  const guarded = await guardMutation("admin-messages");
  if (!guarded.ok) return guarded;

  const result = await getAdminStore().addMessageNote(id.value, note.value, guarded.data);
  if (result.ok || result.error.mutationApplied) {
    revalidateAfterAdminChange("messages");
  }
  return result;
}
