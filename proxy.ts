// Public-story existence guard. Admin authentication stays in the admin layout.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { DURABLE_PROJECT_IDENTITIES } from "@/domain/public-board-fixture";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { eventRouteAvailability } from "@/server/public/event-route-availability";

const durableProjectSlugs = new Set(DURABLE_PROJECT_IDENTITIES.map((project) => project.slug));

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const terms = request.nextUrl.searchParams.getAll("term");
  const publicPage =
    /^\/(?:projects(?:\/[^/]+)?|events(?:\/[^/]+)?|privacy|terms|contact)?\/?$/.test(pathname);
  if (publicPage && terms.length) {
    const destination = request.nextUrl.clone();
    const term =
      terms.length > 1
        ? "__multiple"
        : terms[0] && ![".", "..", "__multiple"].includes(terms[0])
          ? terms[0]
          : "__unknown";
    destination.pathname = `/publication/${encodeURIComponent(term)}${pathname === "/" ? "" : pathname}`;
    destination.searchParams.delete("term");
    return NextResponse.rewrite(destination);
  }
  if (process.env.NODE_ENV === "production") return NextResponse.next();
  const match = request.nextUrl.pathname.match(/^\/(projects|events)\/([^/]+)\/?$/);
  if (match?.[1] === "events") {
    const status = await eventRouteAvailability(request, match[2]);
    if (status === 404)
      return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
    if (status === 503)
      return new NextResponse("Event information is temporarily unavailable.", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    return NextResponse.next();
  }
  if (match && !isSupabaseConfigured() && !durableProjectSlugs.has(match[2])) {
    return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/projects/:path*", "/events/:path*", "/privacy", "/terms", "/contact"],
};
