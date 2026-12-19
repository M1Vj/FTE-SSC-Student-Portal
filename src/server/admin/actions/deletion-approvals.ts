"use server";

import "server-only";

import type { DeletionApproval } from "@/domain/deletion-approvals";
import { DOCUMENT_ID } from "@/domain/document-uploads";
import { logger } from "@/lib/logger";
import { getDataMode } from "@/server/admin/data-mode";
import {
  approvalRequestNamespace,
  captureApprovalTarget,
  parseApprovalTarget,
  UNSAFE_TEXT,
} from "@/server/admin/deletion-approval-targets";
import {
  enqueueDeletionApproval,
  readDeletionApproval,
  readDeletionApprovals,
  reconcileDeletionApproval,
  transitionDeletionApproval,
} from "@/server/admin/deletion-approvals";
import { DocumentError } from "@/server/admin/document-storage";
import { guardMutation } from "@/server/admin/guard";
import { HARD_DELETE_TARGETS, isStageTwoHardDeleteKind } from "@/server/admin/hard-delete";
import { getAdminAccess } from "@/server/admin/permissions";
import { fail, ok, type AdminResult } from "@/server/admin/result";
import type { TrashDeleteResult } from "@/server/admin/trash-types";
import { parseReasonText } from "@/server/admin/validation";
import { removeDocumentAction } from "./documents";
import { hardDeleteAction } from "./hard-delete";
import { deleteLegacyDocumentAction } from "./legacy-documents";

const QUEUE_UNAVAILABLE = "Deletion requests are unavailable right now.";
const UNKNOWN_OUTCOME =
  "The deletion result could not be verified. Check the item and audit history before taking further action.";
const INCOMPLETE_STORAGE_CLEANUP =
  "The item moved to Trash. File storage is still being reconciled.";

export async function requestDeletionAction(
  rawTarget: unknown,
  rawReason: unknown,
): Promise<AdminResult<{ id: string } & Partial<TrashDeleteResult>>> {
  const target = parseApprovalTarget(rawTarget);
  if (!target) return fail("invalid_input", "Choose a valid item to request for deletion.");
  const reason = parseReasonText(rawReason);
  if (!reason.ok) return fail("invalid_input", "A reason is required.", reason.fieldErrors);
  if (UNSAFE_TEXT.test(reason.value)) return fail("invalid_input", "Write the reason on one line.");

  const guard = await guardMutation(approvalRequestNamespace(target), undefined, {
    officersOnly: true,
  });
  if (!guard.ok) return guard;
  const access = await getAdminAccess();
  if (access.isSuperAdmin || !access.accountId)
    return fail("forbidden", "An officer account is required to request deletion.");
  if (getDataMode() !== guard.mode) return fail("upstream_error", QUEUE_UNAVAILABLE);

  try {
    const captured = await captureApprovalTarget(target, guard.mode);
    if (!captured.ok) return captured;
    const id = await enqueueDeletionApproval(
      guard.mode,
      captured.data.target,
      captured.data.termId,
      reason.value,
      { accountId: access.accountId, actor: guard.data.actor },
    );
    return id
      ? ok(guard.mode, { id })
      : fail("conflict", "An existing deletion request blocks another request for this item.");
  } catch (error) {
    if (error instanceof DocumentError && error.code === "not_found")
      return fail(error.code, error.message);
    logger.warn("admin_deletion_request_unavailable", { requestId: guard.data.requestId });
    return fail("upstream_error", QUEUE_UNAVAILABLE);
  }
}

export async function listDeletionApprovals(): Promise<AdminResult<DeletionApproval[]>> {
  const access = await getAdminAccess();
  if (!access.isSuperAdmin)
    return fail("forbidden", "Only a council admin can review deletion requests.");
  const mode = getDataMode();
  if (mode === "unavailable") return fail("upstream_error", QUEUE_UNAVAILABLE);
  try {
    return ok(mode, await readDeletionApprovals(mode));
  } catch {
    return fail("upstream_error", QUEUE_UNAVAILABLE);
  }
}

async function executeApprovedDeletion(
  row: NonNullable<Awaited<ReturnType<typeof readDeletionApproval>>>,
  confirmation: string,
): Promise<AdminResult<{ id: string } & TrashDeleteResult>> {
  const { target, reason, term_id: termId } = row;
  if (target.kind === "legacy-document") {
    if (termId !== target.termId) throw new Error("Deletion request scope is invalid.");
    return deleteLegacyDocumentAction(target.section, termId, target.id, confirmation, reason);
  }
  if (target.kind === "uploaded-document") {
    if (!termId) throw new Error("Deletion request scope is missing.");
    return removeDocumentAction(target.parent, target.id, reason, { termId, name: confirmation });
  }
  const scoped =
    !isStageTwoHardDeleteKind(target.kind) && HARD_DELETE_TARGETS[target.kind].currentTerm;
  if (target.version === undefined || scoped !== Boolean(termId))
    throw new Error("Deletion request scope or version is invalid.");
  return hardDeleteAction(
    target.kind,
    target.id,
    confirmation,
    reason,
    target.version,
    termId ?? undefined,
  );
}

export async function decideDeletionAction(
  id: unknown,
  decision: "approve" | "decline",
  confirmation: unknown,
  reviewNote?: unknown,
): Promise<AdminResult<{ id: string }>> {
  if (
    typeof id !== "string" ||
    !DOCUMENT_ID.test(id) ||
    (decision !== "approve" && decision !== "decline")
  )
    return fail("invalid_input", "Choose a valid deletion request and decision.");
  if (reviewNote !== undefined && typeof reviewNote !== "string")
    return fail("invalid_input", "Write a short review note.");
  const note = reviewNote?.trim();
  if ((decision === "decline" && !note) || (note && (note.length > 500 || UNSAFE_TEXT.test(note))))
    return fail("invalid_input", "Write a review note of up to 500 characters on one line.", {
      reviewNote: "Write a short review note.",
    });

  const guard = await guardMutation("admin-access");
  if (!guard.ok) return guard;
  const access = await getAdminAccess();
  if (!access.isSuperAdmin || !access.accountId)
    return fail("forbidden", "Only a council admin can review deletion requests.");
  if (getDataMode() !== guard.mode) return fail("upstream_error", QUEUE_UNAVAILABLE);

  let executionStarted = false;
  try {
    const row = await readDeletionApproval(guard.mode, id);
    if (!row) return fail("not_found", "This deletion request was not found.");
    const closed = () =>
      fail("conflict", "This deletion request is already being reviewed or resolved.");
    if (row.status !== "pending") return closed();
    if (decision === "approve" && confirmation !== row.target.label)
      return fail("invalid_input", "Type the item name exactly as shown.", {
        confirmText: "The name does not match.",
      });
    const claimed = await transitionDeletionApproval(guard.mode, id, {
      from: "pending",
      to: decision === "approve" ? "processing" : "declined",
      reviewer: { accountId: access.accountId, actor: guard.data.actor },
      note: note || undefined,
    });
    if (!claimed) return closed();
    if (decision === "decline") return ok(guard.mode, { id });

    executionStarted = true;
    // If a delayed claim response arrives after reconciliation, skip execution.
    // Reconciliation also retains the queue lock in case execution is already in flight.
    if ((await readDeletionApproval(guard.mode, id))?.status !== "processing") return closed();
    const result = await executeApprovedDeletion(row, row.target.label);
    const cleanupIncomplete = result.ok && "storageCleanupIncomplete" in result.data;
    if (!result.ok && (result.error.code === "upstream_error" || result.error.mutationApplied))
      throw new Error("Deletion outcome is uncertain.");
    const finished = await transitionDeletionApproval(guard.mode, id, {
      from: "processing",
      to: result.ok ? "approved" : "failed",
      note: result.ok
        ? cleanupIncomplete
          ? INCOMPLETE_STORAGE_CLEANUP
          : undefined
        : result.error.message,
    });
    if (!finished) throw new Error("Deletion approval final state could not be saved.");
    return result.ok
      ? ok(guard.mode, {
          id,
          trashId: result.data.trashId,
          ...(cleanupIncomplete ? { storageCleanupIncomplete: true } : {}),
        })
      : result;
  } catch {
    logger.warn("admin_deletion_approval_unverified", {
      approvalId: id,
      requestId: guard.data.requestId,
    });
    if (executionStarted) {
      await transitionDeletionApproval(guard.mode, id, {
        from: "processing",
        to: "processing",
        note: UNKNOWN_OUTCOME,
      }).catch(() => {});
      return fail("upstream_error", UNKNOWN_OUTCOME);
    }
    return fail("upstream_error", QUEUE_UNAVAILABLE);
  }
}

export async function reconcileDeletionAction(
  id: unknown,
  confirmation: unknown,
  disposition: unknown,
  operatorNote: unknown,
): Promise<AdminResult<{ id: string }>> {
  const guard = await guardMutation("admin-access");
  if (!guard.ok) return guard;
  const access = await getAdminAccess();
  if (!access.isSuperAdmin || !access.accountId)
    return fail("forbidden", "Only a council admin can reconcile deletion requests.");
  if (getDataMode() !== guard.mode) return fail("upstream_error", QUEUE_UNAVAILABLE);

  if (
    typeof id !== "string" ||
    !DOCUMENT_ID.test(id) ||
    (disposition !== "unresolved" && disposition !== "observed_deleted")
  )
    return fail("invalid_input", "Choose a valid request and disposition.");
  if (typeof confirmation !== "string" || !confirmation || confirmation.length > 2048)
    return fail("invalid_input", "Type the item title exactly as shown.");
  const note = typeof operatorNote === "string" ? operatorNote.replace(/\r\n?/g, "\n").trim() : "";
  if (!note || note.length > 500 || UNSAFE_TEXT.test(note.replaceAll("\n", "")))
    return fail("invalid_input", "Write an operator note of up to 500 characters.");

  try {
    const row = await readDeletionApproval(guard.mode, id);
    if (!row) return fail("not_found", "This deletion request was not found.");
    if (confirmation !== row.target.label)
      return fail("invalid_input", "Type the item title exactly as shown.");

    const reconciled = await reconcileDeletionApproval(
      guard.mode,
      id,
      confirmation,
      disposition,
      note,
      {
        accountId: access.accountId,
        actor: guard.data.actor,
      },
    );
    return reconciled
      ? ok(guard.mode, { id })
      : fail(
          "conflict",
          "This request is no longer eligible for reconciliation. Refresh requests to check its status.",
        );
  } catch {
    logger.warn("admin_deletion_reconciliation_unverified", {
      approvalId: id,
      requestId: guard.data.requestId,
    });
    return fail(
      "upstream_error",
      "The reconciliation could not be confirmed. Refresh requests to check its status.",
    );
  }
}
