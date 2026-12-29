"use server";

import "server-only";

import { createHash } from "node:crypto";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminProject } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, failAfterMutation, type AdminResult } from "@/server/admin/result";
import {
  normalizeExpectedUpdatedAt,
  parseCreateProject,
  parseFormBoolean,
  parseFormData,
  parseId,
  parseMoneyText,
  parseProjectPatch,
} from "@/server/admin/validation";

const PROJECT_FIELDS = [
  "id",
  "name",
  "slug",
  "status",
  "summary",
  "published",
  "description",
  "objectives",
  "owner",
  "budgetPlanned",
  "budgetSpent",
  "linkedReceipt",
  "linkedReceipts",
  "timeline",
  "sdgs",
  "milestones",
  "publicSections",
  "version",
] as const;

function parseDetailsFields(fields: Record<string, string>): Record<string, unknown> {
  const input = Object.create(null) as Record<string, unknown>;
  for (const field of [
    "name",
    "slug",
    "status",
    "summary",
    "description",
    "owner",
    "linkedReceipt",
    "timeline",
  ] as const) {
    if (Object.hasOwn(fields, field)) input[field] = fields[field];
  }
  if (Object.hasOwn(fields, "published")) {
    const value = parseFormBoolean(fields.published, "published");
    input.published = value.ok ? value.value : fields.published;
  }
  if (Object.hasOwn(fields, "budgetPlanned")) {
    const value = parseMoneyText(fields.budgetPlanned, "budgetPlannedCents");
    input.budgetPlannedCents = value.ok ? value.value : fields.budgetPlanned;
  }
  if (Object.hasOwn(fields, "budgetSpent")) {
    const value = parseMoneyText(fields.budgetSpent, "budgetSpentCents");
    input.budgetSpentCents = value.ok ? value.value : fields.budgetSpent;
  }
  if (Object.hasOwn(fields, "objectives"))
    input.objectives = fields.objectives
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);
  if (Object.hasOwn(fields, "sdgs")) {
    input.sdgs =
      fields.sdgs.trim() === "" ? [] : fields.sdgs.split(",").map((value) => Number(value.trim()));
  }
  for (const field of ["milestones", "publicSections", "linkedReceipts"] as const) {
    if (!Object.hasOwn(fields, field)) continue;
    try {
      input[field] = JSON.parse(fields[field] ?? "");
    } catch {
      input[field] = null;
    }
  }
  return input;
}

export async function createProjectAction(
  _previous: AdminResult<AdminProject> | null,
  formData: FormData,
): Promise<AdminResult<AdminProject>> {
  const fields = parseFormData(formData, [
    "name",
    "slug",
    "status",
    "summary",
    "published",
    "expectedTermId",
    "creationKey",
  ]);
  if (!fields.ok) return fail("invalid_input", "Project input is invalid.", fields.fieldErrors);
  const term = parseId(fields.value.expectedTermId, 128);
  const key = fields.value.creationKey;
  if (
    !term.ok ||
    term.value !== fields.value.expectedTermId ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key ?? "")
  )
    return fail(
      "invalid_input",
      "Reload Projects and review the academic term before creating a draft.",
    );
  const candidate = parseDetailsFields(fields.value);
  const checked = parseCreateProject(candidate);
  if (!checked.ok) return fail("invalid_input", "Project input is invalid.", checked.fieldErrors);
  if (checked.value.published) return fail("invalid_input", "Create a draft before publishing.");
  const guarded = await guardMutation("admin-projects");
  if (!guarded.ok) return guarded;
  // The insert trigger records this identity atomically. Bind the original input,
  // including the requested slug before the store applies a collision suffix.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([guarded.data.actor, term.value, checked.value]))
    .digest("hex");
  const store = getAdminStore();
  const result = await store.createProject(checked.value, {
    ...guarded.data,
    expectedTermId: term.value,
    requestId: `project:${key}:${fingerprint}`,
  });
  if (result.ok) {
    revalidateAfterAdminChange("projects");
    // The editor resolves slugs only in the current term. Another term can
    // have the same slug, even though the insert used the reviewed term.
    const current = await store.getCurrentTerm().catch(() => null);
    if (current?.id !== term.value)
      return failAfterMutation(
        "conflict",
        "Your project was saved in the reviewed term. Reload Projects to check the current term before editing.",
      );
  }
  return result;
}

export async function updateProjectAction(
  _previous: AdminResult<AdminProject> | null,
  formData: FormData,
): Promise<AdminResult<AdminProject>> {
  const fields = parseFormData(formData, PROJECT_FIELDS);
  if (!fields.ok) return fail("invalid_input", "Project input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Project ID is invalid.", id.fieldErrors);
  const raw = parseDetailsFields(fields.value);
  const checked = parseProjectPatch(raw);
  if (!checked.ok) return fail("invalid_input", "Project input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation(
    "admin-projects",
    checked.value.linkedReceipts === undefined ? undefined : "finances",
  );
  if (!guarded.ok) return guarded;
  // Lane DAL2 item V4: direct edits carry the version they loaded (optional
  // `version` field). A missing version is never re-read: the store rejects
  // it, so a writer can never silently overwrite a concurrent change.
  // Only the correction action can supply a validated reason to the store.
  const ctx: import("@/server/admin/store").MutationCtx = {
    actor: guarded.data.actor,
    requestId: guarded.data.requestId,
  };
  const supplied = normalizeExpectedUpdatedAt(fields.value.version);
  if (supplied !== undefined) ctx.expectedUpdatedAt = supplied;
  const result = await getAdminStore().updateProject(id.value, checked.value, ctx);
  if (result.ok) {
    revalidateAfterAdminChange("projects");
  }
  return result;
}
