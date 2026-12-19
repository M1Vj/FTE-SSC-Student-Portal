import { describe, expect, it } from "vitest";
import {
  formatExpenseDate,
  formatExpenseDateShort,
  formatAuditDate,
} from "@/components/admin/finances/finances-lib";
import { formatRecordDate } from "@/components/admin/records/records-helpers";
import {
  formatMeetingDay,
  formatDateToken,
  formatMeetingDate,
} from "@/components/admin/meetings/meeting-helpers";
import { formatShortDate } from "@/components/admin/dashboard/dashboard-data";
import { formatReceived } from "@/components/admin/messages/helpers";
import { formatAdminDate } from "@/components/admin/shared/format-date";

describe("admin dates share an unpadded day, short month and year", () => {
  it.each([
    formatExpenseDate,
    formatExpenseDateShort,
    formatRecordDate,
    formatDateToken,
    formatShortDate,
  ])("formats a calendar day consistently", (format) => {
    expect(format("2026-10-04")).toBe("4 Oct 2026");
  });
  it("keeps the weekday on meeting displays", () => {
    expect(formatMeetingDay("2026-10-19")).toBe("Mon 19 Oct 2026");
    expect(formatMeetingDate("2026-10-19", "long")).toBe("Mon 19 Oct 2026");
  });
  it("uses the Manila day at UTC midnight boundaries", () => {
    expect(formatAuditDate("2026-10-03T17:00:00Z")).toBe("4 Oct 2026");
    expect(formatAdminDate("2026-12-31T20:00:00Z#revision-2")).toBe("1 Jan 2027");
  });
  it("keeps date-only values stable and refuses impossible calendar dates", () => {
    expect(formatAdminDate("2024-02-29")).toBe("29 Feb 2024");
    expect(formatAdminDate("2026-02-29")).toBe("2026-02-29");
    expect(formatAdminDate("not-a-date")).toBe("not-a-date");
    expect(formatAdminDate("2026-09-03")).toBe("3 Sep 2026");
  });
  it("keeps message times while standardizing both timestamp shapes", () => {
    expect(formatReceived("04 Oct 2026, 9:10 AM")).toBe("4 Oct 2026, 9:10 AM");
    expect(formatReceived("2026-10-04T01:10:00Z")).toBe("4 Oct 2026, 9:10 AM");
  });
});
