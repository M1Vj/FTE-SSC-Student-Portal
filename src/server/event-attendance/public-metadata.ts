import "server-only";
import { unstable_cache } from "next/cache";
import { publicEvent, type AttendanceEvent } from "@/domain/event-attendance";
import { database, getAttendanceEvent } from "./store";
import { attendanceNoticeToken } from "./notice-submission";
export async function publicAttendance(code: string) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) return null;
  const db = database();
  const event = db
    ? await db<AttendanceEvent | null>("rpc/public_event_attendance", "POST", { p_code: code })
    : await getAttendanceEvent(code);
  const result = event ? publicEvent(event) : null;
  return result ? { ...result, noticeToken: attendanceNoticeToken(result.privacyNotice) } : null;
}
export const cachedPublicAttendance = unstable_cache(
  publicAttendance,
  ["event-attendance-public-v4"],
  { revalidate: 30, tags: ["event-attendance-public"] },
);
