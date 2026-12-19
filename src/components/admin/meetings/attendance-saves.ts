import type { AdminAttendanceStatus, AdminMeeting } from "@/domain/admin-data";
import type { AdminResult } from "@/server/admin/result";

export type AttendanceChange = { officerId: string; status: AdminAttendanceStatus };

/** Stop at the first rejected chunk. A partial write must remain a failure,
 * so the caller keeps its draft and asks for a fresh reader version. */
export async function runAttendanceBatches(
  entries: readonly AttendanceChange[],
  version: string,
  submit: (
    chunk: readonly AttendanceChange[],
    version: string,
  ) => Promise<AdminResult<AdminMeeting>>,
): Promise<AdminResult<AdminMeeting>> {
  if (entries.length === 0 || !version.trim()) {
    return {
      ok: false,
      error: { code: "invalid_input", message: "Reload and review before saving attendance." },
    };
  }
  let latest: Extract<AdminResult<AdminMeeting>, { ok: true }> | null = null;
  let stamp = version;
  for (let start = 0; start < entries.length; start += 100) {
    const result = await submit(entries.slice(start, start + 100), stamp);
    if (!result.ok) {
      if (!latest && !result.error.mutationApplied) return result;
      return {
        ok: false,
        error: {
          ...result.error,
          mutationApplied: true,
          message: `Some attendance changes were saved. ${result.error.message} Reopen the meeting to reload before retrying.`,
        },
      };
    }
    latest = result;
    const next = result.data.updatedAt;
    if (typeof next !== "string" || !next.trim()) {
      return {
        ok: false,
        error: {
          code: "upstream_error",
          message:
            "Attendance was saved but its version is unavailable. Reopen the meeting before retrying.",
          mutationApplied: true,
        },
      };
    }
    stamp = next;
  }
  return latest!;
}
