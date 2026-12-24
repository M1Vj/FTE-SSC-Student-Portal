import type { ExcuseStatus } from "@/domain/event-excuses";

const manila = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const manilaTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  hour: "numeric",
  minute: "2-digit",
});
const manilaDay = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
});
const adminDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Manila",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const adminTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "Oct 24, 2026, 8:00 AM PHT". Empty for missing or invalid input. */
export function formatManila(iso: string | number | undefined | null) {
  if (iso === undefined || iso === null || iso === "") return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return `${manila.format(date)} PHT`;
}

/** "8:00 AM" in Manila. */
export const formatManilaTime = (iso: string) => manilaTime.format(new Date(iso));

/** "Oct 24, 8:00–9:00 AM" for a session window. */
export function formatSessionWindow(opensAt: string, closesAt: string) {
  const open = new Date(opensAt);
  const close = new Date(closesAt);
  if (!Number.isFinite(open.getTime()) || !Number.isFinite(close.getTime())) return "";
  const start = manilaDay.format(open);
  const end = manilaDay.format(close);
  return `${start}, ${manilaTime.format(open)}–${start === end ? "" : end + ", "}${manilaTime.format(close)}`;
}

/** "23 Oct 2026 · 8:00–10:00 AM" for admin screens; day-first, shared meridiem. */
export function formatAdminSessionWindow(opensAt: string, closesAt: string) {
  const open = new Date(opensAt);
  const close = new Date(closesAt);
  if (!Number.isFinite(open.getTime()) || !Number.isFinite(close.getTime())) return "";
  const day = (date: Date) => adminDay.format(date);
  const time = (date: Date) => {
    const parts = adminTime.formatToParts(date);
    const hour = parts.find((part) => part.type === "hour")?.value ?? "";
    const minute = parts.find((part) => part.type === "minute")?.value ?? "";
    const period = parts.find((part) => part.type === "dayPeriod")?.value ?? "";
    return { clock: `${hour}:${minute}`, period };
  };
  const start = time(open);
  const end = time(close);
  if (day(open) !== day(close)) {
    return `${day(open)} · ${start.clock} ${start.period}–${day(close)} · ${end.clock} ${end.period}`;
  }
  return start.period === end.period
    ? `${day(open)} · ${start.clock}–${end.clock} ${end.period}`
    : `${day(open)} · ${start.clock} ${start.period}–${end.clock} ${end.period}`;
}

/** ISO instant to a `datetime-local` value in Manila time (UTC+8, no DST). */
export function toManilaInput(iso: string | undefined) {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  return new Date(time + 8 * 3600_000).toISOString().slice(0, 16);
}

/** `datetime-local` value read as Manila time, returned as an offset ISO string. */
export function fromManilaInput(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+08:00` : "";
}

export type ExcuseTone = "warning" | "success" | "danger";
export const EXCUSE_STATUS: Record<ExcuseStatus, { label: string; tone: ExcuseTone }> = {
  Submitted: { label: "Submitted", tone: "warning" },
  Approved: { label: "Approved", tone: "success" },
  Rejected: { label: "Rejected", tone: "danger" },
  Appealed: { label: "Appealed", tone: "warning" },
  "Appeal approved": { label: "Appeal approved", tone: "success" },
  "Appeal rejected": { label: "Appeal rejected", tone: "danger" },
};

export const needsDecision = (status: ExcuseStatus) =>
  status === "Submitted" || status === "Appealed";
