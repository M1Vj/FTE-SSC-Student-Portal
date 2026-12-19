import { officerRuntime } from "@/server/clearance/installed-runtime";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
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
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
