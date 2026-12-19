import "server-only";

import { fail } from "./result";

export const HARD_DELETE_TARGETS = {
  event: { table: "events", key: "id", label: "title", currentTerm: false },
  project: { table: "projects", key: "id", label: "name", currentTerm: true },
  expense: { table: "expenses", key: "receipt", label: "receipt", currentTerm: true },
  record: { table: "official_records", key: "id", label: "title", currentTerm: true },
  meeting: { table: "meetings", key: "id", label: "title", currentTerm: true },
  officer: { table: "officers", key: "id", label: "name", currentTerm: true },
  message: { table: "messages", key: "id", label: "topic", currentTerm: false },
  term: { table: "academic_terms", key: "id", label: "label", currentTerm: false },
} as const;

const STAGE_TWO_HARD_DELETE_KINDS = [
  "payable",
  "payment_submission",
  "attendance_event",
  "attendance_excuse",
] as const;

export type StageTwoHardDeleteKind = (typeof STAGE_TWO_HARD_DELETE_KINDS)[number];
export type HardDeleteKind = keyof typeof HARD_DELETE_TARGETS | StageTwoHardDeleteKind;
export type HardDeleteInput = {
  confirmText: string;
  reason: string;
  version?: number;
  expectedTermId?: string;
};
export type HardDeleteSnapshot = {
  label: string;
  version: string | number | null;
  termId?: string;
};
export type HardDeleteResult = {
  id: string;
  label: string;
  storagePaths: string[];
  trashId: string;
  storageCleanupIncomplete?: true;
};

export function isHardDeleteKind(kind: unknown): kind is HardDeleteKind {
  return (
    isStageTwoHardDeleteKind(kind) ||
    (typeof kind === "string" && Object.hasOwn(HARD_DELETE_TARGETS, kind))
  );
}

export function isStageTwoHardDeleteKind(kind: unknown): kind is StageTwoHardDeleteKind {
  return STAGE_TWO_HARD_DELETE_KINDS.some((candidate) => candidate === kind);
}

export function hardDeleteConfirmationError() {
  return fail("invalid_input", "The confirmation does not match this item's display name.", {
    confirmText: "Type the name shown exactly.",
  });
}

export function hardDeleteVersionError() {
  return fail("conflict", "Someone changed this item. Reload and review.");
}
