import { describe, expect, it } from "vitest";
import {
  buildMeetingPreview,
  meetingPreviewDetails,
} from "@/components/admin/meetings/meeting-preview";
import { buildSpendingPreview } from "@/components/admin/finances/spending-preview";

describe("admin local previews", () => {
  it("keeps the entered finance fields in a preview without saving them", () => {
    const result = buildSpendingPreview({
      description: "  Teaching laboratory supplies  ",
      category: "Operations",
      amount: "189.99",
      date: "2026-09-15",
      receipt: " OR-2026-045 ",
    });

    expect(result.errors).toEqual({});
    expect(result.preview).toEqual({
      description: "Teaching laboratory supplies",
      category: "Operations",
      amountCents: 18999,
      date: "2026-09-15",
      receipt: "OR-2026-045",
    });
  });

  it("rejects incomplete finance fields instead of making an empty preview", () => {
    const result = buildSpendingPreview({
      description: " ",
      category: "",
      amount: "not-a-number",
      date: "",
      receipt: "",
    });

    expect(result.preview).toBeNull();
    expect(Object.keys(result.errors).sort()).toEqual([
      "amount",
      "category",
      "date",
      "description",
      "receipt",
    ]);
  });

  it("rejects finance amounts that do not resolve to at least one whole cent", () => {
    const result = buildSpendingPreview({
      description: "Supplies",
      category: "Operations",
      amount: "0.001",
      date: "2026-09-15",
      receipt: "OR-2026-045",
    });

    expect(result.preview).toBeNull();
    expect(result.errors.amount).toContain("₱0.01");
  });

  it("retains meeting type and attendee IDs in a local schedule preview", () => {
    const attendeeIds = ["officer-1", "officer-2"];
    const preview = buildMeetingPreview(
      {
        title: "  Budget Review  ",
        date: "2026-09-26",
        time: " 4:00 PM – 6:00 PM ",
        location: " SSC Conference Hall ",
        type: "Committee Meeting",
        publish: false,
      },
      attendeeIds,
    );

    attendeeIds.push("officer-3");
    expect(preview).toEqual({
      title: "Budget Review",
      date: "26 Sep 2026",
      time: "4:00 PM – 6:00 PM",
      location: "SSC Conference Hall",
      type: "Committee Meeting",
      attendeeIds: ["officer-1", "officer-2"],
      status: "Draft",
    });
    expect(
      meetingPreviewDetails(preview, [
        { id: "officer-1", name: "Mira Cruz" },
        { id: "officer-2", name: "Jo Santos" },
      ]),
    ).toBe("Committee Meeting · Attendees: Mira Cruz, Jo Santos");
  });
});
