import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StudentCheckIn } from "@/components/event-attendance/student-check-in";
import { AttendanceBreadcrumb } from "@/components/event-attendance/attendance-ui";
import { loadAttendancePage } from "../public-data";
export const metadata: Metadata = {
  title: "Event attendance",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const revalidate = 30;
export default async function CheckInPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const { code } = await params;
  const { mode } = await searchParams;
  let data;
  try {
    data = await loadAttendancePage(code, true);
  } catch {
    return (
      <>
        <AttendanceBreadcrumb detail="Event attendance" />
        <section className="ea-public" role="alert">
          <h1>Check-in unavailable</h1>
          <p>Please ask an officer for help or try again shortly.</p>
          <a
            className="ea-excuse-link"
            href={`/attend/${encodeURIComponent(code)}${
              mode === "pin" || mode === "registration" || mode === "excuse" ? `?mode=${mode}` : ""
            }`}
          >
            Try again
          </a>
        </section>
      </>
    );
  }
  if (!data) notFound();
  return <StudentCheckIn {...data} requestedMode={typeof mode === "string" ? mode : undefined} />;
}
