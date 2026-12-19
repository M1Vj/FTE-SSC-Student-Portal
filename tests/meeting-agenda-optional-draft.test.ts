import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { AdminMeeting } from "@/domain/admin-data";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useToast: () => vi.fn(),
}));
import { MeetingAgendaEditor } from "@/components/admin/meetings/meeting-detail-forms";

it("does not make the unsubmitted Add-item draft a required part of Save (#83)", () => {
  const meeting = {
    id: "meeting-unit",
    title: "Unit meeting",
    date: "2099-01-01",
    timeLabel: "",
    location: "",
    meetingType: "Regular",
    status: "Upcoming",
    attendance: [],
    agenda: [{ label: "Existing valid item", time: "" }],
  } as AdminMeeting;
  const html = renderToStaticMarkup(createElement(MeetingAgendaEditor, { meeting }));
  const input = html.match(/<input[^>]*id="agenda-label"[^>]*>/)?.[0];
  expect(input).toBeDefined();
  expect(input).not.toContain("required=");
  expect(input).not.toContain("minLength=");
  expect(html).toContain("Existing valid item");
});
