import { formatAdminDate } from "./format-date";

export function parseMeetingDate(
  input: string,
): { day: number; month: number; year: number } | null {
  const m = input.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (!m) return null;
  const months: Record<string, number> = {
    jan: 0,
    feb: 1,
    mar: 2,
    apr: 3,
    may: 4,
    jun: 5,
    jul: 6,
    aug: 7,
    sep: 8,
    sept: 8,
    oct: 9,
    nov: 10,
    dec: 11,
  };
  const month =
    months[m[2].slice(0, 4).toLowerCase().slice(0, 3)] ?? months[m[2].slice(0, 3).toLowerCase()];
  if (month === undefined) return null;
  return { day: Number(m[1]), month, year: Number(m[3]) };
}

export function toISODate(input: string): string {
  const p = parseMeetingDate(input);
  if (!p) return "";
  return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function formatDateInput(iso: string): string {
  return formatAdminDate(iso);
}

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
