import { readBoundedJson } from "@/lib/auth/api-input";
import { object, text, uuid } from "@/domain/event-attendance";
import { EXCUSE_STATUSES } from "@/domain/event-excuses";
import { requireAdminSection } from "@/server/admin/permissions";
import { guardMutation } from "@/server/admin/guard";
import { getAttendanceEvent } from "@/server/event-attendance/store";
import {
  decideExcuse,
  listEventExcuses,
  listExcuseHistory,
  purgeExpiredExcuseAttachments,
  readExcuseAttachment,
} from "@/server/event-attendance/excuses";
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
export async function GET(request: Request) {
  await requireAdminSection("event-attendance");
  try {
    const url = new URL(request.url);
    const code = text(url.searchParams.get("code"), "Event code", 32);
    if (url.searchParams.has("attachment")) {
      const file = await readExcuseAttachment(code, uuid(url.searchParams.get("attachment")));
      return new Response(file.bytes, {
        headers: {
          ...headers,
          "Content-Type": file.contentType,
          "Content-Disposition": 'inline; filename="excuse-evidence"',
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Referrer-Policy": "no-referrer",
        },
      });
    }
    const history = url.searchParams.get("history");
    if (history)
      return Response.json({ events: await listExcuseHistory(code, history) }, { headers });
    const event = await getAttendanceEvent(code);
    if (!event) return Response.json({ error: "Event was not found." }, { status: 404, headers });
    const entries = await listEventExcuses(event.id);
    const id = url.searchParams.get("id");
    if (id) {
      const excuse = entries.find((e) => e.id === uuid(id));
      return Response.json(excuse ? { excuse } : { error: "Excuse was not found." }, {
        status: excuse ? 200 : 404,
        headers,
      });
    }
    const status = url.searchParams.get("status");
    if (status && !EXCUSE_STATUSES.some((s) => s === status))
      throw new Error("Choose a valid excuse status.");
    const page = Number(url.searchParams.get("page") ?? 0);
    if (!Number.isSafeInteger(page) || page < 0) throw new Error("Invalid page.");
    const filtered = entries.filter((e) => !status || e.status === status);
    return Response.json(
      {
        excuses: filtered.slice(page * 100, (page + 1) * 100),
        total: filtered.length,
        page,
        pageSize: 100,
      },
      { headers },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Excuse data is unavailable." },
      { status: 400, headers },
    );
  }
}
export async function POST(request: Request) {
  const guard = await guardMutation("admin-event-attendance");
  if (!guard.ok)
    return Response.json(
      { error: guard.error.message },
      { status: guard.error.code === "unauthorized" ? 401 : 403, headers },
    );
  try {
    const input = object(await readBoundedJson(request, 16_384));
    const code = text(input.code, "Event code", 32);
    if (input.action === "decide")
      return Response.json(await decideExcuse(code, input, guard.data.actor), { headers });
    if (
      input.action === "purge-expired-attachments" ||
      input.action === "resume-attachment-cleanup"
    )
      return Response.json(
        await purgeExpiredExcuseAttachments(
          code,
          guard.data.actor,
          input.action === "resume-attachment-cleanup",
        ),
        {
          headers,
        },
      );
    throw new Error("Unknown action.");
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Excuse decision failed." },
      { status: 400, headers },
    );
  }
}
