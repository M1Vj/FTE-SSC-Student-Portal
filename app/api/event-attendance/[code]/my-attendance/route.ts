import { readBoundedJson } from "@/lib/auth/api-input";
import { object } from "@/domain/event-attendance";
import { attendanceRate } from "@/server/event-attendance/rate";
import { myAttendance } from "@/server/event-attendance/passes";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const input = object(await readBoundedJson(request, 2048));
    const { code } = await context.params;
    const token = typeof input.token === "string" ? input.token : "";
    if (!attendanceRate(request.headers, Date.now(), code, `my:${token.slice(-16)}`))
      return Response.json(
        { error: "Too many checks. Wait a minute and try again." },
        { status: 429, headers: { ...headers, "Retry-After": "60" } },
      );
    return Response.json(await myAttendance(code, input.token), { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const unavailable = message === "Attendance storage is unavailable.";
    return Response.json(
      {
        error: unavailable
          ? "Attendance can't be checked right now. Try again shortly."
          : message.startsWith("We couldn't find this pass") || message === "Event was not found."
            ? message
            : "Attendance can't be checked right now. Try again shortly.",
      },
      { status: unavailable ? 503 : 400, headers },
    );
  }
}
