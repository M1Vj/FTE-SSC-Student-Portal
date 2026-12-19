"use server";

import "server-only";
import type { AdminEvent } from "@/domain/events";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { getAdminAccess } from "@/server/admin/permissions";
import { fail, ok, type AdminResult } from "@/server/admin/result";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import {
  normalizeExpectedUpdatedAt,
  parseCreateEvent,
  parseEventPatch,
  parseFormData,
  parseId,
  parseFormBoolean,
  parseReasonText,
} from "@/server/admin/validation";

const FIELDS = [
  "termId",
  "title",
  "slug",
  "date",
  "location",
  "summary",
  "article",
  "images",
] as const;
export async function loadEventAction(id: string): Promise<AdminResult<AdminEvent>> {
  const access = await getAdminAccess();
  if (!access.sections.includes("events"))
    return fail("forbidden", "This section is not available to your account.");
  const checked = parseId(id, 128);
  if (!checked.ok) return fail("invalid_input", "Event ID is invalid.");
  const store = getAdminStore();
  try {
    const event = await store.getAdminEvent(checked.value);
    return event ? ok(store.mode, event) : fail("not_found", "Event was not found.");
  } catch {
    return fail("upstream_error", "Event data is unavailable. Reload and retry.");
  }
}

function eventFields(fields: Record<string, string>) {
  const candidate: Record<string, unknown> = {};
  for (const field of FIELDS) {
    if (!Object.hasOwn(fields, field)) continue;
    if (field === "article" || field === "images") {
      try {
        candidate[field] = JSON.parse(fields[field]!);
      } catch {
        candidate[field] = null;
      }
    } else candidate[field] = fields[field];
  }
  return candidate;
}

export async function createEventAction(
  _previous: AdminResult<AdminEvent> | null,
  formData: FormData,
): Promise<AdminResult<AdminEvent>> {
  const guarded = await guardMutation("admin-events");
  if (!guarded.ok) return guarded;
  const fields = parseFormData(formData, FIELDS);
  if (!fields.ok) return fail("invalid_input", "Event input is invalid.", fields.fieldErrors);
  const checked = parseCreateEvent(eventFields(fields.value));
  if (!checked.ok) return fail("invalid_input", "Review the event fields.", checked.fieldErrors);
  const result = await getAdminStore().createEvent(checked.value, guarded.data);
  if (result.ok || result.error.mutationApplied) revalidateAfterAdminChange("events");
  return result;
}

export async function updateEventAction(
  _previous: AdminResult<AdminEvent> | null,
  formData: FormData,
): Promise<AdminResult<AdminEvent>> {
  const guarded = await guardMutation("admin-events");
  if (!guarded.ok) return guarded;
  const fields = parseFormData(formData, [
    ...FIELDS.filter((field) => field !== "termId"),
    "id",
    "version",
    "reason",
  ]);
  if (!fields.ok) return fail("invalid_input", "Event input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id, 128);
  if (!id.ok) return fail("invalid_input", "Event ID is invalid.", id.fieldErrors);
  const checked = parseEventPatch(eventFields(fields.value));
  if (!checked.ok) return fail("invalid_input", "Review the event fields.", checked.fieldErrors);
  let reason: string | undefined;
  if (fields.value.reason !== undefined) {
    const checkedReason = parseReasonText(fields.value.reason);
    if (!checkedReason.ok)
      return fail("invalid_input", "Give a correction reason.", checkedReason.fieldErrors);
    reason = checkedReason.value;
  }
  const result = await getAdminStore().updateEvent(id.value, checked.value, {
    ...guarded.data,
    expectedUpdatedAt: normalizeExpectedUpdatedAt(fields.value.version),
    ...(reason ? { reason } : {}),
  });
  if (result.ok || result.error.mutationApplied) revalidateAfterAdminChange("events");
  return result;
}

export async function setEventPublishedAction(
  _previous: AdminResult<AdminEvent> | null,
  formData: FormData,
): Promise<AdminResult<AdminEvent>> {
  const guarded = await guardMutation("admin-events");
  if (!guarded.ok) return guarded;
  const fields = parseFormData(formData, ["id", "published", "version", "reason"]);
  if (!fields.ok) return fail("invalid_input", "Publication input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id, 128);
  const published = parseFormBoolean(fields.value.published, "published");
  if (!id.ok) return fail("invalid_input", "Event ID is invalid.", id.fieldErrors);
  if (!published.ok)
    return fail("invalid_input", "Choose a publication status.", published.fieldErrors);
  const result = await getAdminStore().setEventPublished(id.value, published.value, {
    ...guarded.data,
    expectedUpdatedAt: normalizeExpectedUpdatedAt(fields.value.version),
    ...(fields.value.reason !== undefined ? { reason: fields.value.reason } : {}),
  });
  if (result.ok || result.error.mutationApplied) revalidateAfterAdminChange("events");
  return result;
}
