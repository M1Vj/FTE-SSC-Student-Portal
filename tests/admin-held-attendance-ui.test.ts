import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminMeeting } from "@/domain/admin-data";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/admin/actions/meetings", () => ({
  setAttendanceAction: vi.fn(),
  setAttendanceBulkAction: vi.fn(),
}));

async function render(
  status: AdminMeeting["status"],
  recorded: boolean,
  correctionAllowed = false,
) {
  const { MeetingAttendancePanel } = await import(
    "@/components/admin/meetings/meeting-attendance-panel"
  );
  return renderToStaticMarkup(
    createElement(MeetingAttendancePanel, {
      meeting: {
        id: "held",
        title: "Held",
        date: "2020-01-01",
        timeLabel: "",
        location: "",
        meetingType: "Regular",
        agenda: [],
        status,
        attendance: recorded ? [{ officerId: "b", status: "Late", name: "Officer B" }] : [],
        updatedAt: "2026-10-01T00:00:00Z",
      },
      officers: [
        { id: "a", name: "Officer A", position: "President", committee: "" },
        { id: "b", name: "Officer B", position: "Secretary", committee: "" },
      ],
      version: "2026-10-01T00:00:00Z",
      correctionAllowed,
      onSaved: () => {},
    }),
  );
}

describe("Held first-entry controls", () => {
  it("offers normal controls and no reason or lock note when all officers are blank", async () => {
    const html = await render("Held", false);
    expect(html.match(/role="radio"/g)).toHaveLength(8);
    expect(html).not.toContain("meetings-attendance-lock");
    expect(html).not.toContain("textarea");
  });
  it("keeps recorded officers locked while blanks have normal controls", async () => {
    const html = await render("Held", true);
    expect(html.match(/role="radio"/g)).toHaveLength(4);
    expect(html).toContain('aria-label="Attendance for Officer A"');
    expect(html).not.toContain('aria-label="Attendance for Officer B"');
    expect(html).toContain(
      "Recorded attendance is locked. Turn on corrections in Settings to change it.",
    );
  });
  it("keeps the existing correction entry alongside blank controls", async () => {
    const html = await render("Held", true, true);
    expect(html).toContain("Correct attendance…");
    expect(html.match(/role="radio"/g)).toHaveLength(4);
  });
  it.each(["Today", "Upcoming"] as const)("keeps %s rosters editable", async (status) => {
    const html = await render(status, true);
    expect(html.match(/role="radio"/g)).toHaveLength(8);
    expect(html).not.toContain("meetings-attendance-lock");
  });
});
