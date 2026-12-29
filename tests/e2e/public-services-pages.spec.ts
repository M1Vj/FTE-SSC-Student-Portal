import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { CURRENT_EVENTS, HISTORICAL_EVENTS } from "../../src/domain/events-fixture";
import type { AttendanceEvent } from "../../src/domain/event-attendance";
import type { Payable } from "../../src/domain/payments";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { adminLogin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture } from "./helpers/attendance-fixtures";
import { afterPaymentRateLimit } from "./helpers/payments-rate-limit";
import { selectSettingsTab } from "./helpers/settings-tabs";

const origin = "http://localhost:3002";
const headerSelector = "header.public-site-header:not(.public-navigation-fallback)";
const currentTerm = "ay-2026-2027-first-semester";
const historicalTerm = "ay-2025-2026-second-semester";

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

async function ready(page: Page) {
  await expect(page.locator(headerSelector)).toHaveAttribute("data-public-shell-ready", "true");
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
}

async function picture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: "disabled" });
  await info.attach(name, { path, contentType: "image/png" });
}

async function primaryButtonContrast(page: Page, info: TestInfo, selector: string, name: string) {
  const buttons = page.locator(selector);
  expect(await buttons.count(), `${name}: an enabled primary action is available`).toBeGreaterThan(
    0,
  );
  for (const button of await buttons.all()) {
    await expect(button).toBeVisible();
    await expect(button).toBeEnabled();
  }
  const measurements = await buttons.evaluateAll((nodes) => {
    const luminance = (color: string) => {
      const channels = color
        .match(/^rgba?\(([^)]+)\)$/)?.[1]
        ?.split(/[\s,/]+/)
        .map(Number);
      if (
        !channels ||
        ![3, 4].includes(channels.length) ||
        channels.some((value) => !Number.isFinite(value)) ||
        (channels.length === 4 && channels[3] !== 1)
      ) {
        throw new Error(`Expected an opaque computed RGB color, received ${color}`);
      }
      const [red, green, blue] = channels.slice(0, 3).map((value) => {
        const srgb = value / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    };
    return nodes.map((node) => {
      const style = getComputedStyle(node);
      const foreground = luminance(style.color);
      const background = luminance(style.backgroundColor);
      return {
        foreground: style.color,
        background: style.backgroundColor,
        ratio:
          (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
      };
    });
  });
  await info.attach(`primary-contrast-${name}`, {
    body: JSON.stringify(measurements, null, 2),
    contentType: "application/json",
  });
  for (const measurement of measurements) {
    expect(measurement.ratio, `${name}: ${JSON.stringify(measurement)}`).toBeGreaterThanOrEqual(
      4.5,
    );
  }
}

test("Given a direct Events link with conflicting terms, the page and shell follow the path", async ({
  page,
}) => {
  const historicalTerm = "ay-2025-2026-second-semester";
  const directEvents = `/publication/${historicalTerm}/events`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });

  const header = page.locator(headerSelector);
  const expectHistoricalEvents = async () => {
    await ready(page);
    const events = page.getByRole("main").locator("[data-event-index]");
    await expect(events).toHaveAttribute("data-term", historicalTerm);
    await expect(events.getByText("Practice Teaching Reflections", { exact: true })).toBeVisible();
    await expect(events.getByText("Future Teachers’ Learning Day", { exact: true })).toHaveCount(0);
    const picker = header.locator(".term-selector-trigger");
    await expect(picker.locator(".term-selector-name-token")).toHaveText("Second Semester");
    const section = header.locator('.public-nav a[href$="#projects"]');
    await expect(section).toHaveAttribute("href", `/?term=${historicalTerm}#projects`);
    await expect(header.locator(".public-brand")).toHaveAttribute(
      "href",
      `/?term=${historicalTerm}`,
    );
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "Privacy", exact: true }),
    ).toHaveAttribute("href", `/privacy?term=${historicalTerm}`);
  };

  await page.goto(`${directEvents}?term=${currentTerm}`);
  await expectHistoricalEvents();

  const encodedEvents = `/publication/%61${historicalTerm.slice(1)}/events`;
  const aliasResponse = await page.goto(`${encodedEvents}?term=${currentTerm}`);
  if (!aliasResponse) throw new Error("Expected an Events navigation response");
  let aliasRequest = aliasResponse.request();
  for (let prior = aliasRequest.redirectedFrom(); prior; prior = aliasRequest.redirectedFrom()) {
    aliasRequest = prior;
  }
  expect(new URL(aliasRequest.url()).pathname).toBe(encodedEvents);
  const aliasLocation = new URL(page.url());
  expect(aliasLocation.origin).toBe(origin);
  expect([directEvents, encodedEvents]).toContain(aliasLocation.pathname);
  const aliasStatus = aliasResponse.status();
  if (aliasStatus === 400 || aliasStatus === 404) {
    await expect(page.locator("[data-event-index]")).toHaveCount(0);
  } else {
    expect(aliasStatus).toBe(200);
    await expectHistoricalEvents();
  }

  // Start without a term query so retaining the previous URL cannot pass the picker check.
  await page.goto(directEvents);
  await expectHistoricalEvents();
  await expect(page).toHaveURL(`${origin}${directEvents}`);

  await header.locator(".term-selector-trigger").click();
  const terms = header.getByRole("listbox");
  await expect(terms).toBeVisible();
  await terms
    .getByRole("group", { name: "AY 2026–27", exact: true })
    .getByRole("option")
    .filter({ hasText: "First Semester" })
    .click();
  await expect(page).toHaveURL(`${origin}/?term=${currentTerm}`);
  await ready(page);
  await expect(page.locator("#hero")).toHaveAttribute("data-term", currentTerm);
  await expect(header.locator(".public-brand")).toHaveAttribute("href", `/?term=${currentTerm}`);
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "Privacy", exact: true }),
  ).toHaveAttribute("href", `/privacy?term=${currentTerm}`);
});

for (const width of [1121, 1280]) {
  for (const theme of ["light", "dark"] as const) {
    test(`Given the expanded desktop navigation, brand/nav/actions do not overlap at ${width}px ${theme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      for (const route of ["/pay", "/attendance", "/events", "/projects"]) {
        await page.goto(route);
        await ready(page);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const header = page.locator(headerSelector);
        await expect(header.locator(".public-nav")).toBeVisible();
        for (const top of [0, 400]) {
          await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), top);
          const geometry = await header.evaluate((node) => {
            const rect = (selector: string) => {
              const box = node.querySelector(selector)!.getBoundingClientRect();
              return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
            };
            const brand = rect(".public-brand");
            const nav = rect(".public-nav");
            const actions = rect(".public-header-actions");
            const intersects = (a: typeof brand, b: typeof brand) =>
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
            return {
              brand,
              nav,
              actions,
              overlaps: {
                brandNav: intersects(brand, nav),
                navActions: intersects(nav, actions),
                brandActions: intersects(brand, actions),
              },
              viewport: innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
            };
          });
          await info.attach(`geometry-${route.slice(1)}-${top}`, {
            body: JSON.stringify({ route, width, theme, top, ...geometry }, null, 2),
            contentType: "application/json",
          });
          await picture(page, info, `header-${route.slice(1)}-${top}-${width}-${theme}`);
          expect(geometry.overlaps, JSON.stringify(geometry)).toEqual({
            brandNav: false,
            navActions: false,
            brandActions: false,
          });
          for (const box of [geometry.brand, geometry.nav, geometry.actions]) {
            expect(box.left).toBeGreaterThanOrEqual(-0.5);
            expect(box.right).toBeLessThanOrEqual(width + 0.5);
          }
          expect(geometry.scrollWidth).toBeLessThanOrEqual(width);
        }
      }
    });
  }
}

for (const width of [320, 390, 768, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`Given ordinary service indexes, navigation and reference pages fit at ${width}px ${theme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      for (const route of ["/pay", "/attendance", "/events", "/projects"]) {
        await page.goto(route);
        await ready(page);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(
          page.getByRole("navigation", { name: "Breadcrumb", exact: true }),
        ).toBeVisible();
        await picture(page, info, `index-${route.slice(1)}-${width}-${theme}`);
      }
      await page.goto("/pay/status");
      await ready(page);
      await primaryButtonContrast(
        page,
        info,
        ".public-service-page button.pay-button:not(.pay-button--secondary)",
        `payment-status-${width}-${theme}`,
      );
      await page.goto(`/attendance?term=${currentTerm}`);
      await ready(page);
      const header = page.locator(headerSelector);
      const navigation =
        width < 1121 ? header.locator("[data-public-menu]") : header.locator(".public-nav");
      if (width < 1121) {
        await header.getByRole("button", { name: "Menu", exact: true }).click();
        await expect(navigation).toBeVisible();
      }
      const payment = navigation.getByRole("link", { name: "Payment", exact: true });
      await payment.focus();
      await expect(payment).toBeFocused();
      await payment.click();
      await expect(page).toHaveURL(/\/pay$/);
      await ready(page);
      if (width < 1121) {
        await expect(header.locator("[data-public-menu]")).toBeHidden();
        await header.getByRole("button", { name: "Menu", exact: true }).click();
      }
      await navigation.getByRole("link", { name: "Attendance", exact: true }).click();
      await expect(page).toHaveURL(/\/attendance$/);
      await ready(page);
      if (width < 1121) {
        await expect(navigation).toBeHidden();
        await header.getByRole("button", { name: "Menu", exact: true }).click();
        await expect(navigation).toBeVisible();
      }
      await expect(
        navigation.getByRole("link", { name: "Attendance", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      if (width < 1121) {
        await header.getByRole("button", { name: "Menu", exact: true }).click();
        await expect(navigation).toBeHidden();
      }
      await page.goBack();
      await expect(page).toHaveURL(/\/pay$/);
      await page.goForward();
      await expect(page).toHaveURL(/\/attendance$/);
      await header.locator(".public-theme-toggle").click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        theme === "light" ? "dark" : "light",
      );
    });
  }
}

test("Given no, one and multiple registrations or no collections, enabled service destinations remain available", async ({
  browser,
  page,
}, info) => {
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const changedEvents: AttendanceEvent[] = [];
  const changedPayables: Payable[] = [];
  const endpoint = "/api/admin/event-attendance";
  const save = async (
    event: AttendanceEvent,
    status: AttendanceEvent["status"],
    expireExcuses = false,
  ) => {
    const current = (await (await admin.request.get(`${endpoint}?code=${event.code}`)).json())
      .event;
    const response = await postAttendanceFixture(admin.request, endpoint, {
      headers: { Origin: origin },
      data: {
        action: "save",
        code: current.code,
        revision: current.revision,
        event: {
          ...current,
          status,
          excuseDeadline: expireExcuses
            ? new Date(Date.now() - 60_000).toISOString()
            : event.excuseDeadline,
        },
      },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).event as AttendanceEvent;
  };
  const assertDiscovery = async () => {
    await page.goto("/");
    const services = page.getByRole("region", { name: "Student services", exact: true });
    await expect(services.getByRole("link", { name: "Attendance", exact: true })).toHaveAttribute(
      "href",
      "/attendance",
    );
    await expect(services.getByRole("link", { name: "Payment", exact: true })).toHaveAttribute(
      "href",
      "/pay",
    );
    await expect(
      services.getByRole("link", { name: "Check a payment", exact: true }),
    ).toHaveAttribute("href", "/pay/status");
  };
  try {
    await adminLogin(admin);
    const existing: AttendanceEvent[] = (await (await admin.request.get(endpoint)).json()).events;
    for (const event of existing.filter((item) => item.publicEventId && item.status !== "draft")) {
      changedEvents.push(event);
      await save(event, "closed", true);
    }
    await assertDiscovery();
    await page.goto("/attendance");
    await expect(
      page.getByRole("heading", { name: "No attendance or excuse forms open", exact: true }),
    ).toBeVisible();
    const created: AttendanceEvent[] = [];
    for (const publicEvent of CURRENT_EVENTS.slice(0, 2)) {
      const now = Date.now();
      const response = await postAttendanceFixture(admin.request, endpoint, {
        headers: { Origin: origin },
        data: {
          action: "save",
          event: {
            title: `Public services verification ${created.length + 1}`,
            date: "2026-10-27",
            venue: "Synthetic hall",
            description: "Synthetic local fixture only",
            status: "open",
            publicEventId: publicEvent.id,
            fields: ["name"],
            roster: [],
            privacyNotice: attendanceNotice,
            registrationOpensAt: new Date(now - 3_600_000).toISOString(),
            registrationClosesAt: new Date(now + 86_400_000).toISOString(),
            sessions: [
              {
                id: randomUUID(),
                title: "AM In",
                opensAt: new Date(now - 3_600_000).toISOString(),
                closesAt: new Date(now + 86_400_000).toISOString(),
              },
            ],
          },
        },
      });
      expect(response.ok()).toBe(true);
      created.push((await response.json()).event);
      await assertDiscovery();
      await page.goto("/attendance");
      await expect(
        page.getByRole("link", { name: "Attendance and excuses", exact: true }),
      ).toHaveCount(created.length);
    }
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        await picture(page, info, `attendance-populated-${width}-${theme}`);
      }
      const event = created[0]!;
      for (const route of [
        `/attend/${event.code}`,
        `/attend/${event.code}/excuse`,
        `/attend/${event.code}/excuse/status`,
        "/pay/org-shirt",
        "/pay/status",
      ]) {
        await page.goto(route);
        await ready(page);
        await expect(
          page.getByRole("navigation", { name: "Breadcrumb", exact: true }),
        ).toBeVisible();
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
        if (route === `/attend/${event.code}` || route === "/pay/org-shirt") {
          for (const theme of ["light", "dark"]) {
            if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
              await page.locator(headerSelector).locator(".public-theme-toggle").click();
            }
            await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
            const attendance = route.startsWith("/attend/");
            await primaryButtonContrast(
              page,
              info,
              attendance
                ? '.ea-public form.ea-form > button[type="submit"]:enabled'
                : '.pay-form > button.pay-button[type="submit"]:enabled',
              `${attendance ? "attendance-form" : "payment-form"}-${width}-${theme}`,
            );
          }
        }
      }
      await page.goto("/attendance");
    }
    for (const event of created) await save(event, "closed", true);
    await page.goto(`/attend/${created[0]!.code}`);
    await expect(
      page.getByRole("heading", { name: "Registration is closed", exact: true }),
    ).toBeVisible();
    await page.goto("/attendance");
    await expect(
      page.getByRole("heading", { name: "No attendance or excuse forms open", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Attendance and excuses", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Check attendance or excuse status", exact: true }).first(),
    ).toHaveAttribute("href", /\?mode=registration$/);
    const payables: Payable[] = (await (await admin.request.get("/api/admin/payments")).json())
      .payables;
    for (const payable of payables.filter((item) => item.status === "open")) {
      const response = await afterPaymentRateLimit(admin, () =>
        admin.request.post("/api/admin/payments", {
          headers: { Origin: origin },
          data: { action: "save_payable", payable: { ...payable, status: "closed" } },
        }),
      );
      expect(response.ok()).toBe(true);
      changedPayables.push(payable);
    }
    await page.goto("/pay");
    await expect(
      page.getByRole("heading", { name: "No open payables", exact: true }),
    ).toBeVisible();
    await assertDiscovery();
    // Leave only this task's synthetic registration open for root's visual inspection.
    for (const event of created) await save(event, "open");
    await info.attach("public-fixture-routes", {
      body: JSON.stringify(
        created.map((event) => ({ title: event.title, registration: `/attend/${event.code}` })),
      ),
      contentType: "application/json",
    });
  } finally {
    for (const event of changedEvents) await save(event, event.status);
    if (changedPayables.length) {
      const current: Payable[] = (await (await admin.request.get("/api/admin/payments")).json())
        .payables;
      for (const original of changedPayables) {
        const payable = current.find((item) => item.id === original.id)!;
        const response = await afterPaymentRateLimit(admin, () =>
          admin.request.post("/api/admin/payments", {
            headers: { Origin: origin },
            data: { action: "save_payable", payable: { ...payable, status: original.status } },
          }),
        );
        expect(response.ok()).toBe(true);
      }
    }
    await adminContext.close();
  }
});

test("Historical Attendance stays visible and aligned on desktop with Payment disabled", async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL: origin });
  try {
    const admin = await context.newPage();
    expect(await adminLogin(admin, origin)).toBe(true);
    const paymentSetting = admin.getByRole("switch", {
      name: "Show Payments in Student services",
      exact: true,
    });
    const save = admin.getByRole("button", { name: "Save changes", exact: true });
    const openSettings = async () => {
      await admin.goto("/admin/settings", { timeout: 20_000 });
      await selectSettingsTab(admin, "Homepage");
      await expect(paymentSetting).toBeVisible();
    };
    const setPayment = async (checked: boolean) => {
      await paymentSetting.setChecked(checked, { timeout: 5_000 });
      const [response] = await Promise.all([
        admin.waitForResponse(
          (item) => {
            const url = new URL(item.url());
            return (
              item.request().method() === "POST" &&
              url.origin === origin &&
              url.pathname === "/admin/settings"
            );
          },
          { timeout: 15_000 },
        ),
        save.press("Enter", { timeout: 5_000 }),
      ]);
      expect(response.ok()).toBe(true);
      await expect(
        admin.locator(".admin-kit-toast").getByText("Saved in test mode", { exact: true }),
      ).toBeVisible();
      await expect(save).toHaveCount(0);
    };

    await openSettings();
    const original = await paymentSetting.isChecked();
    let restoreNeeded = false;
    try {
      if (original) {
        // A save can commit even if its response is lost. Arm cleanup before submitting.
        restoreNeeded = true;
        await setPayment(false);
      }
      await test.step(
        "Historical desktop header without a Payment link",
        async () => {
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
          await page.goto(`/?term=${historicalTerm}`, { timeout: 20_000 });
          await ready(page);
          const header = page.locator(headerSelector);
          const nav = header.locator(".public-nav");
          const link = nav.getByRole("link", { name: "Attendance", exact: true });
          await expect(nav.getByRole("link", { name: "Payment", exact: true })).toHaveCount(0);
          await expect(link).toBeVisible();
          await expect(link).toHaveAttribute("href", `/attendance?term=${historicalTerm}`);
          await expect(nav).toHaveCSS("margin-left", "16px");
          await expect(header.locator(".public-brand")).toHaveCSS("justify-self", "start");
          const overlap = await header.evaluate((root) => {
            const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
            const intersects = (a: DOMRect, b: DOMRect) =>
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
            const brand = box(".public-brand");
            const nav = box(".public-nav");
            const actions = box(".public-header-actions");
            return {
              brandNav: intersects(brand, nav),
              navActions: intersects(nav, actions),
              brandActions: intersects(brand, actions),
            };
          });
          expect(overlap).toEqual({ brandNav: false, navActions: false, brandActions: false });
        },
        { timeout: 35_000 },
      );
    } finally {
      await openSettings();
      if (restoreNeeded && (await paymentSetting.isChecked()) !== original) {
        // Start from the latest settings so no other field is restored or overwritten.
        await setPayment(original);
        await openSettings();
      }
      await expect(paymentSetting).toBeChecked({ checked: original });
    }
  } finally {
    await context.close();
  }
});

test("Given published terms with disjoint registrations, Attendance links and queries preserve the selected term", async ({
  browser,
  page,
}) => {
  const historicalOverview = `/?term=${historicalTerm}`;
  const historicalAttendance = `/attendance?term=${historicalTerm}`;
  const currentEvent = CURRENT_EVENTS[0]!;
  const historicalEvent = HISTORICAL_EVENTS[0]!;
  const unpublishedEvent = CURRENT_EVENTS[1]!;
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const endpoint = "/api/admin/event-attendance";
  const changed: AttendanceEvent[] = [];
  const created: AttendanceEvent[] = [];
  let unpublished = false;
  const saveStatus = async (event: AttendanceEvent, status: AttendanceEvent["status"]) => {
    const current = (await (await admin.request.get(`${endpoint}?code=${event.code}`)).json())
      .event as AttendanceEvent;
    const response = await postAttendanceFixture(admin.request, endpoint, {
      headers: { Origin: origin },
      data: {
        action: "save",
        code: current.code,
        revision: current.revision,
        event: { ...current, status },
      },
    });
    expect(response.ok()).toBe(true);
  };
  try {
    await adminLogin(admin);
    const existing: AttendanceEvent[] = (await (await admin.request.get(endpoint)).json()).events;
    for (const event of existing.filter((item) => item.publicEventId && item.status === "open")) {
      changed.push(event);
      await saveStatus(event, "closed");
    }
    // Keep the real published fixture terms; only registration availability is synthetic.
    for (const event of [currentEvent, historicalEvent, unpublishedEvent]) {
      const now = Date.now();
      const response = await postAttendanceFixture(admin.request, endpoint, {
        headers: { Origin: origin },
        data: {
          action: "save",
          event: {
            title: `Term verification ${event.id}`,
            date: "2026-10-27",
            venue: "Synthetic hall",
            description: "Synthetic local term regression",
            status: "open",
            publicEventId: event.id,
            fields: ["name"],
            roster: [],
            privacyNotice: attendanceNotice,
            registrationOpensAt: new Date(now - 3_600_000).toISOString(),
            registrationClosesAt: new Date(now + 86_400_000).toISOString(),
            sessions: [
              {
                id: randomUUID(),
                title: "AM In",
                opensAt: new Date(now - 3_600_000).toISOString(),
                closesAt: new Date(now + 86_400_000).toISOString(),
              },
            ],
          },
        },
      });
      expect(response.ok()).toBe(true);
      created.push((await response.json()).event);
    }
    await admin.goto(`/admin/events/${unpublishedEvent.id}/edit`);
    await admin.getByRole("button", { name: "Unpublish event", exact: true }).click();
    const dialog = admin.getByRole("dialog");
    await dialog
      .getByRole("textbox", { name: "Reason", exact: true })
      .fill("Synthetic local Attendance term regression");
    await dialog.getByRole("button", { name: "Unpublish event", exact: true }).click();
    await expect(admin.getByRole("button", { name: "Publish event", exact: true })).toBeVisible();
    unpublished = true;

    const assertRegistration = async (target: Page, historical: boolean) => {
      const event = historical ? historicalEvent : currentEvent;
      const registration = created[historical ? 1 : 0]!;
      const main = target.getByRole("main");
      await expect(main.getByRole("heading", { level: 2 })).toHaveText(`${event.title} ↗`);
      const link = main.getByRole("link", { name: "Attendance and excuses", exact: true });
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("href", `/attend/${registration.code}`);
      await expect(main).not.toContainText(unpublishedEvent.title);
      await expect(main).not.toContainText(historical ? currentEvent.title : historicalEvent.title);
      await expect(main).not.toContainText("Term verification");
      await expect(main.locator("form")).toHaveCount(0);
    };
    const followHistoricalAttendance = async (target: Page, section: Locator) => {
      await expect(section.getByRole("link", { name: "Payment", exact: true })).toHaveAttribute(
        "href",
        "/pay",
      );
      const link = section.getByRole("link", { name: "Attendance", exact: true });
      await expect(link).toHaveAttribute("href", historicalAttendance);
      await link.click();
      await expect(target).toHaveURL(`${origin}${historicalAttendance}`);
      await assertRegistration(target, true);
    };
    const assertSelection = async (historical: boolean, notice?: string) => {
      await ready(page);
      const selected = historical ? historicalTerm : currentTerm;
      const header = page.locator(headerSelector);
      await expect(header.locator(".term-selector-trigger")).toContainText(
        historical ? "Second Semester" : "First Semester",
      );
      await expect(header.locator(".term-selector-trigger")).toContainText(
        historical ? "2025–26" : "2026–27",
      );
      await expect(header.locator(".public-brand")).toHaveAttribute("href", `/?term=${selected}`);
      const mobile = page.viewportSize()!.width < 1121;
      const navigation = header.locator(mobile ? "[data-public-menu]" : ".public-nav");
      if (mobile) {
        await header.getByRole("button", { name: "Menu", exact: true }).click();
        await expect(navigation).toBeVisible();
      }
      const attendance = navigation.getByRole("link", { name: "Attendance", exact: true });
      await expect(attendance).toHaveAttribute("aria-current", "page");
      await expect(attendance).toHaveAttribute(
        "href",
        historical ? historicalAttendance : "/attendance",
      );
      if (mobile) {
        await header.getByRole("button", { name: "Menu", exact: true }).click();
        await expect(navigation).toBeHidden();
      }
      await assertRegistration(page, historical);
      const status = page.getByRole("main").locator(".public-term-status");
      if (notice) await expect(status).toHaveText(notice);
      else await expect(status).toHaveCount(0);
    };
    for (const [width, theme] of [
      [1440, "light"],
      [320, "dark"],
      [393, "dark"],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
      await test.step(`Historical overview and header at ${width}px`, async () => {
        await page.goto(historicalOverview);
        await ready(page);
        const services = page.getByRole("region", { name: "Student services", exact: true });
        await expect(
          services.getByRole("link", { name: "Check a payment", exact: true }),
        ).toHaveAttribute("href", "/pay/status");
        await followHistoricalAttendance(page, services);

        await page.goto(historicalOverview);
        await ready(page);
        const header = page.locator(headerSelector);
        const navigation = header.locator(width < 1121 ? "[data-public-menu]" : ".public-nav");
        if (width < 1121) {
          await header.getByRole("button", { name: "Menu", exact: true }).click();
          await expect(navigation).toBeVisible();
        }
        await followHistoricalAttendance(page, navigation);
        await assertSelection(true);
        if (width === 1440) {
          await page.goBack();
          await expect(page).toHaveURL(`${origin}${historicalOverview}`);
          await ready(page);
          await expect(
            page.locator(headerSelector).locator(".term-selector-trigger"),
          ).toContainText("Second Semester");
          await expect(
            page
              .getByRole("region", { name: "Student services", exact: true })
              .getByRole("link", { name: "Attendance", exact: true }),
          ).toHaveAttribute("href", historicalAttendance);
          await page.goForward();
          await expect(page).toHaveURL(`${origin}${historicalAttendance}`);
          await assertSelection(true);
        }
      });
      // Exercise both narrow layouts without repeating every direct-query diagnostic.
      if (width === 320) continue;
      await page.reload();
      await assertSelection(true);
      await page.goto(`/attendance?term=${currentTerm}`);
      await assertSelection(false);
      await page.goto("/attendance?term=not-published");
      await assertSelection(
        false,
        "The requested publication is not available. Showing the header selection.",
      );
      await page.goto(`/attendance?term=${historicalTerm}&term=${currentTerm}`);
      await assertSelection(
        false,
        "Multiple publication selections were provided. Showing the header selection.",
      );
    }
    await test.step("Historical overview and server-rendered header without JavaScript", async () => {
      const context = await browser.newContext({
        baseURL: origin,
        javaScriptEnabled: false,
        reducedMotion: "reduce",
        viewport: { width: 1440, height: 900 },
      });
      try {
        const noJs = await context.newPage();
        await noJs.goto(historicalOverview);
        await followHistoricalAttendance(
          noJs,
          noJs.getByRole("region", { name: "Student services", exact: true }),
        );

        await noJs.goto(historicalOverview);
        const nav = noJs.locator("header.public-site-header .public-nav:visible");
        await expect(nav).toBeVisible();
        await followHistoricalAttendance(noJs, nav);
        await noJs.getByRole("link", { name: "Attendance and excuses", exact: true }).click();
        await expect(noJs).toHaveURL(`${origin}/attend/${created[1]!.code}`);
        await expect(noJs.getByRole("heading", { level: 1 })).toContainText(
          `Term verification ${historicalEvent.id}`,
        );
      } finally {
        await context.close();
      }
    });

    await page.goto(historicalAttendance);
    await page.getByRole("link", { name: "Attendance and excuses", exact: true }).click();
    await expect(page).toHaveURL(`${origin}/attend/${created[1]!.code}`);
    await ready(page);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex.*nofollow/,
    );
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      `Term verification ${historicalEvent.id}`,
    );
  } finally {
    for (const event of created) await saveStatus(event, "closed");
    if (unpublished) {
      await admin.goto(`/admin/events/${unpublishedEvent.id}/edit`);
      await admin.getByRole("button", { name: "Publish event", exact: true }).click();
      await expect(
        admin.getByRole("button", { name: "Unpublish event", exact: true }),
      ).toBeVisible();
    }
    for (const event of changed) await saveStatus(event, event.status);
    await adminContext.close();
  }
});
