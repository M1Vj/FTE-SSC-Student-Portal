"use server";

import "server-only";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminMeeting } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, failAfterMutation, ok, type AdminResult } from "@/server/admin/result";
import { meetingStatus, type MutationCtx } from "@/server/admin/store";
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import {
  normalizeExpectedUpdatedAt,
  parseAttendanceStatus,
  parseCreateMeeting,
  parseFormData,
  parseId,
  parseMeetingPatch,
  parseReasonText,
} from "@/server/admin/validation";

function revalidateMeetings(): void {
  revalidateAfterAdminChange("meetings");
}

function parseAgendaField(fields: Record<string, string>): Record<string, unknown> {
  const input = Object.create(null) as Record<string, unknown>;
  for (const field of ["title", "date", "timeLabel", "location", "meetingType"] as const) {
    if (Object.hasOwn(fields, field)) input[field] = fields[field];
  }
  if (Object.hasOwn(fields, "agenda")) {
    // DAL4 round 2 (D6): unparseable agenda JSON used to be coerced to null,
    // which SILENTLY ERASED every topic. Reject the write instead; an empty
    // agenda is sent as a real `[]` and still clears the list deliberately.
    try {
      input.agenda = JSON.parse(fields.agenda ?? "");
    } catch {
      throw new AgendaParseError();
    }
  }
  return input;
}

/** Signals an unparseable agenda payload; a "use server" module may not export it. */
class AgendaParseError extends Error {
  constructor() {
    super("Agenda payload is unreadable.");
    this.name = "AgendaParseError";
  }
}

export async function createMeetingAction(
  _previous: AdminResult<AdminMeeting> | null,
  formData: FormData,
): Promise<AdminResult<AdminMeeting>> {
  const fields = parseFormData(formData, [
    "title",
    "date",
    "timeLabel",
    "location",
    "meetingType",
    "expectedTermId",
    "creationKey",
  ]);
  if (!fields.ok) return fail("invalid_input", "Meeting input is invalid.", fields.fieldErrors);
  const expectedTermId = fields.value.expectedTermId?.trim();
  const term = expectedTermId ? parseId(expectedTermId, 128) : null;
  const key = fields.value.creationKey ?? randomUUID();
  if (
    (expectedTermId !== undefined &&
      expectedTermId !== "" &&
      (!term?.ok || term.value !== expectedTermId)) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)
  )
    return fail(
      "invalid_input",
      "Reload Meetings and review the academic term before creating a meeting.",
    );
  const checked = parseCreateMeeting(
    fields.value,
    typeof fields.value.meetingType === "string" ? [fields.value.meetingType] : [],
  );
  if (!checked.ok) return fail("invalid_input", "Meeting input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-meetings");
  if (!guarded.ok) return guarded;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([guarded.data.actor, term?.ok ? term.value : "", checked.value]))
    .digest("hex");
  const result = await getAdminStore().createMeeting(checked.value, {
    ...guarded.data,
    ...(term?.ok ? { expectedTermId: term.value } : {}),
    creationKey: key,
    requestId: `meeting:${key}:${fingerprint}`,
  });
  if (result.ok || result.error.mutationApplied) revalidateMeetings();
  return result;
}

export async function updateMeetingAction(
  _previous: AdminResult<AdminMeeting> | null,
  formData: FormData,
): Promise<AdminResult<AdminMeeting>> {
  const fields = parseFormData(formData, [
    "id",
    "title",
    "date",
    "timeLabel",
    "location",
    "meetingType",
    "agenda",
    "version",
    // ADV-C1: optional correction reason. Ordinary (upcoming/Today) edits
    // ignore it; a Held meeting's metadata write requires it (see below).
    "reason",
  ]);
  if (!fields.ok) return fail("invalid_input", "Meeting input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Meeting ID is invalid.", id.fieldErrors);
  // DAL4 round 2 (D6): an unreadable agenda payload is refused, never coerced
  // into null, so a malformed request cannot silently erase every topic.
  let agendaFields: Record<string, unknown>;
  try {
    agendaFields = parseAgendaField(fields.value);
  } catch {
    return fail("invalid_input", "Meeting agenda is unreadable.", {
      agenda: "Send the agenda again.",
    });
  }
  const checked = parseMeetingPatch(
    agendaFields,
    typeof agendaFields.meetingType === "string" ? [agendaFields.meetingType] : [],
  );
  if (!checked.ok) return fail("invalid_input", "Meeting input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-meetings");
  if (!guarded.ok) return guarded;
  // ADV-C1 (round 2): the browser locks Held details/agenda, so the action
  // must too. A Held meeting's metadata changes only through a correction:
  // corrections on, a valid reason, and the rendered version. Upcoming and
  // Today meetings keep the ordinary version-checked path.
  const store = getAdminStore();
  const current = (await store.listMeetings()).find((meeting) => meeting.id === id.value);
  const reasonText =
    typeof fields.value.reason === "string" && fields.value.reason.trim()
      ? fields.value.reason
      : undefined;
  const supplied = normalizeExpectedUpdatedAt(fields.value.version);
  // Lane DAL2 item V4: a direct edit carries the version it loaded. A missing
  // version is never re-read: the store rejects it, so a writer can never
  // silently overwrite a concurrent change. This refusal is checked BEFORE the
  // correction gate so a version-less write always gets the same answer.
  if (supplied === undefined) {
    return fail("invalid_input", "This item changed. Reload and review before saving.", {
      version: "Reload and review before saving.",
    });
  }
  if (current && meetingStatus(current.date) === "Held") {
    const settings = await store.getAdminSettings();
    const reason = parseReasonText(fields.value.reason);
    if (!settings.allowCorrections || !reason.ok) {
      return fail(
        "invalid_input",
        "Past meetings change only through a correction with a reason. Use Correct instead of editing directly.",
        {
          ...(!settings.allowCorrections
            ? { corrections: "Turn on corrections in Settings to correct this meeting." }
            : {}),
          ...(reason.ok ? {} : { reason: "Write at least 10 characters." }),
        },
      );
    }
  }
  // ADV-C1: the validated reason travels with the write.
  const ctx: MutationCtx = { ...guarded.data };
  if (reasonText !== undefined) ctx.reason = reasonText;
  ctx.expectedUpdatedAt = supplied;
  const result = await store.updateMeeting(id.value, checked.value, ctx);
  if (result.ok || result.error.mutationApplied) revalidateMeetings();
  return result;
}

export async function setAttendanceAction(
  _previous: AdminResult<AdminMeeting> | null,
  formData: FormData,
): Promise<AdminResult<AdminMeeting>> {
  // Held first entries require a version; recorded rows also need a reason.
  // The stores enforce both policies. Today and Upcoming keep the live tally.
  const fields = parseFormData(formData, ["meetingId", "officerId", "status", "reason", "version"]);
  if (!fields.ok) return fail("invalid_input", "Attendance input is invalid.", fields.fieldErrors);
  const meetingId = parseId(fields.value.meetingId);
  if (!meetingId.ok) return fail("invalid_input", "Meeting ID is invalid.", meetingId.fieldErrors);
  const officerId = parseId(fields.value.officerId);
  if (!officerId.ok) return fail("invalid_input", "Officer ID is invalid.", officerId.fieldErrors);
  const status = parseAttendanceStatus(fields.value.status);
  if (!status.ok) return fail("invalid_input", "Attendance status is invalid.", status.fieldErrors);
  const guarded = await guardMutation("admin-meetings");
  if (!guarded.ok) return guarded;
  const ctx: import("@/server/admin/store").MutationCtx = { ...guarded.data };
  if (typeof fields.value.reason === "string" && fields.value.reason.trim())
    ctx.reason = fields.value.reason;
  const supplied = normalizeExpectedUpdatedAt(fields.value.version);
  if (supplied !== undefined) ctx.expectedUpdatedAt = supplied;
  const result = await getAdminStore().setAttendance(
    meetingId.value,
    officerId.value,
    status.value,
    ctx,
  );
  if (result.ok || result.error.mutationApplied) revalidateMeetings();
  return result;
}

export type AttendanceBulkEntry = { officerId: string; status: string };

/**
 * MEET fix round 1 (adversary F4): ONE server call carries a whole correction
 * (many officers, one reason, one meeting version). The loop below applies
 * entries one row at a time through the store's setAttendance, which
 * re-checks the Held lock + version per row while chaining the returned
 * stamp forward — so a "mark everyone present" never fans out N concurrent
 * submissions (I2: the per-row check is deliberate, not a single read) and a
 * mid-loop failure aggregates per-officer errors instead of hiding behind
 * last-settlement-wins. Rows applied before a failure stay applied; the
 * caller reports that and reloads before retrying.
 */
export async function setAttendanceBulkAction(
  _previous: AdminResult<AdminMeeting> | null,
  formData: FormData,
): Promise<AdminResult<AdminMeeting>> {
  const fields = parseFormData(formData, ["meetingId", "entries", "reason", "version"]);
  if (!fields.ok) return fail("invalid_input", "Attendance input is invalid.", fields.fieldErrors);
  const meetingId = parseId(fields.value.meetingId);
  if (!meetingId.ok) return fail("invalid_input", "Meeting ID is invalid.", meetingId.fieldErrors);
  let decoded: unknown = null;
  try {
    decoded = JSON.parse(fields.value.entries ?? "");
  } catch {
    return fail("invalid_input", "Attendance input is invalid.", {
      entries: "Attendance changes are invalid.",
    });
  }
  if (!Array.isArray(decoded) || decoded.length === 0 || decoded.length > 100)
    return fail("invalid_input", "Attendance input is invalid.", {
      entries: "Provide between 1 and 100 attendance changes.",
    });
  const fieldErrors: Record<string, string> = {};
  const clean: { officerId: string; status: string }[] = [];
  decoded.forEach((entry, index) => {
    const record =
      typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : null;
    const officerId = record ? parseId(record.officerId) : null;
    const status = record ? parseAttendanceStatus(record.status) : null;
    if (!officerId || !officerId.ok)
      fieldErrors[`entries[${index}].officerId`] = "Officer is invalid.";
    if (!status || !status.ok) fieldErrors[`entries[${index}].status`] = "Status is invalid.";
    if (officerId && officerId.ok && status && status.ok)
      clean.push({ officerId: officerId.value, status: status.value });
  });
  if (Object.keys(fieldErrors).length > 0)
    return fail("invalid_input", "Attendance input is invalid.", fieldErrors);
  const guarded = await guardMutation("admin-meetings");
  if (!guarded.ok) return guarded;
  const supplied = normalizeExpectedUpdatedAt(fields.value.version);
  const store = getAdminStore();
  const reason = fields.value.reason?.trim();
  const current = (await store.listMeetings()).find((meeting) => meeting.id === meetingId.value);
  if (current && meetingStatus(current.date) === "Held") {
    if (supplied === undefined)
      return fail("invalid_input", "This item changed. Reload and review before saving.", {
        version: "Reload and review before saving.",
      });
    if (current.updatedAt !== supplied)
      return fail("conflict", "Someone changed this item. Reload and review.");
    const recordedIds = new Set(
      current.attendance
        .filter((entry) => entry.status !== "Not recorded")
        .map((entry) => entry.officerId),
    );
    const hasRecorded = clean.some((entry) => recordedIds.has(entry.officerId));
    if (new Set(clean.map((entry) => entry.officerId)).size !== clean.length) {
      return fail("invalid_input", "Attendance input is invalid.", {
        entries: "Provide each officer only once.",
      });
    }
    if (hasRecorded) {
      const settings = await store.getAdminSettings();
      const checkedReason = parseReasonText(reason);
      if (!settings.allowCorrections || !checkedReason.ok) {
        return fail(
          "invalid_input",
          "Past meetings change only through a correction with a reason. Use Correct instead of editing directly.",
        );
      }
    }
  }
  // Sequential, never concurrent (adversary F4): one batched write with an
  // aggregated per-officer error summary. The version stamp chains forward:
  // each row sends the stamp returned by the previous row, because a live
  // attendance write advances the meeting's updated_at. Sending the original
  // stamp to every row would self-conflict from the second row on.
  let stamp = supplied;
  let applied = 0;
  let latest: AdminMeeting | null = null;
  let firstError: AdminResult<AdminMeeting> | null = null;
  const rowErrors: Record<string, string> = {};
  for (const entry of clean) {
    const rowCtx: import("@/server/admin/store").MutationCtx = { ...guarded.data };
    if (typeof fields.value.reason === "string" && fields.value.reason.trim())
      rowCtx.reason = fields.value.reason;
    if (stamp !== undefined) rowCtx.expectedUpdatedAt = stamp;
    const row = await store.setAttendance(
      meetingId.value,
      entry.officerId,
      entry.status as Parameters<typeof store.setAttendance>[2],
      rowCtx,
    );
    if (!row.ok) {
      if (!firstError) firstError = row;
      rowErrors[entry.officerId] = row.error.message;
      break;
    }
    applied += 1;
    latest = row.data;
    const next = row.data.updatedAt;
    if (typeof next !== "string" || !next.trim()) {
      revalidateMeetings();
      return failAfterMutation(
        "upstream_error",
        "Attendance was saved but its version is unavailable. Reopen the meeting before retrying.",
      );
    }
    stamp = next;
  }
  if (applied === 0) {
    // Preserve the store taxonomy and unknown/partial completion signal.
    // A write followed by a failed reader is not a safe retry.
    if (firstError) {
      if (firstError.error.mutationApplied) revalidateMeetings();
      return firstError;
    }
    return fail(
      "invalid_input",
      "Attendance could not be saved. Review the errors and retry.",
      rowErrors,
    );
  }
  revalidateMeetings();
  if (applied < clean.length) {
    return {
      ok: false,
      error: {
        code: "invalid_input",
        message: "Some attendance changes were saved. Review the errors and retry the rest.",
        fieldErrors: rowErrors,
        mutationApplied: true,
      },
    };
  }
  if (latest) return ok(store.mode, latest);
  return fail("upstream_error", "Attendance could not be saved. Contact the administrator.");
}
