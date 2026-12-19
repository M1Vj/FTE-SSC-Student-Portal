import { readBoundedJson } from "@/lib/auth/api-input";
import { object, maskedConfirmation, studentId, uuid } from "@/domain/event-attendance";
import { recordAttendance } from "@/server/event-attendance/store";
import { publicAttendance } from "@/server/event-attendance/public-metadata";
import { attendanceRate } from "@/server/event-attendance/rate";
import { registerPass } from "@/server/event-attendance/passes";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { validateStudentDetailsAgainstPlaceholders } from "@/domain/student-detail-placeholders";
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await context.params;
    const safe = await publicAttendance(code);
    return Response.json(safe ?? { error: "Event was not found." }, {
      status: safe ? 200 : 404,
      headers,
    });
  } catch {
    return Response.json(
      { error: "Check-in is temporarily unavailable." },
      { status: 503, headers },
    );
  }
}
export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const input = object(await readBoundedJson(request, 8192));
    if (input.website !== "") throw new Error("Leave the website field empty.");
    const { code } = await context.params;
    const rawStudent = object(input.student);
    const id = studentId(rawStudent.studentId);
    if (!attendanceRate(request.headers, Date.now(), code, id))
      return Response.json(
        { error: "Too many attempts. Wait a minute and try again." },
        { status: 429, headers: { ...headers, "Retry-After": "60" } },
      );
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
    if (input.action !== "self")
      return Response.json(await registerPass(code, input.student, input.credential, input), {
        headers,
      });
    const result = await recordAttendance(code, uuid(input.sessionId), input.student, "self", {
      pin: input.pin,
      noticeInput: input,
    });
    return Response.json(maskedConfirmation(result.record, result.duplicate), {
      status: 200,
      headers,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check-in failed.";
    const unavailable = message === "Attendance storage is unavailable.";
    return Response.json(
      {
        error: unavailable
          ? "Registration is temporarily unavailable. Try again shortly in this browser, or ask an officer at the attendance desk."
          : message === "invalid_payload"
            ? "Invalid input."
            : message,
      },
      { status: unavailable ? 503 : message.startsWith("Too many attempts") ? 429 : 400, headers },
    );
  }
}
