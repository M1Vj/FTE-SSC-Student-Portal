import { readBoundedJson } from "@/lib/auth/api-input";
import { object, studentId } from "@/domain/event-attendance";
import { excuseDeadline, excusePrivacyNotice } from "@/domain/event-excuses";
import { publicAttendance } from "@/server/event-attendance/public-metadata";
import { attendanceRate } from "@/server/event-attendance/rate";
import { appealExcuse, lookupExcuse, submitExcuse } from "@/server/event-attendance/excuses";
import { MAX_EXCUSE_BODY } from "@/server/event-attendance/excuse-attachments";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { validateStudentDetailsAgainstPlaceholders } from "@/domain/student-detail-placeholders";
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
type Context = { params: Promise<{ code: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const { code } = await context.params;
    const event = await publicAttendance(code);
    if (!event) return Response.json({ error: "Event was not found." }, { status: 404, headers });
    return Response.json(
      {
        sessions: event.sessions,
        deadline: excuseDeadline({ ...event, roster: [] }),
        attachmentRetentionDays: event.attachmentRetentionDays ?? 30,
        notice: excusePrivacyNotice(event.attachmentRetentionDays),
      },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Excuses are temporarily unavailable." },
      { status: 503, headers },
    );
  }
}
export async function POST(request: Request, context: Context) {
  try {
    const input = object(await readBoundedJson(request, MAX_EXCUSE_BODY));
    if (input.website !== "") throw new Error("Leave the website field empty.");
    const { code } = await context.params;
    const id = studentId(
      input.action === "submit" ? object(input.student).studentId : input.studentId,
    );
    if (!attendanceRate(request.headers, Date.now(), `${code}:excuses`, id))
      return Response.json(
        { error: "Too many attempts. Wait a minute and try again." },
        { status: 429, headers: { ...headers, "Retry-After": "60" } },
      );
    if (input.action === "submit") {
      const rawStudent = object(input.student);
      const settings = await getRenderedSiteSettings();
      const studentValues: Partial<Record<"studentId" | "name" | "program" | "year", string>> = {};
      for (const key of ["studentId", "name", "program", "year"] as const) {
        if (typeof rawStudent[key] === "string") studentValues[key] = rawStudent[key];
      }
      const placeholderError = validateStudentDetailsAgainstPlaceholders(
        studentValues,
        settings.studentDetailPlaceholders,
      );
      if (placeholderError) throw new Error(placeholderError.message);
      return Response.json(await submitExcuse(code, input), { status: 201, headers });
    }
    if (input.action === "status")
      return Response.json(await lookupExcuse(code, input.reference, id), { headers });
    if (input.action === "appeal")
      return Response.json(await appealExcuse(code, input), { headers });
    throw new Error("Unknown action.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Excuse could not be completed.";
    return Response.json(
      { error: message === "invalid_payload" ? "Invalid input." : message },
      { status: message.startsWith("Attendance storage is unavailable.") ? 503 : 400, headers },
    );
  }
}
