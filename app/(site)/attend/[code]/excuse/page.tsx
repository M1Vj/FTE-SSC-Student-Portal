import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StudentCheckIn } from "@/components/event-attendance/student-check-in";
import { loadAttendancePage } from "../../public-data";
export const metadata: Metadata = {
  title: "Submit an excuse",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";
export default async function ExcusePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const data = await loadAttendancePage(code, false);
  if (!data) notFound();
  return <StudentCheckIn {...data} requestedMode="excuse" focusOnLoad={false} />;
}
