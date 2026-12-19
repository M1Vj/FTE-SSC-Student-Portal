import { expect, it } from "vitest";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";

const { filterAndSortOfficers, parseOfficerSort } = (await import(
  process.env.OFF_HELPERS_PATH ?? "../src/components/admin/officers/officers-helpers"
)) as typeof import("@/components/admin/officers/officers-helpers");

const officer = (id: string, sortOrder = 1): AdminOfficer => ({
  id,
  name: id,
  position: "Member",
  committee: "Executive",
  officeHours: "",
  active: true,
  sortOrder,
  present: 0,
  late: 0,
  excused: 0,
  unexcused: 0,
  attended: 0,
  total: 0,
  percentage: 0,
});
it("defaults to public order and uses the server order for tied ranks", () => {
  const input = [officer("A", 2), officer("B", 2), officer("C", 1)];
  const filters = { query: "", committee: "all", includeFormer: false };
  expect(
    filterAndSortOfficers(input, [], { ...filters, sort: parseOfficerSort(null) }).map(
      ({ id }) => id,
    ),
  ).toEqual(["C", "A", "B"]);
  expect(
    filterAndSortOfficers(input, [], { ...filters, sort: parseOfficerSort("name") }).map(
      ({ id }) => id,
    ),
  ).toEqual(["A", "B", "C"]);
});

it("keeps unrecorded attendance last for either sort direction", () => {
  const input = [officer("unknown"), officer("present"), officer("absent")];
  const meetings: AdminMeeting[] = [
    {
      id: "sort-meeting",
      title: "Sort meeting",
      date: "2026-10-03",
      timeLabel: "9 AM",
      location: "Council room",
      meetingType: "Regular",
      agenda: [],
      status: "Held",
      attendance: [
        { officerId: "present", name: "present", status: "Present" },
        { officerId: "absent", name: "absent", status: "Unexcused" },
      ],
    },
  ];
  const filters = { query: "", committee: "all", includeFormer: false };
  expect(
    filterAndSortOfficers(input, meetings, { ...filters, sort: "attendance-asc" }).map(
      (row) => row.id,
    ),
  ).toEqual(["absent", "present", "unknown"]);
  expect(
    filterAndSortOfficers(input, meetings, { ...filters, sort: "attendance-desc" }).map(
      (row) => row.id,
    ),
  ).toEqual(["present", "absent", "unknown"]);
  expect(input.map((row) => row.id)).toEqual(["unknown", "present", "absent"]);
});
