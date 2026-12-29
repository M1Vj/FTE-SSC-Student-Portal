import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  siteSettingsToRow,
  validateSiteSettings,
} from "@/domain/site-settings";
import {
  loadStudentServices,
  eventAttendanceHref,
  type ServiceAttendanceLink,
} from "@/domain/student-services";
import { StudentServices } from "@/components/public/student-services";
import {
  dirtySettingsTabs,
  settingsFieldTab,
} from "@/components/admin/settings/settings-tab-state";

vi.mock("@/components/public/intent-link", () => ({ default: "a" }));
const now = Date.parse("2026-10-25T02:00:00Z");
const event = (overrides: Partial<ServiceAttendanceLink> = {}): ServiceAttendanceLink => ({
  code: "a".repeat(32),
  publicEventId: "public-1",
  status: "open",
  registrationOpensAt: "2026-10-25T01:00:00Z",
  registrationClosesAt: "2026-10-25T03:00:00Z",
  ...overrides,
});
const flags = { showPayments: true, showAttendance: true };
const load = (
  events = [event()],
  payments: () => Promise<boolean> = async () => true,
  settings = flags,
) =>
  loadStudentServices(
    settings,
    ["public-1", "public-2"],
    { payments, attendance: async () => events },
    now,
  );

describe("Student services owner decision, 25 October 2026", () => {
  it("defaults to visible after Hero, and both switches round-trip and validate", () => {
    expect(DEFAULT_SITE_SETTINGS.sections.slice(0, 2)).toEqual(["hero", "services"]);
    expect(parseSiteSettings({})).toMatchObject(flags);
    const settings = { ...DEFAULT_SITE_SETTINGS, showPayments: false, showAttendance: false };
    expect(parseSiteSettings(siteSettingsToRow(settings))).toMatchObject(settings);
    expect(validateSiteSettings(settings).value).toMatchObject(settings);
    expect(validateSiteSettings({ ...settings, showAttendance: "false" }).ok).toBe(false);
    expect(dirtySettingsTabs(settings, DEFAULT_SITE_SETTINGS, false).homepage).toBe(true);
    expect(settingsFieldTab("showPayments")).toBe("homepage");
    expect(settingsFieldTab("showAttendance")).toBe("homepage");
  });
  it("renders one section with exact copy, labels, destinations and no cards or event list", async () => {
    const state = await load();
    const html = renderToStaticMarkup(createElement(StudentServices, { state }));
    expect(html).toContain("Pay council fees and get your event pass. No account needed.");
    expect(html).toContain('href="/pay"');
    expect(html).toContain(">Payment</a>");
    expect(html).toContain(">Attendance</a>");
    expect(html).toContain('href="/attendance"');
    expect(html).toContain('href="/pay/status"');
    expect(html).toContain('href="/pay/status" class="hds-link"');
    expect(html.match(/class="ds-button /g)).toHaveLength(2);
    expect(html.match(/<section/g)).toHaveLength(1);
    expect(html).not.toMatch(/<svg|<ul|card|aria-label=/);
    expect(JSON.stringify(state)).not.toContain("public-1");
  });
  it("routes multiple open linked events to Events and ignores unlinked or unpublished events", async () => {
    expect(
      (await load([event(), event({ code: "b".repeat(32), publicEventId: "public-2" })]))
        .attendanceHref,
    ).toBe("/events");
    expect(
      (await load([event({ publicEventId: null }), event({ publicEventId: "unpublished" })]))
        .attendanceHref,
    ).toBeNull();
  });
  it("keeps both service indexes reachable when nothing is open", async () => {
    const state = await load([], async () => false);
    const html = renderToStaticMarkup(createElement(StudentServices, { state }));
    expect(html).toContain("Check a payment");
    expect(html).toContain('href="/pay"');
    expect(html).toContain('href="/attendance"');
    expect(html).toContain(">Payment</a>");
    expect(html).toContain(">Attendance</a>");
  });
  it("prioritizes status and explains an unavailable payment discovery read", () => {
    const html = renderToStaticMarkup(
      createElement(StudentServices, {
        state: {
          showPayments: true,
          showAttendance: false,
          paymentOpen: false,
          paymentAvailability: "unknown",
          attendanceHref: null,
        },
      }),
    );
    expect(html).toContain("The list of fee collections is temporarily unavailable");
    expect(html.indexOf('href="/pay/status"')).toBeLessThan(html.indexOf('href="/pay"'));
    expect(html).toContain('href="/pay/status" class="ds-button ds-button--primary"');
    expect(html).toContain('href="/pay" class="ds-button ds-button--secondary"');
    expect(html).not.toMatch(/event pass|Payment status unavailable/i);
  });
  it("skips disabled stores and hides the section when both switches are off", async () => {
    const payments = vi.fn(async () => true),
      attendance = vi.fn(async () => [event()]);
    const state = await loadStudentServices(
      { showPayments: false, showAttendance: false },
      [],
      { payments, attendance },
      now,
    );
    expect(renderToStaticMarkup(createElement(StudentServices, { state }))).toBe("");
    expect(payments).not.toHaveBeenCalled();
    expect(attendance).not.toHaveBeenCalled();
    expect(await load([], payments, { showPayments: false, showAttendance: true })).toMatchObject({
      showPayments: false,
      paymentOpen: false,
    });
  });
  it("fails each store independently without failing the home page", async () => {
    const failure = async (): Promise<never> => {
      throw new Error("synthetic outage");
    };
    expect(await load([event()], failure)).toMatchObject({
      paymentOpen: false,
      paymentAvailability: "unknown",
      attendanceHref: "/attend/" + "a".repeat(32),
    });
    expect(
      await loadStudentServices(
        flags,
        ["public-1"],
        { payments: async () => true, attendance: failure },
        now,
      ),
    ).toMatchObject({ paymentOpen: true, attendanceHref: null });
  });
  it("shows event CTA only for exact association, enabled feature and open registration", () => {
    expect(eventAttendanceHref([event()], "public-1", true, now)).toBe("/attend/" + "a".repeat(32));
    expect(eventAttendanceHref([event()], "duplicate-title", true, now)).toBeNull();
    expect(eventAttendanceHref([event()], "public-1", false, now)).toBeNull();
    for (const change of [
      { status: "closed" as const },
      { status: "draft" as const },
      { registrationOpensAt: "2026-10-26T00:00:00Z" },
      { registrationClosesAt: new Date(now).toISOString() },
    ])
      expect(eventAttendanceHref([event(change)], "public-1", true, now)).toBeNull();
    expect(
      eventAttendanceHref(
        [
          event({
            registrationOpensAt: undefined,
            registrationClosesAt: undefined,
            sessionOpensAt: "2026-10-25T01:00:00Z",
            sessionClosesAt: "2026-10-25T03:00:00Z",
          }),
        ],
        "public-1",
        true,
        now,
      ),
    ).toBeTruthy();
  });
});
