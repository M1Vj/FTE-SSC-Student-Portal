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
  payments: () => Promise<number> = async () => 2,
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
  it("renders one section of tiles with exact names, destinations and counts from the records", async () => {
    const state = await load();
    const html = renderToStaticMarkup(
      createElement(StudentServices, {
        state,
        documentCount: 37,
        feedbackHref: "/feedback?term=t",
      }),
    );
    const tiles = [
      ...html.matchAll(/<a href="([^"]*)" class="service-tile" data-service="([a-z]+)"/g),
    ];
    expect(tiles.map(([, href, id]) => [id, href])).toEqual([
      ["payments", "/pay"],
      ["attendance", "/attendance"],
      ["documents", "#documents"],
      ["feedback", "/feedback?term=t"],
    ]);
    const names = [...html.matchAll(/class="service-tile-name"[^>]*>([^<]*)</g)].map(([, n]) => n);
    expect(names).toEqual(["Payments", "Attendance", "Documents", "Feedback"]);
    const statuses = [...html.matchAll(/class="service-tile-status"[^>]*>([^<]*)</g)].map(
      ([, status]) => status,
    );
    expect(statuses).toEqual(["2 open", "1 open", "37 posted"]);
    expect(html).toMatch(/href="\/pay\/status"[^>]*>Check a payment</);
    expect(html.match(/<section/g)).toHaveLength(1);
    expect(html).toContain('aria-labelledby="services-title"');
    expect(JSON.stringify(state)).not.toContain("public-1");
  });
  it("leaves out services that are off, documents that are not on the page and unknown counts", async () => {
    const failure = async (): Promise<never> => {
      throw new Error("synthetic outage");
    };
    const failed = renderToStaticMarkup(
      createElement(StudentServices, { state: await load([], failure) }),
    );
    expect(failed).toContain('data-service="payments"');
    expect(failed).not.toContain("service-tile-status");
    expect(failed).not.toContain('data-service="documents"');
    const attendanceOnly = renderToStaticMarkup(
      createElement(StudentServices, {
        state: await load([], undefined, { showPayments: false, showAttendance: true }),
      }),
    );
    expect(attendanceOnly).not.toContain("/pay");
    expect(attendanceOnly).toContain('data-service="attendance"');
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
    const state = await load([], async () => 0);
    const html = renderToStaticMarkup(createElement(StudentServices, { state }));
    expect(html).toContain("Check a payment");
    expect(html).toContain('href="/pay"');
    expect(html).toContain('href="/attendance"');
    expect(html).toContain("None open");
  });
  it("skips disabled stores and hides the section when both switches are off", async () => {
    const payments = vi.fn(async () => 2),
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
      attendanceHref: "/attend/" + "a".repeat(32),
    });
    expect(
      await loadStudentServices(
        flags,
        ["public-1"],
        { payments: async () => 1, attendance: failure },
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
