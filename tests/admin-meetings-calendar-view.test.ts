import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AdminMeeting } from "@/domain/admin-data";
import { calendarDays } from "@/components/admin/meetings/calendar-helpers";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ query: "", view: "calendar" }));
vi.mock("@/components/admin/meetings/meeting-view", () => ({
  useMeetingView: () => ({ view: state.view, ready: true, chooseView: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.query),
  usePathname: () => "/admin/meetings",
}));

afterEach(() => {
  state.query = "";
  state.view = "calendar";
});

function meeting(id: string, date: string): AdminMeeting {
  return {
    id,
    title: `Calendar meeting ${id}`,
    date,
    timeLabel: "4:00 PM – 5:00 PM",
    location: "",
    meetingType: "Regular",
    status: "Upcoming",
    agenda: [],
    attendance: [],
    updatedAt: "2026-10-02T00:00:00Z",
  };
}

describe("meetings calendar view chrome", () => {
  it.each(["", "when=upcoming", "when=past", "when=all&date=2026-10-05"])(
    "shows earlier and later meetings without When or single-date filtering: %s",
    async (query) => {
      state.query = query;
      const { MeetingsPageClient } = await import(
        "@/components/admin/meetings/meetings-page-client"
      );
      const html = renderToStaticMarkup(
        createElement(MeetingsPageClient, {
          meetings: [meeting("past", "2026-10-01"), meeting("future", "2026-10-06")],
          officers: [],
          today: "2026-10-02",
        }),
      );
      expect(html).toContain("Calendar meeting past");
      expect(html).toContain("Calendar meeting future");
      expect(html.split('data-date="2026-10-01"')[1].split("gridcell")[0]).toContain(
        'data-past-empty="false"',
      );
      expect(html).not.toContain("When:");
      expect(html).not.toContain("Date:");
    },
  );

  it("still applies search and Type filters to calendar meetings", async () => {
    state.query = "q=past&type=Regular";
    const { MeetingsPageClient } = await import("@/components/admin/meetings/meetings-page-client");
    const html = renderToStaticMarkup(
      createElement(MeetingsPageClient, {
        meetings: [
          meeting("past", "2026-10-01"),
          meeting("future", "2026-10-06"),
          { ...meeting("past-special", "2026-10-01"), meetingType: "Special" },
        ],
        officers: [],
        today: "2026-10-02",
      }),
    );
    expect(html).toContain("Calendar meeting past,");
    expect(html).not.toContain("Calendar meeting future");
    expect(html).not.toContain("Calendar meeting past-special");
    expect(html).not.toContain("No meetings match your search.");
  });

  it.each([
    ["q=missing", "Clear search"],
    ["type=Special", "Clear all filters"],
  ])("places the zero-results notice above the calendar grid for %s", async (query, label) => {
    state.query = query;
    const { MeetingsPageClient } = await import("@/components/admin/meetings/meetings-page-client");
    const html = renderToStaticMarkup(
      createElement(MeetingsPageClient, {
        meetings: [meeting("past", "2026-10-01")],
        officers: [],
        today: "2026-10-02",
      }),
    );
    const gridIndex = html.indexOf('role="grid"');
    const noticeIndex = html.indexOf('class="meetings-calendar-no-matches"');
    expect(noticeIndex).toBeGreaterThan(0);
    expect(gridIndex).toBeGreaterThan(noticeIndex);
    const notice = html.slice(noticeIndex, gridIndex);
    expect(notice).toContain("No meetings match your search.");
    expect(notice).toContain(`<span>${label}</span></button>`);
  });

  it("keeps the default Upcoming filter in List view", async () => {
    state.view = "list";
    const { MeetingsPageClient } = await import("@/components/admin/meetings/meetings-page-client");
    const html = renderToStaticMarkup(
      createElement(MeetingsPageClient, {
        meetings: [meeting("past", "2026-10-01"), meeting("future", "2026-10-06")],
        officers: [],
        today: "2026-10-02",
      }),
    );
    expect(html).not.toContain("Calendar meeting past");
    expect(html).toContain("Calendar meeting future");
  });
  it.each(["2028-02-29", "2026-12-31"])(
    "preserves month and accessible day labels for %s at both widths",
    async (date) => {
      const { MeetingsCalendar } = await import("@/components/admin/meetings/meetings-calendar");
      for (const compact of [false, true]) {
        const html = renderToStaticMarkup(
          createElement(MeetingsCalendar, {
            meetings: [],
            today: date,
            initialDate: date,
            compact,
            onOpen: () => {},
            onSchedule: () => {},
          }),
        );
        const days = calendarDays(date.slice(0, 7)).flat();
        expect(html.match(/data-date=/g)).toHaveLength(days.length);
        for (const day of days) {
          const expected = new Date(`${day}T12:00:00`).toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          });
          expect(html).toContain(`aria-label="${expected}"`);
          if (compact && day === date) expect(html).toContain(`<h3>${expected}</h3>`);
        }
        const month = new Date(`${date.slice(0, 7)}-01T12:00:00`).toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
        });
        expect(html).toContain(`<h2 aria-live="polite">${month}</h2>`);
      }
    },
  );

  it("hides the list-only Sort control and count header, keeps the view toggle", async () => {
    const { MeetingsPageClient } = await import("@/components/admin/meetings/meetings-page-client");
    const html = renderToStaticMarkup(
      createElement(MeetingsPageClient, {
        meetings: [
          meeting("a", "2026-10-05"),
          meeting("b", "2026-10-06"),
          meeting("c", "2026-10-07"),
        ],
        officers: [],
        today: "2026-10-02",
        allowCorrections: false,
      }),
    );
    expect(html).not.toContain("adm-sort-button");
    expect(html).not.toContain("3 meetings");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Calendar");
  });

  it("marks out-of-month days inert for assistive technology", async () => {
    const { MeetingsCalendar } = await import("@/components/admin/meetings/meetings-calendar");
    const html = renderToStaticMarkup(
      createElement(MeetingsCalendar, {
        meetings: [],
        today: "2026-10-02",
        initialDate: "2026-10-02",
        compact: false,
        onOpen: () => {},
        onSchedule: () => {},
      }),
    );
    const outside = html.split('data-date="2026-09-28"')[1].split("gridcell")[0];
    expect(outside).toContain('tabindex="-1"');
    expect(outside).toContain('aria-disabled="true"');
    const inside = html.split('data-date="2026-10-02"')[1].split("gridcell")[0];
    expect(inside).not.toContain('aria-disabled="true"');
  });
});
