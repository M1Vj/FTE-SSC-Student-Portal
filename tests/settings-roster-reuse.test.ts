import { beforeEach, describe, expect, it, vi } from "vitest";
import * as attendance from "@/server/admin/actions/attendance-settings-roster";
import * as payments from "@/server/admin/actions/payment-settings-roster";
import { settingsRosterFingerprint, settingsRosterChanges } from "@/domain/settings-roster-reuse";
import { parseRoster } from "@/domain/payments-up1";

const { guard, read, change } = vi.hoisted(() => ({
  guard: vi.fn(),
  read: vi.fn(),
  change: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: guard }));
vi.mock("@/server/admin/settings-roster-reader", () => ({ readSettingsRoster: read }));
vi.mock("@/server/payments/upgrade-store", () => ({ changeCollection: change }));

const roster = {
  count: 3,
  rows: [
    { studentId: "S-1", name: "Ana" },
    { studentId: "S-2", name: "Ben" },
    { studentId: "S-3", name: "Cia" },
  ],
};
const denied = { ok: false, error: { code: "forbidden", message: "No section access." } };
const payableId = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.resetAllMocks();
  guard.mockResolvedValue({ ok: true, mode: "sandbox", data: { actor: "officer" } });
  read.mockResolvedValue(roster);
});

describe.each([
  ["admin-event-attendance-roster", attendance],
  ["admin-payments-roster", payments],
] as const)("%s Settings roster actions", (namespace, actions) => {
  it("returns forbidden before reading rows or the count when section access is missing", async () => {
    guard.mockResolvedValue(denied);
    expect(await actions.loadSettingsRoster()).toEqual(denied);
    expect(await actions.loadSettingsRosterSummary()).toEqual(denied);
    expect(guard.mock.calls).toEqual([[namespace], [namespace]]);
    expect(read).not.toHaveBeenCalled();
  });

  it("returns the count without rows initially and fetches up to the cap on demand", async () => {
    read.mockResolvedValueOnce({ count: 3002, rows: [] });
    expect(await actions.loadSettingsRosterSummary()).toMatchObject({
      ok: true,
      data: { count: 3002 },
    });
    expect(await actions.loadSettingsRoster()).toMatchObject({ ok: true, data: roster });
    expect(read.mock.calls).toEqual([
      ["sandbox", 0],
      ["sandbox", 3000],
    ]);
  });
});

it("counts additions, removals and retained IDs independently of names", () => {
  expect(settingsRosterChanges([], roster.rows)).toEqual({ adds: 3, removes: 0, keeps: 0 });
  expect(settingsRosterChanges([{ studentId: "S-1" }, { studentId: "OLD" }], roster.rows)).toEqual({
    adds: 2,
    removes: 1,
    keeps: 1,
  });
});

it("omits only attendance names over 120 characters and returns their IDs separately", async () => {
  const rows = [
    { studentId: "S-1", name: "A".repeat(120) },
    { studentId: "S-2", name: "B".repeat(121) },
    { studentId: "S-3", name: "Cia" },
  ];
  read.mockResolvedValue({ count: 3, rows });
  expect(await attendance.loadSettingsRoster()).toMatchObject({
    ok: true,
    data: { count: 3, rows: [rows[0], rows[2]], skippedIds: ["S-2"] },
  });
  expect(await payments.loadSettingsRoster()).toMatchObject({ ok: true, data: { count: 3, rows } });
});

it("uses validated Settings rows for payment, preserving blank identity fields and strict CSV", async () => {
  expect(
    await payments.importSettingsRoster(payableId, 2, await settingsRosterFingerprint(roster)),
  ).toMatchObject({ ok: true });
  expect(guard).toHaveBeenCalledExactlyOnceWith("admin-payments-roster");
  expect(change).toHaveBeenCalledExactlyOnceWith(
    payableId,
    "roster",
    { version: 2 },
    "officer",
    roster.rows.map((row) => ({ ...row, program: "", year: "" })),
  );
  expect(parseRoster([{ studentId: "S-1", name: "Ana" }]).problems).toHaveLength(1);
  expect(parseRoster("studentId,name,program,year\nS-1,Ana,,").problems).toHaveLength(1);
});

it("refuses a changed source preview or a revoked payment grant before saving", async () => {
  const fingerprint = await settingsRosterFingerprint(roster);
  read.mockResolvedValue({ ...roster, rows: roster.rows.slice(1), count: 2 });
  expect(await payments.importSettingsRoster(payableId, 2, fingerprint)).toMatchObject({
    ok: false,
    error: { code: "conflict" },
  });
  guard.mockResolvedValue(denied);
  expect(await payments.importSettingsRoster(payableId, 2, fingerprint)).toEqual(denied);
  expect(read).toHaveBeenCalledTimes(1);
  expect(change).not.toHaveBeenCalled();
});
