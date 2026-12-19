import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AdminMeeting } from "@/domain/admin-data";

const route = vi.hoisted(() => ({ query: "" }));
vi.mock("server-only", () => ({}));
vi.mock("@/components/admin/meetings/meeting-view", () => ({
  useMeetingView: () => ({ view: "list", ready: true, chooseView: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(route.query),
  usePathname: () => "/admin/meetings",
}));

async function render(meetings: AdminMeeting[], query = "") {
  route.query = query;
  const { MeetingsPageClient } = await import("@/components/admin/meetings/meetings-page-client");
  return renderToStaticMarkup(
    createElement(MeetingsPageClient, {
      meetings,
      officers: [],
      today: "2026-10-02",
      allowCorrections: false,
    }),
  );
}

describe("meeting empty and accessible row states", () => {
  it("offers a secondary scheduling action in the true empty state", async () => {
    const html = await render([]);
    expect(html).toContain("No meetings yet");
    const page = html.split("<dialog")[0];
    expect(page).toMatch(
      /<button[^>]*admin-kit-button--secondary[^>]*>[\s\S]*?<span>Schedule meeting<\/span><\/button>/,
    );
    expect(page.match(/class="[^"]*admin-kit-button--primary[^"]*"/g)).toHaveLength(1);
    // One primary per whole view: the page region carries exactly one, and no
    // OPEN dialog layer may add a second primary beside the view's own. Closed
    // dialogs render inert (native <dialog> without the open attribute), so
    // only <dialog open> layers are constrained.
    expect(page.match(/class="[^"]*admin-kit-button--primary[^"]*"/g)).toHaveLength(1);
    for (const layer of html.split("<dialog open").slice(1)) {
      expect(layer.split("</dialog>")[0]).not.toMatch(/admin-kit-button--primary/);
    }
  });

  it("gives the open schedule dialog exactly one primary and a Cancel", async () => {
    const { MeetingScheduleDialog } = await import(
      "@/components/admin/meetings/meeting-schedule-dialog"
    );
    const html = renderToStaticMarkup(
      createElement(MeetingScheduleDialog, {
        open: true,
        onOpenChange: () => {},
        today: "2026-10-02",
        onCreated: () => {},
      }),
    );
    expect(html).toContain("Schedule meeting");
    expect(html.match(/class="[^"]*admin-kit-button--primary[^"]*"/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*><span>Cancel<\/span><\/button>/);
  });

  it("offers Clear filters for filtered-empty results", async () => {
    const html = await render([], "q=missing");
    expect(html).toContain("No meetings match these filters");
    expect(html).toMatch(
      /<button[^>]*admin-kit-button--secondary[^>]*><span>Clear filters<\/span><\/button>/,
    );
  });

  it("keeps the Sort control and count header in List view", async () => {
    const html = await render([
      {
        id: "meeting-unit",
        title: "Unit meeting",
        date: "2026-10-05",
        timeLabel: "",
        location: "",
        meetingType: "Regular",
        status: "Upcoming",
        agenda: [],
        attendance: [],
        updatedAt: "2026-10-02T00:00:00Z",
      },
    ]);
    expect(html).toContain("adm-sort-button");
    expect(html).toContain("1 meeting");
  });

  it("names unset attendance for assistive technology and omits entirely unset columns", async () => {
    const html = await render([
      {
        id: "meeting-unit",
        title: "Unit meeting",
        date: "2026-10-05",
        timeLabel: "",
        location: "",
        meetingType: "Regular",
        status: "Upcoming",
        agenda: [],
        attendance: [],
        updatedAt: "2026-10-02T00:00:00Z",
      },
    ]);
    expect(html).toContain("Attendance not recorded");
    expect(html).not.toMatch(/<th[^>]*>Time<\/th>/);
    expect(html).not.toMatch(/<th[^>]*>Place<\/th>/);
  });
});
