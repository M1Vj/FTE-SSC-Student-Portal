import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  validateMeetingCreationDate,
  recordedMeetingHref,
  filterMeetings,
} from "@/components/admin/meetings/meeting-helpers";
import { parseCreateMeeting } from "@/server/admin/validation";
import { meetingStatus } from "@/server/admin/store";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { MeetingScheduleDialog } from "@/components/admin/meetings/meeting-schedule-dialog";

const today = "2026-11-02";
describe("recording previous meetings", () => {
  it.each(["2026-11-01", "2026-01-01", "2024-02-29", today])(
    "accepts a real earlier or current Manila date %s",
    (date) => {
      expect(validateMeetingCreationDate(date, today, "past")).toBeUndefined();
      expect(
        parseCreateMeeting({
          title: "Council session",
          date,
          timeLabel: "",
          location: "",
          meetingType: "Regular",
        }).ok,
      ).toBe(true);
    },
  );
  it.each(["", "2026-02-30", "2026-13-01", "not-a-date", "2026-11-03"])(
    "rejects missing, impossible or future historical dates %s",
    (date) => {
      expect(validateMeetingCreationDate(date, today, "past")).toBeDefined();
    },
  );
  it("keeps future scheduling behavior separate", () => {
    expect(validateMeetingCreationDate("2026-11-01", today, "schedule")).toBe(
      "Date must be today or later",
    );
    expect(validateMeetingCreationDate("2026-11-03", today, "schedule")).toBeUndefined();
  });
  it("keeps date-derived status and the Manila midnight boundary", () => {
    expect(meetingStatus("2026-11-01", new Date("2026-11-01T15:59:59Z"))).toBe("Today");
    expect(meetingStatus("2026-11-01", new Date("2026-11-01T16:00:00Z"))).toBe("Held");
    expect(meetingStatus(today, new Date("2026-11-01T16:00:00Z"))).toBe("Today");
  });
  it("opens the saved record without incompatible previous filters", () => {
    const href = recordedMeetingHref({ id: "MEET-unit", date: "2026-11-01" });
    const params = new URL(href, "https://example.test").searchParams;
    expect(params.get("meeting")).toBe("MEET-unit");
    expect(params.get("date")).toBe("2026-11-01");
    expect(params.get("when")).toBe("all");
    expect(params.has("q")).toBe(false);
    expect(params.has("type")).toBe(false);
    expect(params.has("status")).toBe(false);
    expect(
      filterMeetings(
        [
          {
            id: "MEET-unit",
            title: "Council",
            date: "2026-11-01",
            location: "",
            timeLabel: "",
            meetingType: "Regular",
            agenda: [],
            status: "Held",
            attendance: [],
          },
        ],
        { q: "", when: "all", date: params.get("date"), types: [] },
        today,
      ),
    ).toHaveLength(1);
  });
  it("does not invent hours and explains historical record limitations", () => {
    const html = renderToStaticMarkup(
      createElement(MeetingScheduleDialog, {
        open: true,
        onOpenChange: () => {},
        today,
        initialDate: "",
        mode: "past",
        onCreated: () => {},
      }),
    );
    expect(html).toContain("Record past meeting");
    expect(html).toContain("current academic term");
    expect(html).toContain("Not recorded");
    expect(html).toContain("Asia/Manila");
    expect(html).toContain("Minutes and attachments belong in Records");
    const date = html.match(/<input[^>]*id="meeting-date"[^>]*>/)?.[0];
    expect(date).toContain('max="2026-11-02"');
    expect(date).not.toContain("min=");
    expect(html.match(/<input[^>]*id="meeting-startTime"[^>]*>/)?.[0]).toContain('value=""');
    expect(html.match(/<input[^>]*id="meeting-endTime"[^>]*>/)?.[0]).toContain('value=""');
  });
  it("keeps the schedule dialog's defaults and lower date bound", () => {
    const html = renderToStaticMarkup(
      createElement(MeetingScheduleDialog, {
        open: true,
        onOpenChange: () => {},
        today,
        onCreated: () => {},
      }),
    );
    expect(html).toContain('min="2026-11-02"');
    expect(html).toContain('value="16:00"');
    expect(html).toContain('value="18:00"');
  });
});
