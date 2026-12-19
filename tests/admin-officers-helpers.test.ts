import { describe, expect, it } from "vitest";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";
import {
  averageAttendance,
  filterAndSortOfficers,
  officerAttendance,
  paginateOfficers,
  officerPageSizeForWidth,
  officersHref,
} from "@/components/admin/officers/officers-helpers";

const officer: AdminOfficer = {
  id: "officer-1",
  name: "Ari Calder",
  position: "President",
  committee: "Executive Committee",
  email: "ari@example.edu",
  officeHours: "Tue 1–3 PM",
  active: true,
  sortOrder: 1,
  present: 0,
  late: 0,
  excused: 0,
  unexcused: 0,
  attended: 0,
  total: 0,
  percentage: 0,
};

function meeting(
  id: string,
  date: string,
  status: AdminMeeting["attendance"][number]["status"],
): AdminMeeting {
  return {
    id,
    title: `Meeting ${id}`,
    date,
    timeLabel: "9:00 AM",
    location: "Campus",
    meetingType: "Regular",
    agenda: [],
    status: "Held",
    attendance: [{ officerId: officer.id, name: officer.name, status }],
  };
}

describe("officers helpers", () => {
  it("counts Present and Late while excluding meetings that were not recorded", () => {
    const meetings = [
      meeting("1", "2026-08-01", "Present"),
      meeting("2", "2026-08-08", "Present"),
      meeting("3", "2026-08-15", "Present"),
      meeting("4", "2026-08-22", "Late"),
      meeting("5", "2026-08-29", "Not recorded"),
      meeting("6", "2026-09-05", "Not recorded"),
    ];

    expect(officerAttendance(officer.id, meetings)).toEqual({
      attended: 4,
      recorded: 4,
      percentage: 100,
    });
    expect(averageAttendance([officer], meetings)).toBe(100);
  });

  it("returns no percentage when there are no recorded meetings", () => {
    expect(officerAttendance(officer.id, [meeting("1", "2026-08-01", "Not recorded")])).toEqual({
      attended: 0,
      recorded: 0,
      percentage: null,
    });
  });

  it("filters former officers only when requested and searches email and committee", () => {
    const former = { ...officer, id: "officer-2", name: "Mika Vale", active: false };
    expect(
      filterAndSortOfficers([officer, former], [], {
        query: "example.edu",
        committee: "all",
        includeFormer: false,
        sort: "name",
      }),
    ).toEqual([officer]);
    expect(
      filterAndSortOfficers([officer, former], [], {
        query: "executive",
        committee: "all",
        includeFormer: true,
        sort: "name",
      }),
    ).toEqual([officer, former]);
    expect(
      filterAndSortOfficers([officer, former], [], {
        query: "",
        committee: "all",
        includeFormer: false,
        sort: "name",
      }),
    ).toEqual([officer]);
  });

  it("paginates ten rows and clamps invalid page values", () => {
    const officers = Array.from({ length: 23 }, (_, index) => ({ ...officer, id: String(index) }));
    expect(paginateOfficers(officers, 1)).toHaveLength(10);
    expect(paginateOfficers(officers, 3)).toHaveLength(3);
    expect(paginateOfficers(officers, 99)).toHaveLength(3);
    expect(paginateOfficers(officers, 0)).toHaveLength(10);
  });

  it("unions committee choices, keeps former filtering and searches normalized text", () => {
    const second = {
      ...officer,
      id: "officer-2",
      name: "Mika Vale",
      email: "mika@example.edu",
      committee: "Finance",
    };
    const third = { ...officer, id: "officer-3", active: false, committee: "Other" };
    const input = [officer, second, third];
    expect(
      filterAndSortOfficers(input, [], {
        query: "",
        committee: [officer.committee, second.committee],
        includeFormer: true,
        sort: "name",
      }),
    ).toEqual([officer, second]);
    expect(
      filterAndSortOfficers(input, [], {
        query: "Ａｒｉ",
        committee: [],
        includeFormer: false,
        sort: "name",
      }),
    ).toEqual([officer]);
    expect(input.map((entry) => entry.id)).toEqual(["officer-1", "officer-2", "officer-3"]);
  });

  it("puts officers with no attendance last in both attendance directions", () => {
    const unknown = { ...officer, id: "unknown", name: "AAA unknown" };
    const absent = { ...officer, id: "absent", name: "Absent officer" };
    const meetings = [
      {
        ...meeting("1", "2026-08-01", "Present"),
        attendance: [
          { officerId: officer.id, name: officer.name, status: "Present" as const },
          { officerId: absent.id, name: absent.name, status: "Unexcused" as const },
        ],
      },
    ];
    const defaults = { query: "", committee: [], includeFormer: false };
    expect(
      filterAndSortOfficers([unknown, officer, absent], meetings, {
        ...defaults,
        sort: "attendance-asc",
      }).map((entry) => entry.id),
    ).toEqual(["absent", "officer-1", "unknown"]);
    expect(
      filterAndSortOfficers([unknown, officer, absent], meetings, {
        ...defaults,
        sort: "attendance-desc",
      }).map((entry) => entry.id),
    ).toEqual(["officer-1", "absent", "unknown"]);
  });

  it("uses 25 desktop rows and 10 phone rows consistently", () => {
    const input = Array.from({ length: 61 }, (_, index) => ({ ...officer, id: String(index) }));
    expect(officerPageSizeForWidth(768)).toBe(25);
    expect(officerPageSizeForWidth(767)).toBe(10);
    expect(paginateOfficers(input, 2, 25).map((entry) => entry.id)).toEqual(
      Array.from({ length: 25 }, (_, index) => String(index + 25)),
    );
    expect(paginateOfficers(input, 99, 10)).toHaveLength(1);
  });

  it("preserves foreign URL keys and replaces a committee union while resetting page", () => {
    const url = new URL(
      officersHref(
        "page=3&id=A&foreign=kept&committee=Old",
        { committee: ["Executive Committee", "Finance"], q: "Mara" },
        true,
      ),
      "http://localhost:3002",
    );
    expect(url.searchParams.getAll("committee")).toEqual(["Executive Committee", "Finance"]);
    expect(url.searchParams.get("foreign")).toBe("kept");
    expect(url.searchParams.get("id")).toBe("A");
    expect(url.searchParams.has("page")).toBe(false);
    expect(url.searchParams.get("q")).toBe("Mara");
  });
});
