import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";
vi.mock("server-only", () => ({}));
vi.mock("@/components/admin/officers/officer-photo", () => ({ OfficerPhoto: () => null }));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  DialogStack: ({ stack }: { stack: { current: { body: ReactNode } } }) => stack.current.body,
  HelpTip: () => null,
  useUnsavedChangesGuard: () => undefined,
}));
import { OfficerSheet } from "@/components/admin/officers/officer-sheet";

function render(active: boolean, meetings: AdminMeeting[]) {
  return renderToStaticMarkup(
    createElement(OfficerSheet, {
      officer: { id: "A", name: "Example officer", active } as AdminOfficer,
      meetings,
      canViewMeetings: true,
      committees: [],
      positions: [],
      lastStatusChange: null,
      onStatusChange: () => undefined,
      onClose: () => undefined,
    }),
  );
}
const meetings = Array.from({ length: 12 }, (_, i) => ({
  id: `meeting-${i}`,
  title: `Recorded session ${i}`,
  date: `2026-09-${String(i + 1).padStart(2, "0")}`,
  timeLabel: "",
  location: "",
  meetingType: "Regular",
  agenda: [],
  status: "Held",
  attendance: [{ officerId: "A", name: "Example officer", status: "Present" }],
})) as AdminMeeting[];

describe("former officer history (#80)", () => {
  it.each([true, false])("retains the newest ten recorded rows for active=%s", (active) => {
    const html = render(active, meetings);
    expect(html).toContain("Recorded session 11");
    expect(html).not.toContain("Recorded session 0<");
    expect(html.match(/class="admin-officers-history__meeting"/g)).toHaveLength(10);
    expect(meetings[0].id).toBe("meeting-0");
  });
  it.each([true, false])("uses a factual empty state for active=%s", (active) => {
    const rows = [
      {
        ...meetings[0],
        attendance: [
          { officerId: "B", name: "Other officer", status: "Present" },
          { officerId: "A", name: "Example officer", status: "Not recorded" },
        ],
      },
    ] as AdminMeeting[];
    expect(render(active, rows)).toContain("No recorded attendance yet");
  });
});
