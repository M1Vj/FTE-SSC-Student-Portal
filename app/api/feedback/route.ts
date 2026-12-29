import { after, NextResponse } from "next/server";
import { headers } from "next/headers";
import { readBoundedJson } from "@/lib/auth/api-input";
import { trustedClientThrottleKey } from "@/lib/auth/local-auth";
import {
  reserveFeedbackAttempt,
  notifyFeedbackReceived,
  submitPublicFeedback,
} from "@/server/admin/feedback";

const FEEDBACK_FAILURE = "We couldn't send your message. Please try again.";

function failure(status: number): NextResponse {
  return NextResponse.json({ error: FEEDBACK_FAILURE }, { status });
}

/**
 * Public feedback submission (lane DAL3b, M7). Validates like the public form,
 * throttles per trusted client address (5/min, 30/hour) under a site-wide
 * ceiling, stores with status New, and
 * notifies the council without blocking the response. Never echoes input.
 * A filled honeypot is accepted with 201 but stores nothing.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await readBoundedJson(request);
  } catch {
    return failure(400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return failure(400);
  }
  const record = body as Record<string, unknown>;
  if (typeof record.website === "string" && record.website.trim()) {
    return NextResponse.json({ ok: true }, { status: 201 });
  }
  const requestHeaders = await headers();
  const key = trustedClientThrottleKey(
    requestHeaders.get("x-forwarded-for"),
    requestHeaders.get("x-real-ip"),
  );
  const retryAfter = reserveFeedbackAttempt(key);
  if (retryAfter > 0) {
    return NextResponse.json(
      { error: "Too many messages. Please try again later." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }
  const result = await submitPublicFeedback({
    name: record.name,
    email: record.email,
    topic: record.topic,
    message: record.message,
  });
  if (!result.ok) {
    return failure(result.error.code === "upstream_error" ? 503 : 400);
  }
  after(() => notifyFeedbackReceived(result.data));
  return NextResponse.json({ ok: true }, { status: 201 });
}
