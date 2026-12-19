import { createHash } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { readAdminAdmissionId } from "@/server/admin/admission";
import { isExplicitSandbox } from "@/server/admin/data-mode";
import { requireAdminSection } from "@/server/admin/permissions";
import { getAttendanceEvent } from "@/server/event-attendance/store";
import { publicEvent } from "@/domain/event-attendance";
import { EventScanner } from "@/components/admin/event-attendance/event-scanner";
import "../../../../../../styles/admin-event-attendance.css";
export default async function ScannerPage({ params }: { params: Promise<{ code: string }> }) {
  const access = await requireAdminSection("event-attendance");
  const admissionId = readAdminAdmissionId(access);
  if (!admissionId && !isExplicitSandbox()) {
    redirect("/access");
  }
  const event = await getAttendanceEvent((await params).code);
  const safe = event && publicEvent(event);
  if (!safe) notFound();
  const actor = createHash("sha256")
    .update(access.accountId || access.email)
    .digest("hex");
  return (
    <EventScanner
      event={{ ...safe, revision: event!.revision }}
      actor={actor}
      admissionId={admissionId}
    />
  );
}
