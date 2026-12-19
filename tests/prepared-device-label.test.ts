import { expect, it } from "vitest";
import { preparedDeviceLabel } from "@/components/admin/event-attendance/prepared-device-label";

it("shows an officer name, short device ID and the existing Manila date-time format", () => {
  const device = {
    eventId: "event",
    actor: "env:raw-identity",
    deviceId: "12345678-1234-1234-1234-12345678abcd",
    preparedAt: "2026-10-25T01:05:00Z",
    officerName: "Synthetic Officer",
  };
  expect(preparedDeviceLabel(device)).toBe(
    "Synthetic Officer · Device abcd · Prepared 25 Oct 2026, 9:05 AM",
  );
  expect(preparedDeviceLabel({ ...device, officerName: undefined })).toBe(
    "Unknown officer · Device abcd · Prepared 25 Oct 2026, 9:05 AM",
  );
  expect(preparedDeviceLabel(device)).not.toContain("env:");
  expect(preparedDeviceLabel(device)).not.toContain(device.deviceId);
});
