"use server";

import {
  MAX_ATTENDANCE_IDENTITY_FIELD_LENGTH,
  MAX_ATTENDANCE_ROSTER_ROWS,
} from "@/domain/event-attendance";
import { loadRosterForSection, loadRosterSummaryForSection } from "../settings-roster-actions";
import { ok } from "../result";

export async function loadSettingsRoster() {
  const result = await loadRosterForSection(
    "admin-event-attendance-roster",
    MAX_ATTENDANCE_ROSTER_ROWS,
  );
  if (!result.ok) return result;
  const { rows: sourceRows, ...summary } = result.data;
  const rows = [];
  const skippedIds = [];
  for (const row of sourceRows) {
    if (row.name.length > MAX_ATTENDANCE_IDENTITY_FIELD_LENGTH) skippedIds.push(row.studentId);
    else rows.push(row);
  }
  return ok(result.mode, { ...summary, rows, skippedIds });
}

export async function loadSettingsRosterSummary() {
  return loadRosterSummaryForSection("admin-event-attendance-roster");
}
