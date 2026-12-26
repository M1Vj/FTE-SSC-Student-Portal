import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import EventArticlePage from "../app/(site)/(public-details)/events/[slug]/page";

const metadata = vi.hoisted(() => ({
  settings: vi.fn(),
  event: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/link", () => ({ default: "a" }));
vi.mock("@/components/public/intent-link", () => ({ default: "a" }));
vi.mock("@/components/public/event-gallery", () => ({ EventGallery: () => null }));
vi.mock("@/components/public/event-context", () => ({
  resolveEventDetail: async () => ({
    board: {
      state: "ready",
      term: { slug: "first", academicYear: "2026-2027", name: "First" },
      publication: { events: [] },
      event: {
        id: "published",
        title: "Assembly",
        slug: "assembly",
        date: "2026-12-01",
        images: [],
        article: [],
      },
    },
  }),
}));
vi.mock("@/lib/supabase/env", () => ({
  canUsePublicFixtures: () => false,
  getPublicDataMode: () => "live",
}));
vi.mock("@/server/admin/sandbox-store", () => ({ sandboxHasEvent: () => false }));
vi.mock("@/server/public/route-params", () => ({ publicRouteQuery: () => ({}) }));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: metadata.settings,
}));
vi.mock("@/server/event-attendance/public-metadata", () => ({
  cachedPublicAttendanceLinks: async () => [
    { code: "abc", publicEventId: "published", status: "closed" },
  ],
  cachedPublicAttendance: metadata.event,
}));

it("renders a records-only destination after expiry, preserves open excuses and respects visibility", async () => {
  const render = async () =>
    renderToStaticMarkup(await EventArticlePage({ params: Promise.resolve({ slug: "assembly" }) }));
  const past = {
    status: "closed",
    sessions: [{ opensAt: "2020-01-01T00:00:00Z", closesAt: "2020-01-01T01:00:00Z" }],
  };
  metadata.settings.mockResolvedValue({ showAttendance: true });
  metadata.event.mockResolvedValue(past);
  const html = await render();
  expect(html).toContain('href="/attend/abc?mode=registration"');
  expect(html).toContain("Check attendance or excuse status");
  expect(html).not.toContain("Attendance and excuses");
  metadata.event.mockResolvedValue({
    ...past,
    excuseDeadline: new Date(Date.now() + 60_000).toISOString(),
  });
  expect(await render()).toContain("Attendance and excuses");
  metadata.settings.mockResolvedValue({ showAttendance: false });
  expect(await render()).not.toContain("/attend/abc");
});
