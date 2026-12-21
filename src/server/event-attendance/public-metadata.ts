import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { publicEvent, type AttendanceEvent } from "@/domain/event-attendance";
import type { ServiceAttendanceLink } from "@/domain/student-services";
import { cachePublicRead } from "@/server/public/cache";
import { PUBLIC_ATTENDANCE_LINKS_TAG } from "@/server/public/cache-tags";
import { database, getAttendanceEvent, listPublicAttendanceLinks } from "./store";
import { attendanceNoticeToken } from "./notice-submission";
export { listPublicAttendanceLinks };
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
  { revalidate: 30, tags: [PUBLIC_ATTENDANCE_LINKS_TAG] },
);

const cachedLiveAttendanceLinks = cachePublicRead(
  "public-attendance-links-v1",
  [PUBLIC_ATTENDANCE_LINKS_TAG],
  listPublicAttendanceLinks,
);

function isMissingVitestIncrementalCache(error: unknown): boolean {
  return (
    Boolean(process.env.VITEST) &&
    error instanceof Error &&
    error.message.startsWith("Invariant: incrementalCache missing")
  );
}

async function readPublicAttendanceLinks(): Promise<ServiceAttendanceLink[]> {
  if (!database()) return listPublicAttendanceLinks();
  try {
    return await cachedLiveAttendanceLinks();
  } catch (error) {
    if (isMissingVitestIncrementalCache(error)) return listPublicAttendanceLinks();
    throw error;
  }
}

export const cachedPublicAttendanceLinks = cache(readPublicAttendanceLinks);
