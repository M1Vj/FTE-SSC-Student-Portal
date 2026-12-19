import "server-only";

import {
  DELETION_RECONCILIATION_WAIT_MINUTES,
  type DeletionApproval,
  type DeletionReconciliationDisposition,
} from "@/domain/deletion-approvals";
import { parseApprovalTarget, type ApprovalTarget } from "./deletion-approval-targets";
import { documentRest } from "./document-uploads";
import type { AdminMode } from "./result";

type Status = DeletionApproval["status"];
type QueueRow = {
  id: string;
  target: ApprovalTarget;
  term_id: string | null;
  reason: string;
  owner_id?: string;
  requested_by: string;
  requested_at: string;
  status: Status;
  reviewed_by: string | null;
  reviewer_id?: string;
  reviewed_at: string | null;
  review_note: string | null;
  reconciliation_disposition?: DeletionReconciliationDisposition | null;
  reconciler_id?: string | null;
  reconciled_by?: string | null;
  reconciled_at?: string | null;
  reconciliation_note?: string | null;
};
type Identity = { accountId: string; actor: string };
type Transition =
  | { from: "pending"; to: "processing" | "declined"; reviewer: Identity; note?: string }
  | { from: "processing"; to: "approved" | "failed" | "processing"; note?: string };

const TABLE = "admin_deletion_approvals";
const COLUMNS = [
  "id,target,term_id,reason,requested_by,requested_at,status,reviewed_by,reviewed_at,review_note",
  "reconciliation_disposition,reconciled_by,reconciled_at,reconciliation_note",
].join(",");
const sandbox = globalThis as typeof globalThis & {
  __fteDeletionApprovals?: Map<string, QueueRow>;
};

function sandboxRows() {
  return (sandbox.__fteDeletionApprovals ??= new Map());
}

export function purgeSandboxTermDeletionApprovals(
  termId: string,
  capture?: import("./sandbox-trash").SandboxTrashCapture,
): void {
  const rows = sandboxRows();
  capture?.map("admin_deletion_approvals", rows);
  for (const [id, row] of rows) {
    if (row.term_id === termId) rows.delete(id);
  }
}

function scopeKey(row: Pick<QueueRow, "target" | "term_id">) {
  const { target } = row;
  const section =
    "parent" in target ? target.parent.section : "section" in target ? target.section : "";
  return JSON.stringify([target.kind, target.id, row.term_id ?? "", section]);
}

function isReconciliationEligible(row: QueueRow, now: number) {
  return (
    row.status === "processing" &&
    row.reviewed_at !== null &&
    Date.parse(row.reviewed_at) <= now - DELETION_RECONCILIATION_WAIT_MINUTES * 60_000
  );
}

function presentDeletionApproval(row: QueueRow): DeletionApproval {
  return {
    id: row.id,
    target: row.target,
    termId: row.term_id ?? undefined,
    reason: row.reason,
    requestedBy: row.requested_by,
    requestedAt: row.requested_at,
    status: row.status,
    reviewedBy: row.reviewed_by ?? undefined,
    reviewedAt: row.reviewed_at ?? undefined,
    reviewNote: row.review_note ?? undefined,
    canReconcile: isReconciliationEligible(row, Date.now()),
    reconciliation:
      row.reconciliation_disposition &&
      row.reconciled_by &&
      row.reconciled_at &&
      row.reconciliation_note
        ? {
            disposition: row.reconciliation_disposition,
            by: row.reconciled_by,
            at: row.reconciled_at,
            note: row.reconciliation_note,
          }
        : undefined,
  };
}

export async function enqueueDeletionApproval(
  mode: AdminMode,
  target: ApprovalTarget,
  termId: string | undefined,
  reason: string,
  requester: Identity,
): Promise<string | null> {
  if (mode === "live")
    return documentRest<string | null>("rpc/admin_enqueue_deletion_approval", "POST", {
      p_target: target,
      p_term_id: termId ?? null,
      p_reason: reason,
      p_owner_id: requester.accountId,
      p_requested_by: requester.actor,
    });

  const rows = sandboxRows();
  const term_id = termId ?? null;
  const key = scopeKey({ target, term_id });
  if (
    [...rows.values()].some(
      (row) =>
        (row.status === "pending" || row.status === "processing" || row.status === "reconciled") &&
        scopeKey(row) === key,
    )
  )
    return null;
  const id = crypto.randomUUID();
  rows.set(id, {
    id,
    target,
    term_id,
    reason,
    owner_id: requester.accountId,
    requested_by: requester.actor,
    requested_at: new Date().toISOString(),
    status: "pending",
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
  });
  return id;
}

export async function readDeletionApproval(mode: AdminMode, id: string): Promise<QueueRow | null> {
  if (mode === "sandbox") return sandboxRows().get(id) ?? null;
  const rows = await documentRest<QueueRow[]>(`${TABLE}?id=eq.${id}&select=${COLUMNS}`, "GET");
  const row = rows[0];
  if (!row) return null;
  const target = parseApprovalTarget(row.target);
  if (!target) throw new Error("Deletion approval target is invalid.");
  return { ...row, target };
}

export async function readDeletionApprovals(mode: AdminMode): Promise<DeletionApproval[]> {
  if (mode === "sandbox")
    return Array.from(sandboxRows().values()).reverse().map(presentDeletionApproval);

  const rows: DeletionApproval[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const page = await documentRest<QueueRow[]>(
      `${TABLE}?select=${COLUMNS}&order=requested_at.desc,id.desc&limit=${pageSize}&offset=${offset}`,
      "GET",
    );
    rows.push(...page.map(presentDeletionApproval));
    if (page.length < pageSize) return rows;
  }
}

export async function transitionDeletionApproval(
  mode: AdminMode,
  id: string,
  change: Transition,
): Promise<boolean> {
  if (mode === "live")
    return documentRest<boolean>("rpc/admin_transition_deletion_approval", "POST", {
      p_id: id,
      p_from: change.from,
      p_to: change.to,
      p_reviewer_id: change.from === "pending" ? change.reviewer.accountId : null,
      p_reviewed_by: change.from === "pending" ? change.reviewer.actor : null,
      p_note: change.note ?? null,
    });

  const rows = sandboxRows();
  const row = rows.get(id);
  if (row?.status !== change.from) return false;
  rows.set(id, {
    ...row,
    status: change.to,
    reviewed_by: change.from === "pending" ? change.reviewer.actor : row.reviewed_by,
    reviewer_id: change.from === "pending" ? change.reviewer.accountId : row.reviewer_id,
    reviewed_at: change.from === "pending" ? new Date().toISOString() : row.reviewed_at,
    review_note: change.note ?? row.review_note,
  });
  return true;
}

export async function reconcileDeletionApproval(
  mode: AdminMode,
  id: string,
  confirmation: string,
  disposition: DeletionReconciliationDisposition,
  note: string,
  operator: Identity,
): Promise<boolean> {
  if (mode === "live")
    return documentRest<boolean>("rpc/admin_reconcile_deletion_approval", "POST", {
      p_id: id,
      p_confirmation: confirmation,
      p_disposition: disposition,
      p_note: note,
      p_reconciler_id: operator.accountId,
      p_reconciled_by: operator.actor,
    });

  const rows = sandboxRows();
  const row = rows.get(id);
  const now = Date.now();
  if (!row || !isReconciliationEligible(row, now) || row.target.label !== confirmation)
    return false;

  rows.set(id, {
    ...row,
    status: "reconciled",
    reconciliation_disposition: disposition,
    reconciler_id: operator.accountId,
    reconciled_by: operator.actor,
    reconciled_at: new Date(now).toISOString(),
    reconciliation_note: note,
  });
  return true;
}
