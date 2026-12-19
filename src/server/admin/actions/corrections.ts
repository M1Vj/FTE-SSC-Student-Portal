"use server";

import "server-only";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminSection } from "@/server/admin/permissions";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, type AdminResult } from "@/server/admin/result";
import type { CorrectedEntity, CorrectionKind } from "@/server/admin/store";
import {
  parseFormData,
  parseId,
  parseReasonText,
  normalizeExpectedUpdatedAt,
} from "@/server/admin/validation";

const CORRECTION_KINDS: readonly CorrectionKind[] = [
  "expense",
  "record",
  "meeting",
  "message",
  "project",
];
const KIND_NAMESPACE: Record<CorrectionKind | "officer", string> = {
  expense: "admin-expenses",
  record: "admin-records",
  meeting: "admin-meetings",
  message: "admin-messages",
  project: "admin-projects",
  officer: "admin-officers",
};

const KIND_SECTION: Record<CorrectionKind | "officer", AdminSection> = {
  expense: "finances",
  record: "records",
  meeting: "meetings",
  message: "messages",
  project: "projects",
  officer: "officers",
};

function parseKind<K extends string>(value: unknown, allowed: readonly K[]): K | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as K)
    : null;
}

function parsePatchJson(raw: string | undefined): Record<string, unknown> | null {
  if (raw === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Applies a corrections-mode override (lane DAL3a). The page sends
 * kind/id/reason plus the corrected fields as a JSON "patch" string.
 * Requires Settings › Corrections to be on, and always needs a reason.
 */
export async function correctEntityAction(
  _previous: AdminResult<CorrectedEntity> | null,
  formData: FormData,
): Promise<AdminResult<CorrectedEntity>> {
  const fields = parseFormData(formData, ["kind", "id", "reason", "patch", "expectedUpdatedAt"]);
  if (!fields.ok) return fail("invalid_input", "Correction input is invalid.", fields.fieldErrors);
  const kind = parseKind(fields.value.kind, CORRECTION_KINDS);
  if (!kind)
    return fail("invalid_input", "Correction input is invalid.", {
      kind: "Choose a correctable item.",
    });
  const id = parseId(fields.value.id, 128);
  if (!id.ok) return fail("invalid_input", "Correction input is invalid.", id.fieldErrors);
  const reason = parseReasonText(fields.value.reason);
  if (!reason.ok) return fail("invalid_input", "A reason is required.", reason.fieldErrors);
  const patch = parsePatchJson(fields.value.patch);
  if (!patch)
    return fail("invalid_input", "Correction input is invalid.", {
      patch: "Provide the corrected fields.",
    });
  const changesProjectReceipts =
    kind === "project" &&
    (Object.hasOwn(patch, "linkedReceipts") || Object.hasOwn(patch, "linkedReceipt"));
  const guarded = await guardMutation(
    KIND_NAMESPACE[kind],
    changesProjectReceipts ? "finances" : undefined,
  );
  if (!guarded.ok) return guarded;
  // Lane DAL2 item V4: an expectedUpdatedAt of "" counts as missing.
  const correctionVersion = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const result = await getAdminStore().correctEntity(kind, id.value, patch, {
    ...guarded.data,
    reason: reason.value,
    ...(correctionVersion !== undefined ? { expectedUpdatedAt: correctionVersion } : {}),
  });
  if (result.ok || result.error.mutationApplied) revalidateAfterAdminChange(KIND_SECTION[kind]);
  return result;
}
