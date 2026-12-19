import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";

export const OFFICER_SORT_OPTIONS = [
  { value: "public-order", label: "Public order" },
  { value: "name", label: "Name A–Z" },
  { value: "name-desc", label: "Name Z–A" },
  { value: "position", label: "Position" },
  { value: "attendance-desc", label: "Attendance high to low" },
  { value: "attendance-asc", label: "Attendance low to high" },
] as const;

export type OfficerSort = (typeof OFFICER_SORT_OPTIONS)[number]["value"];

export function parseOfficerSort(value: string | null): OfficerSort {
  return OFFICER_SORT_OPTIONS.find((option) => option.value === value)?.value ?? "public-order";
}

export function officerPageSizeForWidth(width: number): 10 | 25 {
  return width < 768 ? 10 : 25;
}

export function officersHref(
  current: string,
  patch: Record<string, string | readonly string[] | null>,
  resetPage = false,
): string {
  const params = new URLSearchParams(current);
  for (const [key, value] of Object.entries(patch)) {
    params.delete(key);
    if (Array.isArray(value)) value.forEach((item) => params.append(key, item));
    else if (typeof value === "string" && value !== "") params.set(key, value);
  }
  if (resetPage) params.delete("page");
  const text = params.toString();
  return text ? `/admin/officers?${text}` : "/admin/officers";
}

export type AttendanceSummary = {
  attended: number;
  recorded: number;
  percentage: number | null;
};

export function officerAttendance(
  officerId: string,
  meetings: readonly AdminMeeting[],
): AttendanceSummary {
  let attended = 0;
  let recorded = 0;

  for (const meeting of meetings) {
    const row = meeting.attendance.find((entry) => entry.officerId === officerId);
    if (!row || row.status === "Not recorded") continue;
    recorded += 1;
    if (row.status === "Present" || row.status === "Late") attended += 1;
  }

  return {
    attended,
    recorded,
    percentage: recorded === 0 ? null : Math.round((attended / recorded) * 100),
  };
}

export function averageAttendance(
  officers: readonly AdminOfficer[],
  meetings: readonly AdminMeeting[],
): number | null {
  const activeIds = new Set(
    officers.filter((officer) => officer.active).map((officer) => officer.id),
  );
  let attended = 0;
  let recorded = 0;

  for (const meeting of meetings) {
    for (const row of meeting.attendance) {
      if (!activeIds.has(row.officerId) || row.status === "Not recorded") continue;
      recorded += 1;
      if (row.status === "Present" || row.status === "Late") attended += 1;
    }
  }

  return recorded === 0 ? null : Math.round((attended / recorded) * 100);
}

export function filterAndSortOfficers(
  officers: readonly AdminOfficer[],
  meetings: readonly AdminMeeting[],
  filters: {
    query: string;
    committee: string | readonly string[];
    includeFormer: boolean;
    sort: OfficerSort;
  },
): AdminOfficer[] {
  const query = filters.query.normalize("NFKC").trim().toLocaleLowerCase();
  const summaries = new Map(
    officers.map((officer) => [officer.id, officerAttendance(officer.id, meetings)]),
  );
  const filtered = officers.filter((officer) => {
    if (!filters.includeFormer && !officer.active) return false;
    const selected =
      typeof filters.committee === "string"
        ? filters.committee === "all"
          ? []
          : [filters.committee]
        : filters.committee;
    if (selected.length > 0 && !selected.includes(officer.committee)) return false;
    if (!query) return true;
    return [officer.name, officer.position, officer.committee, officer.email ?? ""].some((value) =>
      value.normalize("NFKC").toLocaleLowerCase().includes(query),
    );
  });

  return filtered.sort((left, right) => {
    if (filters.sort === "public-order") return left.sortOrder - right.sortOrder;
    if (filters.sort === "name-desc") return right.name.localeCompare(left.name);
    if (filters.sort === "position")
      return left.position.localeCompare(right.position) || left.name.localeCompare(right.name);
    if (filters.sort === "attendance-desc" || filters.sort === "attendance-asc") {
      const leftPercentage = summaries.get(left.id)?.percentage ?? -1;
      const rightPercentage = summaries.get(right.id)?.percentage ?? -1;
      if (leftPercentage < 0 && rightPercentage >= 0) return 1;
      if (rightPercentage < 0 && leftPercentage >= 0) return -1;
      const direction = filters.sort === "attendance-desc" ? -1 : 1;
      return (leftPercentage - rightPercentage) * direction || left.name.localeCompare(right.name);
    }
    return left.name.localeCompare(right.name);
  });
}

export function officerPageCount(count: number, pageSize = 10): number {
  return Math.max(1, Math.ceil(Math.max(0, count) / pageSize));
}

export function officerEmptyState(
  totalOfficers: number,
  matchingOfficers: number,
): "empty" | "no-match" | null {
  if (matchingOfficers > 0) return null;
  return totalOfficers === 0 ? "empty" : "no-match";
}

export function paginateOfficers<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize = 10,
): T[] {
  const pageCount = officerPageCount(items.length, pageSize);
  const page = Number.isFinite(requestedPage)
    ? Math.min(pageCount, Math.max(1, Math.trunc(requestedPage)))
    : 1;
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = Array.from(parts[0] ?? "")[0] ?? "?";
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1] ?? "")[0] ?? "") : "";
  return `${first}${last}`.toLocaleUpperCase();
}

export function attendanceStatusLabel(
  status: AdminMeeting["attendance"][number]["status"],
): string {
  if (status === "Unexcused") return "Absent";
  return status;
}
