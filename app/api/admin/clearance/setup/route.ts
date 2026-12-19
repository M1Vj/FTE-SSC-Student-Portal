import { operatorRuntime } from "@/server/clearance/installed-runtime";
import { operatorResponseHeaders } from "@/server/clearance/operator-http";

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
    const runtime = operatorRuntime();
    if (runtime) return await runtime.handle(request);
  } catch {
    /* Fail closed without leaking connection or configuration data. */
  }
  return Response.json(
    { error: "Clearance is unavailable." },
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
