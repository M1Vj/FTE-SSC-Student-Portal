import { operatorResponseHeaders } from "@/server/clearance/operator-http";
import { rosterSettingsRuntime } from "@/server/clearance/roster-settings-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function methodNotAllowed() {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: operatorResponseHeaders },
  );
}

export async function POST(request: Request) {
  try {
    const app = rosterSettingsRuntime();
    if (app) return await app.handle(request);
  } catch {
    /* Fail closed without leaking connection or configuration data. */
  }
  return Response.json(
    { error: "Student roster is unavailable." },
    {
      status: 503,
      headers: operatorResponseHeaders,
    },
  );
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
