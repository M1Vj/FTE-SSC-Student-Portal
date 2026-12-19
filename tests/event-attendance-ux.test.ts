import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { walkinReason } from "../src/domain/event-attendance";
import {
  plainResult,
  scannerSyncStatus,
  VIBRATION,
} from "../src/components/admin/event-attendance/scanner-feedback";

describe("help-desk walk-ins", () => {
  it("requires the physical school ID check", () => {
    expect(() => walkinReason("no-phone", "", false)).toThrow("physical school ID");
  });
  it("requires a known reason and details for Other", () => {
    expect(() => walkinReason("bogus", "", true)).toThrow("Choose why");
    expect(() => walkinReason("other", "x", true)).toThrow("few words");
    expect(walkinReason("other", "Lost pass on the bus", true)).toBe(
      "Walk-in: Other (Lost pass on the bus). School ID checked.",
    );
  });
  it("produces an audited reason for the common case", () => {
    expect(walkinReason("no-phone", "", true)).toBe(
      "Walk-in: No phone or dead battery. School ID checked.",
    );
  });
});

describe("scanner feedback", () => {
  it("distinguishes synced scans from scans that still need review", () => {
    expect(
      scannerSyncStatus([
        { status: "accepted" },
        { status: "already recorded" },
        { status: "rejected" },
        { status: "needs review" },
      ]),
    ).toBe("Synced: 1 accepted · 1 already recorded. Needs review: 2.");
    expect(scannerSyncStatus([{ status: "needs review" }])).toBe("Needs review: 1.");
    expect(scannerSyncStatus([])).toBe("Waiting to sync saved scans.");
  });
  it("gives success and failure different vibration patterns", () => {
    expect(VIBRATION.recorded).not.toEqual(VIBRATION.error);
    expect(VIBRATION.duplicate).not.toEqual(VIBRATION.recorded);
  });
  it("turns slash-list errors into a plain message with a next step", () => {
    expect(plainResult("Not registered / revoked / wrong event.", "AM In")).toEqual({
      message: "This pass doesn't work for this event.",
      hint: "Send the student to the help desk with their school ID.",
    });
    expect(plainResult("Check-in is outside the session window or closed.", "AM In").message).toBe(
      "AM In is closed. Scans aren't counted.",
    );
  });
});
