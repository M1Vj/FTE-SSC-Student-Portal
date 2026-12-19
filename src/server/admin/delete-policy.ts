import "server-only";

import { resolveProjectDetailsPublic } from "@/domain/public-board";
import type { DeletableKind } from "./store";

export type DeletePolicy = { allowed: boolean; reason?: string };

/**
 * Typed policy input (L4). Each kind declares the exact link evidence its
 * rule consumes; callers must supply it. Missing evidence means "not
 * allowed" (fail closed), never "no links".
 */
export type DeletePolicyInput =
  | { kind: "record"; status: unknown }
  | { kind: "meeting"; attendanceCount: number }
  | {
      kind: "project";
      status: unknown;
      detailsPublic: unknown;
      published?: unknown;
      hasLinkedExpenses: boolean;
    }
  | { kind: "officer"; attendanceCount: number; hasAccount: boolean }
  | { kind: "expense" };

type DeletableEntity = {
  status?: unknown;
  published?: unknown;
  isPublished?: unknown;
  detailsPublic?: unknown;
  details_public?: unknown;
  attendance?: unknown;
  attendanceCount?: unknown;
  linkedExpenses?: unknown;
  expenses?: unknown;
  linkedReceipt?: unknown;
  linkedReceipts?: unknown;
  hasLinkedExpenses?: unknown;
  accountId?: unknown;
  hasAccount?: unknown;
  hasAttendance?: unknown;
} & Record<string, unknown>;

function isDraftRecord(entity: DeletableEntity): boolean {
  const status = typeof entity.status === "string" ? entity.status : null;
  return (
    status === null ||
    status === "Draft" ||
    status === "draft" ||
    status === "Unpublished" ||
    status === "unpublished"
  );
}

function hasAttendance(entity: DeletableEntity): boolean {
  if (Array.isArray(entity.attendance)) return entity.attendance.length > 0;
  if (typeof entity.attendanceCount === "number") return entity.attendanceCount > 0;
  // L4: hasAttendance (sandbox legacy) is not recognized evidence; callers
  // must supply attendanceCount. Unknown shapes fail closed at the call site.
  return false;
}

/**
 * Canonical project visibility (H4). Shares resolveProjectDetailsPublic with
 * the public board so null/default behaviour can never drift: an explicit
 * boolean wins, otherwise Completed is public.
 */
export function isProjectPublic(row: {
  status: unknown;
  detailsPublic?: unknown;
  details_public?: unknown;
  published?: unknown;
  isPublished?: unknown;
}): boolean {
  const raw =
    row.detailsPublic !== undefined
      ? row.detailsPublic
      : row.details_public !== undefined
        ? row.details_public
        : row.published !== undefined
          ? row.published
          : row.isPublished;
  const status = typeof row.status === "string" ? row.status : "";
  // Unknown statuses fail closed (treated as public) so a new status can
  // never slip through deletion.
  if (!(["Proposed", "Ongoing", "Completed"] as readonly string[]).includes(status)) return true;
  return resolveProjectDetailsPublic(status as "Proposed" | "Ongoing" | "Completed", raw);
}

function isPublicProject(entity: DeletableEntity): boolean {
  // H4: legacy Completed rows with details_public NULL are public via the
  // canonical resolver; explicit published flags still count. The raw
  // details value must reach the resolver untouched: folding null into
  // `published` with `??` would turn an explicit null into false and hide a
  // default-public project from this policy.
  if (entity.published === true || entity.isPublished === true) return true;
  return isProjectPublic({
    status: entity.status,
    detailsPublic:
      entity.detailsPublic !== undefined ? entity.detailsPublic : entity.details_public,
    published: entity.published,
    isPublished: entity.isPublished,
  });
}

function hasLinkedExpenses(entity: DeletableEntity): boolean {
  if (Array.isArray(entity.linkedExpenses)) return entity.linkedExpenses.length > 0;
  if (Array.isArray(entity.expenses)) return entity.expenses.length > 0;
  if (Array.isArray(entity.linkedReceipts) && entity.linkedReceipts.length > 0) return true;
  if (typeof entity.linkedReceipt === "string" && entity.linkedReceipt.trim()) return true;
  return false;
}

function isLinkedOfficer(entity: DeletableEntity): boolean {
  if (hasAttendance(entity)) return true;
  if (typeof entity.accountId === "string" && entity.accountId.trim()) return true;
  if (entity.hasAccount === true) return true;
  if (typeof entity.accountEmail === "string" && entity.accountEmail.trim()) return true;
  return false;
}

/**
 * Single delete-policy table. The UI reads this to
 * hide Delete; the stores enforce it. Expenses are never deletable: published
 * expenses are voided, not deleted.
 */
export function deletePolicy(kind: DeletableKind | "event", entity?: unknown): DeletePolicy {
  if (kind === "expense") {
    return { allowed: false, reason: "Published expenses are voided, not deleted." };
  }
  // L4: missing link evidence means "not allowed". Callers must supply the
  // typed evidence below; an absent entity or absent link fields fail closed
  // so unknown links are never treated as absent.
  if (entity === undefined || entity === null) {
    return { allowed: false, reason: "This item cannot be deleted." };
  }
  const record = entity as DeletableEntity;
  switch (kind) {
    case "event":
      return record.published === false
        ? { allowed: true }
        : { allowed: false, reason: "Unpublish this event before deleting it." };
    case "record":
      if (record.status === undefined) {
        return { allowed: false, reason: "This item cannot be deleted." };
      }
      return isDraftRecord(record)
        ? { allowed: true }
        : { allowed: false, reason: "Only draft or unpublished records can be deleted." };
    case "meeting":
      if (record.attendance === undefined && record.attendanceCount === undefined) {
        return { allowed: false, reason: "This item cannot be deleted." };
      }
      return hasAttendance(record)
        ? { allowed: false, reason: "Meetings with attendance cannot be deleted." }
        : { allowed: true };
    case "project":
      if (
        record.status === undefined &&
        record.published === undefined &&
        record.isPublished === undefined &&
        record.detailsPublic === undefined &&
        record.details_public === undefined
      ) {
        return { allowed: false, reason: "This item cannot be deleted." };
      }
      if (isPublicProject(record)) {
        return { allowed: false, reason: "Public projects cannot be deleted." };
      }
      if (
        record.linkedExpenses === undefined &&
        record.expenses === undefined &&
        record.linkedReceipt === undefined &&
        record.linkedReceipts === undefined &&
        record.hasLinkedExpenses === undefined
      ) {
        return { allowed: false, reason: "This item cannot be deleted." };
      }
      if (record.hasLinkedExpenses === true || hasLinkedExpenses(record)) {
        return { allowed: false, reason: "Projects with linked expenses cannot be deleted." };
      }
      // L4 follow-through: an explicit false means the caller verified no links.
      if (record.hasLinkedExpenses === false) return { allowed: true };
      return hasLinkedExpenses(record)
        ? { allowed: false, reason: "Projects with linked expenses cannot be deleted." }
        : { allowed: true };
    case "officer":
      if (
        record.attendance === undefined &&
        record.attendanceCount === undefined &&
        record.accountId === undefined &&
        record.hasAccount === undefined &&
        record.accountEmail === undefined
      ) {
        return { allowed: false, reason: "This item cannot be deleted." };
      }
      return isLinkedOfficer(record)
        ? { allowed: false, reason: "Officers linked to attendance or accounts cannot be deleted." }
        : { allowed: true };
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export const EXPENSE_DELETE_MESSAGE = "Published expenses are voided, not deleted.";
export const STALE_CONFLICT_MESSAGE = "Someone changed this item. Reload and review.";
