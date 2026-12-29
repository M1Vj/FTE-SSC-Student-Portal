import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth/local-auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth/local-auth")>()),
  trustedClientThrottleKey: () => "test-client",
}));
const publishedTerms = vi.hoisted(() => vi.fn(async () => [{ slug: "archived" }]));
vi.mock("@/domain/supabase-board-repository", () => ({
  publicBoardRepository: { getPublishedTerms: publishedTerms },
}));

import { POST } from "../app/api/feedback/route";
import FeedbackPage from "../app/(site)/(public)/feedback/page";
import {
  __resetFeedbackThrottleForTests,
  checkFeedbackRate,
  FEEDBACK_GLOBAL_PER_MINUTE,
  FEEDBACK_GLOBAL_PER_HOUR,
} from "@/server/admin/feedback";

describe("feedback throttle recovery", () => {
  beforeEach(__resetFeedbackThrottleForTests);
  afterEach(() => {
    vi.restoreAllMocks();
    __resetFeedbackThrottleForTests();
  });

  async function rejectedAt(now: number, seconds: number) {
    vi.spyOn(Date, "now").mockReturnValue(now);
    const response = await POST(
      new Request("https://synthetic.invalid/api/feedback", {
        method: "POST",
        body: JSON.stringify({ message: "private test message" }),
      }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe(String(seconds));
    const body = await response.text();
    expect(body).not.toMatch(/private test message|test-client|wait a minute/i);
  }

  it("rounds up a partial minute and admits the next request at the boundary", async () => {
    for (let i = 0; i < 5; i++) expect(checkFeedbackRate("test-client", 0)).toBe(true);
    await rejectedAt(42_100, 18);
    expect(checkFeedbackRate("test-client", 60_000)).toBe(true);
  });

  it("reports the longer blocking window even when minute and hour are both full", async () => {
    for (let minute = 0; minute < 6; minute++) {
      for (let i = 0; i < 5; i++)
        expect(checkFeedbackRate("test-client", minute * 60_000)).toBe(true);
    }
    await rejectedAt(300_000, 3300);
    await rejectedAt(360_001, 3240);
    expect(checkFeedbackRate("test-client", 3_600_000)).toBe(true);
  });

  it("applies the shared ceiling without charging a rejected client", async () => {
    for (let i = 0; i < FEEDBACK_GLOBAL_PER_MINUTE; i++)
      expect(checkFeedbackRate("direct", 0)).toBe(true);
    await rejectedAt(59_500, 1);
    for (let i = 0; i < 5; i++) expect(checkFeedbackRate("test-client", 60_000)).toBe(true);
  });

  it("respects the hourly ceiling for shared traffic", async () => {
    for (let i = 0; i < FEEDBACK_GLOBAL_PER_HOUR; i++) {
      const minute = Math.floor(i / FEEDBACK_GLOBAL_PER_MINUTE);
      expect(checkFeedbackRate("direct", minute * 60_000)).toBe(true);
    }
    await rejectedAt(600_000, 3000);
    expect(checkFeedbackRate("direct", 3_600_000)).toBe(true);
  });
});

it("shows Contact for the selected semester before any attempt to open the form", async () => {
  const html = renderToStaticMarkup(
    await FeedbackPage({ searchParams: Promise.resolve({ term: "archived" }) }),
  ).replace(/<noscript>.*?<\/noscript>/gs, "");
  expect(html).toContain('href="/contact?term=archived">Contact');
});

it("retains the term when verification fails but drops a known missing term", async () => {
  publishedTerms.mockRejectedValueOnce(new Error("Temporary outage"));
  const render = async (term: string) =>
    renderToStaticMarkup(await FeedbackPage({ searchParams: Promise.resolve({ term }) }));
  expect(await render("archived")).toContain('href="/contact?term=archived">Contact');
  expect(await render("missing")).toContain('href="/contact">Contact');
});
