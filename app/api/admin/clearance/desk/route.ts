import { officerRuntime } from "@/server/clearance/installed-runtime";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    const runtime = officerRuntime();
    if (runtime) return await runtime.handle(request);
  } catch {
    /* Fail closed without leaking connection or configuration data. */
  }
  return Response.json(
    { error: "Clearance is unavailable." },
    { status: 503, headers: { "Cache-Control": "private, no-store" } },
  );
}
