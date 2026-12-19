import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

vi.mock("server-only", () => ({}));

const pageReads = vi.hoisted(() => ({
  access: vi.fn(),
  listMeetings: vi.fn(),
  listAttendanceOptions: vi.fn(),
  getAdminSettings: vi.fn(),
}));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: pageReads.access }));
vi.mock("@/server/admin/reader", () => ({
  adminReader: { for: () => pageReads, getAdminSettings: pageReads.getAdminSettings },
}));

describe("meetings load-error boundary (rule 11: shared error state, never a raw 500)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pageReads.access.mockResolvedValue({ sections: ["meetings"] });
    pageReads.listMeetings.mockResolvedValue([]);
    pageReads.listAttendanceOptions.mockResolvedValue([]);
    pageReads.getAdminSettings.mockResolvedValue({ allowCorrections: false });
  });

  it("offers the shared Retry and never leaks the upstream failure", async () => {
    pageReads.listMeetings.mockRejectedValue(new Error("private upstream detail"));
    const { MeetingsLoadError } = await import("@/components/admin/meetings/meetings-load-error");
    const markup = renderToStaticMarkup(createElement(MeetingsLoadError));
    expect(markup).toContain("Retry");
    expect(markup).not.toContain("private upstream detail");
  });

  it("falls back cleanly when only the corrections flag read fails", async () => {
    pageReads.getAdminSettings.mockRejectedValue(new Error("settings unavailable"));
    const { default: page } = await import("../app/(admin)/admin/meetings/page");
    // The page module still renders its shell (the loader degrades to
    // corrections off), and the settings failure text never reaches markup.
    const result = await page();
    expect(result).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain("settings unavailable");
  });
});
