import type { PreparedDevice } from "@/domain/event-pass";
import { formatAdminDate } from "../shared/format-date";

export type PreparedDeviceDisplay = PreparedDevice & { officerName?: string };

export function preparedDeviceOfficer(device: PreparedDeviceDisplay) {
  return device.officerName || "Unknown officer";
}

export function preparedDeviceShortId(device: PreparedDevice) {
  return `Device ${device.deviceId.slice(-4)}`;
}

export function preparedDeviceLabel(device: PreparedDeviceDisplay) {
  return `${preparedDeviceOfficer(device)} · ${preparedDeviceShortId(device)} · Prepared ${formatAdminDate(device.preparedAt, { time: true })}`;
}
