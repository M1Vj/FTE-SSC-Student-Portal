import { officerRuntime } from "@/server/clearance/installed-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const printResponseHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

function methodNotAllowed() {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: printResponseHeaders },
  );
}

export async function POST(request: Request) {
  try {
    const runtime = officerRuntime();
    if (runtime) return await runtime.print(request);
  } catch {
    /* Fail closed without disclosing student, connection or scope details. */
  }
  return Response.json(
    { error: "Clearance slip unavailable." },
    {
      status: 503,
      headers: printResponseHeaders,
    },
  );
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
