import type { DocumentParent } from "./document-uploads";
import type { HardDeleteKind } from "@/server/admin/hard-delete";

export type DeletionApprovalTarget =
  | { kind: HardDeleteKind; id: string; label: string; version?: string | number }
  | {
      kind: "legacy-document";
      id: string;
      label: string;
      section: "finances" | "records";
      termId: string;
    }
  | { kind: "uploaded-document"; id: string; label: string; parent: DocumentParent };

export const DELETION_RECONCILIATION_WAIT_MINUTES = 15;

export type DeletionReconciliationDisposition = "unresolved" | "observed_deleted";

export type DeletionApproval = {
  id: string;
  target: DeletionApprovalTarget;
  termId?: string;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  status: "pending" | "processing" | "approved" | "declined" | "failed" | "reconciled";
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  canReconcile?: boolean;
  reconciliation?: {
    disposition: DeletionReconciliationDisposition;
    by: string;
    at: string;
    note: string;
  };
};
