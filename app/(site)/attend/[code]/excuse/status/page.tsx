import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicAttendance } from "@/server/event-attendance/public-metadata";
import { ExcuseStatusLookup } from "@/components/event-attendance/excuse-status";
import { AttendanceBreadcrumb } from "@/components/event-attendance/attendance-ui";
export const metadata: Metadata = {
  title: "Check your excuse",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";
export default async function ExcuseStatusPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const event = await publicAttendance(code);
  if (!event || event.status === "draft") notFound();
  return (
    <>
      <AttendanceBreadcrumb detail="Excuse status" />
      <ExcuseStatusLookup event={event} />
    </>
  );
}
