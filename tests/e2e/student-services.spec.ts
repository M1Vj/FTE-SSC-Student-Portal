import { randomUUID } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { selectSettingsTab } from "./helpers/settings-tabs";
import { afterPaymentRateLimit } from "./helpers/payments-rate-limit";
import { postAttendanceFixture, saveAttendanceFixture } from "./helpers/attendance-fixtures";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { testTempPath } from "../fixtures/temporary-directory";
import { CURRENT_EVENTS, HISTORICAL_EVENTS } from "../../src/domain/events-fixture";
import type { AttendanceEvent } from "../../src/domain/event-attendance";
import type { Payable } from "../../src/domain/payments";

test("Student services: explicit links, combined actions, switches, closed states and responsive themes", async ({
  page,
  browser,
}) => {
  // Each project closes/restores the shared synthetic pool using real write cooldowns.
  test.setTimeout(600_000);
  await adminLogin(page);
  const endpoint = "/api/admin/event-attendance";
  const now = Date.now();
  const publicEvent = CURRENT_EVENTS[0]!;
  const response = await postAttendanceFixture(page.request, endpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "save",
      event: {
        title: `Synthetic service registration ${randomUUID()}`,
        date: "2026-10-25",
        venue: "Hall",
        description: "",
        status: "open",
        fields: ["name"],
        roster: [],
        privacyNotice: attendanceNotice,
        registrationOpensAt: new Date(now - 3600_000).toISOString(),
        registrationClosesAt: new Date(now + 3600_000).toISOString(),
        sessions: [
          {
            id: randomUUID(),
            title: "In",
            opensAt: new Date(now - 3600_000).toISOString(),
            closesAt: new Date(now + 3600_000).toISOString(),
          },
        ],
      },
    },
  });
  expect(response.ok()).toBe(true);
  let event: AttendanceEvent = (await response.json()).event;
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const student = await context.newPage();
  const section = student.getByRole("region", { name: "Student services", exact: true });
  const cta = student.getByRole("link", { name: "Attendance and excuses", exact: true });
  const closedPayableIds: string[] = [];
  const saveConfig = async (value: AttendanceEvent) => {
    const response = await postAttendanceFixture(page.request, endpoint, {
      headers: { Origin: "http://localhost:3002" },
      data: { action: "save", code: value.code, revision: value.revision, event: value },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).event as AttendanceEvent;
  };
  const update = async (patch: Partial<AttendanceEvent>) => {
    event = await saveConfig({ ...event, ...patch });
  };
  const switches = async (payments: boolean, attendance: boolean) => {
    await page.goto("/admin/settings");
    await selectSettingsTab(page, "Homepage");
    const row = page
      .locator(".admin-settings-section-row")
      .filter({ has: page.locator("#settings-section-services") });
    await expect(
      row.getByRole("switch", { name: "Show Student services", exact: true }),
    ).toBeChecked();
    await row
      .getByRole("switch", { name: "Show Payments in Student services", exact: true })
      .setChecked(payments);
    await row
      .getByRole("switch", { name: "Show Attendance in Student services", exact: true })
      .setChecked(attendance);
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(
      page.locator(".admin-kit-toast").filter({ hasText: "Saved in test mode" }).last(),
    ).toBeVisible();
  };
  try {
    const existing: AttendanceEvent[] = (await (await page.request.get(endpoint)).json()).events;
    for (const other of existing.filter(
      (item) => item.publicEventId === publicEvent.id && item.id !== event.id,
    ))
      await saveConfig({ ...other, publicEventId: null });
    await student.goto(`/events/${publicEvent.slug}`);
    await expect(cta).toHaveCount(0);
    await page.goto("/admin/event-attendance");
    await page.getByRole("button", { name: event.title, exact: true }).click();
    await page.getByRole("button", { name: "Edit event", exact: true }).click();
    const picker = page.getByLabel("Public event page (optional)", { exact: true });
    await expect(picker.locator(`option[value="${publicEvent.id}"]`)).toHaveText(publicEvent.title);
    await expect(picker.locator(`option[value="${HISTORICAL_EVENTS[0]!.id}"]`)).toHaveCount(0);
    await picker.selectOption(publicEvent.id);
    const result = await saveAttendanceFixture(
      page,
      page.getByRole("button", { name: "Save event", exact: true }),
    );
    expect(result.ok()).toBe(true);
    event = (await result.json()).event;
    expect(event.publicEventId).toBe(publicEvent.id);
    await student.goto("/");
    await expect(section.getByRole("heading", { level: 2 })).toHaveText("Student services");
    await expect(section.getByRole("link", { name: "Payment", exact: true })).toHaveAttribute(
      "href",
      "/pay",
    );
    await expect(section.getByRole("link", { name: "Attendance", exact: true })).toHaveAttribute(
      "href",
      "/attendance",
    );
    await expect(section.locator("section, svg, ul")).toHaveCount(0);
    await expect(
      section.getByRole("link", { name: "Check a payment", exact: true }),
    ).toHaveAttribute("href", "/pay/status");
    const shots = process.env.SVC_FINAL_SHOTS ?? testTempPath("fte-orc/svc/shots");
    await mkdir(shots, { recursive: true });
    for (const width of [390, 1280])
      for (const theme of ["light", "dark"] as const) {
        await student.setViewportSize({ width, height: 900 });
        await student.emulateMedia({ colorScheme: theme });
        await student.goto("/");
        await student.evaluate((theme) => {
          document.documentElement.dataset.theme = theme;
          document.documentElement.style.colorScheme = theme;
        }, theme);
        await section.scrollIntoViewIfNeeded();
        await student.evaluate(() => document.fonts.ready);
        await expect(section.locator(".public-section-heading")).toHaveCSS("text-align", "left");
        const payment = section.getByRole("link", { name: "Payment", exact: true });
        const attendance = section.getByRole("link", { name: "Attendance", exact: true });
        const status = section.getByRole("link", { name: "Check a payment", exact: true });
        await expect(status).not.toHaveClass(/ds-button/);
        await expect(status).toHaveCSS("border-top-width", "0px");
        const actionBox = (await section.locator(".student-services-actions").boundingBox())!;
        const paymentBox = (await payment.boundingBox())!;
        const attendanceBox = (await attendance.boundingBox())!;
        const statusBox = (await status.boundingBox())!;
        expect(statusBox.width).toBeLessThan(actionBox.width);
        if (width === 390) {
          expect(paymentBox.width).toBeCloseTo(actionBox.width, 0);
          expect(attendanceBox.width).toBeCloseTo(actionBox.width, 0);
          expect(attendanceBox.y).toBeGreaterThanOrEqual(paymentBox.y + paymentBox.height);
          expect(statusBox.y).toBeGreaterThanOrEqual(attendanceBox.y + attendanceBox.height);
          expect(statusBox.x).toBeCloseTo(actionBox.x, 0);
        } else {
          expect(statusBox.x).toBeGreaterThanOrEqual(attendanceBox.x + attendanceBox.width);
        }
        for (const link of await section.getByRole("link").all()) {
          const box = await link.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(44);
          await link.focus();
          await expect(link).toBeFocused();
          await expect(link).toHaveCSS("outline-style", "solid");
        }
        expect(
          await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        await student.screenshot({
          path: `${shots}/home-student-services-${width}-${theme}.png`,
        });
        await appendFile(
          `${shots}/manifest.jsonl`,
          JSON.stringify({
            file: `home-student-services-${width}-${theme}.png`,
            url: student.url(),
            state: "home-student-services",
            width,
            theme,
          }) + "\n",
        );
        await student.goto(`/events/${publicEvent.slug}`);
        await student.evaluate((theme) => {
          document.documentElement.dataset.theme = theme;
          document.documentElement.style.colorScheme = theme;
        }, theme);
        await expect(cta).toHaveAttribute("href", `/attend/${event.code}`);
        await cta.scrollIntoViewIfNeeded();
        await student.evaluate(() => document.fonts.ready);
        await expect(student.locator(".event-attendance-action")).toContainText(
          "Bring your school ID.",
        );
        expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        expect(
          await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        await student.screenshot({
          path: `${shots}/event-attendance-button-${width}-${theme}.png`,
        });
        await appendFile(
          `${shots}/manifest.jsonl`,
          JSON.stringify({
            file: `event-attendance-button-${width}-${theme}.png`,
            url: student.url(),
            state: "event-attendance-button",
            width,
            theme,
          }) + "\n",
        );
      }
    const second = await postAttendanceFixture(page.request, endpoint, {
      headers: { Origin: "http://localhost:3002" },
      data: {
        action: "save",
        event: {
          ...event,
          publicEventId: CURRENT_EVENTS[1]!.id,
          title: `Second service registration ${randomUUID()}`,
        },
      },
    });
    expect(second.ok()).toBe(true);
    const other: AttendanceEvent = (await second.json()).event;
    await student.goto("/");
    await expect(section.getByRole("link", { name: "Attendance", exact: true })).toHaveAttribute(
      "href",
      "/attendance",
    );
    await saveConfig({ ...other, status: "closed" });
    await switches(false, true);
    await student.goto("/");
    await expect(section.getByRole("link", { name: "Payment", exact: true })).toHaveCount(0);
    await expect(section.getByRole("link", { name: "Check a payment", exact: true })).toHaveCount(
      0,
    );
    await expect(section.getByRole("link", { name: "Attendance", exact: true })).toBeVisible();
    await switches(true, false);
    await student.goto("/");
    await expect(section.getByRole("link", { name: "Attendance", exact: true })).toHaveCount(0);
    await student.goto(`/events/${publicEvent.slug}`);
    await expect(cta).toHaveCount(0);
    await switches(false, false);
    await student.goto("/");
    await expect(section).toHaveCount(0);
    await switches(true, true);
    await update({ status: "closed" });
    await student.goto(`/events/${publicEvent.slug}`);
    await expect(cta).toHaveAttribute("href", `/attend/${event.code}`);
    await update({ excuseDeadline: new Date(Date.now() - 60_000).toISOString() });
    await student.goto(`/events/${publicEvent.slug}`);
    await expect(cta).toHaveCount(0);
    const records = student.getByRole("link", {
      name: "Check attendance or excuse status",
      exact: true,
    });
    await expect(records).toHaveAttribute("href", `/attend/${event.code}?mode=registration`);
    await records.click();
    await expect(student.getByRole("heading", { name: "Registration is closed" })).toBeVisible();
    await expect(
      student.getByRole("link", { name: "Already sent an excuse? Check its status" }),
    ).toHaveAttribute("href", `/attend/${event.code}/excuse/status`);
    await expect(student.locator(".ea-mode-content form")).toHaveCount(0);
    await student.goto("/");
    await expect(section.getByRole("link", { name: "Attendance", exact: true })).toHaveAttribute(
      "href",
      "/attendance",
    );
    const payables: Payable[] = (await (await page.request.get("/api/admin/payments")).json())
      .payables;
    for (const payable of payables.filter((item) => item.status === "open")) {
      const closed = await afterPaymentRateLimit(page, () =>
        page.request.post("/api/admin/payments", {
          headers: { Origin: "http://localhost:3002" },
          data: { action: "save_payable", payable: { ...payable, status: "closed" } },
        }),
      );
      expect(closed.ok(), await closed.text()).toBe(true);
      closedPayableIds.push(payable.id);
    }
    for (const [width, theme] of [
      [390, "light"],
      [390, "dark"],
      [1280, "light"],
      [1280, "dark"],
    ] as const) {
      await student.setViewportSize({ width, height: 900 });
      await student.emulateMedia({ colorScheme: theme });
      await student.goto("/");
      await student.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = theme;
      }, theme);
      await expect(section.getByRole("heading", { level: 2 })).toHaveText("Student services");
      await expect(section.locator(".student-services-lede")).toBeVisible();
      await expect(section.getByRole("link")).toHaveCount(3);
      await expect(section.getByRole("link", { name: "Payment", exact: true })).toHaveAttribute(
        "href",
        "/pay",
      );
      await expect(section.getByRole("link", { name: "Attendance", exact: true })).toHaveAttribute(
        "href",
        "/attendance",
      );
      const status = section.getByRole("link", { name: "Check a payment", exact: true });
      await expect(status).toBeVisible();
      await expect(status).not.toHaveClass(/ds-button/);
      await expect(section.locator(".public-section-heading")).toHaveCSS("text-align", "left");
      await section.scrollIntoViewIfNeeded();
      await student.evaluate(() => document.fonts.ready);
      await student.screenshot({
        path: `${shots}/home-student-services-none-open-${width}-${theme}.png`,
      });
      await appendFile(
        `${shots}/manifest.jsonl`,
        JSON.stringify({
          file: `home-student-services-none-open-${width}-${theme}.png`,
          url: student.url(),
          state: "home-student-services-none-open",
          width,
          theme,
        }) + "\n",
      );
    }
    await student.goto(`/attend/${event.code}`);
    await expect(student.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await student.goto("/pay");
    await expect(student.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    expect(await (await student.request.get("/sitemap.xml")).text()).not.toMatch(
      /\/(?:pay|attend)(?:<|\/)/,
    );
  } finally {
    try {
      // Projects share the sandbox: restore only the statuses this scenario changed,
      // using current versions so later payment fixtures do not inherit closed payables.
      if (closedPayableIds.length) {
        const current: Payable[] = (await (await page.request.get("/api/admin/payments")).json())
          .payables;
        for (const payable of current.filter((item) => closedPayableIds.includes(item.id))) {
          const restored = await afterPaymentRateLimit(page, () =>
            page.request.post("/api/admin/payments", {
              headers: { Origin: "http://localhost:3002" },
              data: { action: "save_payable", payable: { ...payable, status: "open" } },
            }),
          );
          expect(restored.ok(), await restored.text()).toBe(true);
        }
      }
    } finally {
      await context.close();
    }
  }
});
