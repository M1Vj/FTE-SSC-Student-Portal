import { validClearanceSignerName } from "./clearance-commands";

export type RecordedClearanceSignoff = { role: string; name: string; at: string };

export function clearanceSignedDate(at: string): string {
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(new Date(at));
}

/** Private, server-issued print projection. This module does not authorize access or issuance. */
export type ClearancePrintData = {
  caseId: string;
  revision: number;
  termLabel: string;
  student: { name: string; id: string; programAndYear: string; faculty: string };
  finances: {
    collectiblesCents: number | null;
    balanceCents: number | null;
    finesCents: number | null;
  };
  signoffRoles: readonly string[];
  review?: {
    checkedAt: string;
    status: "cleared" | "awaiting_signoffs" | "needs_review";
    requirements: {
      id: string;
      label: string;
      status: "unknown" | "outstanding" | "satisfied" | "waived" | "manually_verified";
      stale: boolean;
    }[];
    signoffs: {
      role: string;
      status: "current" | "missing" | "stale";
      name?: string;
      at?: string;
    }[];
  };
};

function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= max &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
  );
}

/** Reject malformed projections; absent financial evidence must never become zero. */
export function validateClearancePrintData(value: ClearancePrintData): void {
  if (
    !value ||
    !text(value.caseId, 64) ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !text(value.termLabel, 200) ||
    !value.student ||
    !value.finances ||
    !text(value.student.name, 200) ||
    !text(value.student.id, 64) ||
    !text(value.student.programAndYear, 403) ||
    !text(value.student.faculty, 80) ||
    !Array.isArray(value.signoffRoles) ||
    value.signoffRoles.length < 1 ||
    value.signoffRoles.length > 20 ||
    Array.from(value.signoffRoles).some((role) => !text(role, 200)) ||
    new Set(value.signoffRoles.map((role) => role.trim().toLocaleLowerCase())).size !==
      value.signoffRoles.length
  ) {
    throw new Error("Invalid clearance print projection.");
  }
  if (value.review !== undefined) {
    const review = value.review;
    if (
      !review ||
      typeof review !== "object" ||
      typeof review.checkedAt !== "string" ||
      review.checkedAt.length > 64 ||
      !Number.isFinite(Date.parse(review.checkedAt)) ||
      !["cleared", "awaiting_signoffs", "needs_review"].includes(review.status) ||
      !Array.isArray(review.requirements) ||
      review.requirements.length < 1 ||
      review.requirements.length > 100 ||
      Array.from(review.requirements).some(
        (r) =>
          !r ||
          !text(r.id, 500) ||
          !text(r.label, 500) ||
          typeof r.stale !== "boolean" ||
          !["unknown", "outstanding", "satisfied", "waived", "manually_verified"].includes(
            r.status,
          ),
      ) ||
      new Set(review.requirements.map((r) => r.id)).size !== review.requirements.length ||
      !Array.isArray(review.signoffs) ||
      review.signoffs.length !== value.signoffRoles.length ||
      Array.from(review.signoffs).some(
        (s, i) =>
          !s ||
          s.role !== value.signoffRoles[i] ||
          ((s.name !== undefined || s.at !== undefined) &&
            (!validClearanceSignerName(s.name) ||
              !text(s.at, 64) ||
              !Number.isFinite(Date.parse(s.at)))) ||
          !["current", "missing", "stale"].includes(s.status),
      )
    )
      throw new Error("Invalid clearance review projection.");
    const eligible = review.requirements.every(
      (r) => !r.stale && ["satisfied", "waived", "manually_verified"].includes(r.status),
    );
    const complete = review.signoffs.every((s) => s.status === "current");
    if (
      review.status !== (eligible ? (complete ? "cleared" : "awaiting_signoffs") : "needs_review")
    )
      throw new Error("Inconsistent clearance review status.");
  }
  for (const amount of [
    value.finances.collectiblesCents,
    value.finances.balanceCents,
    value.finances.finesCents,
  ]) {
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > 99999999999)) {
      throw new Error("Invalid clearance financial amount.");
    }
  }
}

export function formatClearancePrintAmount(cents: number | null): string {
  if (cents === null) return "Not recorded";
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > 99999999999)
    throw new Error("Invalid clearance financial amount.");
  return `PHP ${Math.floor(cents / 100).toLocaleString("en-US")}.${String(cents % 100).padStart(2, "0")}`;
}

/** Non-authoritative navigation only. The print API independently authorizes the case. */
export function clearancePrintHref(caseId: string, afterCaseId: string | null): string {
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
  if (!uuid.test(caseId) || (afterCaseId !== null && !uuid.test(afterCaseId)))
    throw Error("Invalid clearance print target.");
  return `/admin/clearance/print/${caseId}${afterCaseId === null ? "" : `?afterCaseId=${afterCaseId}`}`;
}
