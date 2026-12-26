import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UpcomingMeetings } from "@/components/admin/dashboard/upcoming-meetings";
import type { AdminMeeting } from "@/domain/admin-data";

function meeting(id: string, date: string, timeLabel: string, location: string): AdminMeeting {
  return {
    id,
    title: "Budget review",
    date,
    timeLabel,
    location,
    meetingType: "Regular",
    agenda: [],
    status: "Upcoming",
    attendance: [],
  };
}

const jsdomModule = process.env.FTE_JSDOM_MODULE;

describe.skipIf(!jsdomModule)("dashboard upcoming meeting links", () => {
  async function render(meetings: AdminMeeting[], totalCount = meetings.length) {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const html = renderToStaticMarkup(createElement(UpcomingMeetings, { meetings, totalCount }));
    return JSDOM.fragment(html) as DocumentFragment;
  }

  it("opens the exact meeting and distinguishes repeated titles by date, time and room", async () => {
    const card = await render(
      [
        meeting("a&b", "2026-12-10", "9 AM", "Council room"),
        meeting("a/b", "2026-12-10", "9 AM", "Library"),
        meeting("a+b", "2026-12-10", "2 PM", "Library"),
        meeting("a b", "2026-12-11", "", " "),
      ],
      5,
    );
    const links = Array.from(card.querySelectorAll("li a"));
    expect(links.map((link) => link.textContent)).toEqual(Array(4).fill("Budget review"));
    expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
      "Budget review, 10 Dec 2026, 9 AM, Council room",
      "Budget review, 10 Dec 2026, 9 AM, Library",
      "Budget review, 10 Dec 2026, 2 PM, Library",
      "Budget review, 11 Dec 2026, No time listed",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/admin/meetings?meeting=a%26b",
      "/admin/meetings?meeting=a%2Fb",
      "/admin/meetings?meeting=a%2Bb",
      "/admin/meetings?meeting=a+b",
    ]);
    expect(
      Array.from(card.querySelectorAll('a[href="/admin/meetings"]'), (link) => link.textContent),
    ).toEqual(["All meetings", "1 more meeting scheduled"]);
  });

  it("keeps the list link but shows no meeting-specific link when empty", async () => {
    const card = await render([]);
    expect(card.querySelector('[role="status"]')?.textContent).toBe(
      "No meetings scheduled from today onward.",
    );
    const links = card.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toBe("All meetings");
    expect(links[0].getAttribute("href")).toBe("/admin/meetings");
  });
});
