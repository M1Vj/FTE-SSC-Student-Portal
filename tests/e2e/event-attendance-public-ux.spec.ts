import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { CURRENT_EVENTS } from "../../src/domain/events-fixture";
import type { AttendanceEvent, AttendanceEventInput } from "../../src/domain/event-attendance";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { adminLogin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture } from "./helpers/attendance-fixtures";

const endpoint = "/api/admin/event-attendance";
const origin = "http://localhost:3002";
const consent = "I agree to the privacy notice above.";
const privacy = "Attendance privacy notice";
const studentId = "UX-01";
const fullName = "Synthetic Attendance Student";
let admin: Page;

test.describe.configure({ timeout: 120_000 });

test.beforeAll(async ({ browser }) => {
  admin = await browser.newPage();
  await adminLogin(admin);
});

test.afterAll(async () => {
  await admin?.close();
});

async function save(patch: Partial<AttendanceEventInput> = {}) {
  const now = Date.now();
  const window = (title: string, opens: number, closes: number) => ({
    id: randomUUID(),
    title,
    opensAt: new Date(now + opens * 60_000).toISOString(),
    closesAt: new Date(now + closes * 60_000).toISOString(),
  });
  const response = await postAttendanceFixture(admin.request, `${origin}${endpoint}`, {
    headers: { Origin: origin },
    data: {
      action: "save",
      event: {
        title: "QA Student Council Assembly",
        date: "2026-11-30",
        venue: "Synthetic Council Hall",
        description: "Synthetic fixture.",
        status: "open",
        registrationOpensAt: new Date(now - 3_600_000).toISOString(),
        registrationClosesAt: new Date(now + 3_600_000).toISOString(),
        fields: ["program", "name"],
        sessions: [
          window("Earlier session", -60, -30),
          window("Upcoming session", 30, 60),
          window("Morning check-in", -15, 15),
          window("Afternoon check-in", -5, 20),
        ],
        roster: [{ studentId, name: fullName, program: "BSEd" }],
        privacyNotice: attendanceNotice,
        selfCheckIn: true,
        ...patch,
      },
    },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).event as AttendanceEvent;
}

async function pinFor(event: AttendanceEvent, sessionId: string) {
  const response = await admin.request.get(`${origin}${endpoint}?code=${event.code}&pins=1`);
  expect(response.ok()).toBe(true);
  const { pins } = (await response.json()) as {
    pins: { sessionId: string; pin: string }[];
  };
  return pins.find((entry) => entry.sessionId === sessionId)!.pin;
}

async function screenshot(page: Page, state: string, width: number, theme: string) {
  const directory = process.env.ATTENDANCE_UX_SCREENSHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(directory, `${state}-${width}-${theme}.png`),
    fullPage: true,
  });
}

async function checkNotice(page: Page, extra?: string) {
  const notice = page.getByRole("region", { name: privacy });
  const summary = notice.locator("summary");
  await expect(summary).toHaveText("Read the full privacy notice");
  await expect(notice.locator("details")).toHaveJSProperty("open", false);
  expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("checkbox", { name: consent })).toHaveAccessibleDescription(
    /Synthetic test controller/,
  );
  await summary.focus();
  await summary.press("Enter");
  await expect(notice.locator("details")).toHaveJSProperty("open", true);
  await expect(notice.getByText("Who collects", { exact: true })).toBeVisible();
  await expect(notice.getByText("Your rights and contact", { exact: true })).toBeVisible();
  if (extra) await expect(notice.getByText(extra, { exact: true })).toBeVisible();
  await summary.press("Enter");
  await expect(notice.locator("details")).toHaveJSProperty("open", false);
}

for (const width of [393, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`Given an event with all actions, students can complete the three flows at ${width}px in ${theme}`, async ({
      page,
    }, info) => {
      test.skip(info.project.name !== "chromium", "This scenario sets its own viewport.");
      const event = await save();
      const base = `/attend/${event.code}`;
      const api = `**/api/event-attendance/${event.code}`;
      const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
      const choices = page.getByRole("navigation", { name: "What do you need to do?" });
      const getPass = choices.getByRole("link", { name: "Get my pass" });
      const checkIn = choices.getByRole("link", { name: "Check in with a PIN" });
      const excuse = choices.getByRole("link", { name: "Submit an excuse" });
      const id = page.getByRole("textbox", { name: "Student ID", exact: true });
      const name = page.getByRole("textbox", { name: "Full name", exact: true });
      const register = page.getByRole("button", { name: "Register and get my pass" });
      const height = width === 393 ? 852 : 900;
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto(base);
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
        document.documentElement.style.colorScheme = value;
      }, theme);
      await expect(page.getByRole("heading", { name: event.title, exact: true })).toBeVisible();
      await expect(getPass).toHaveAttribute("aria-current", "page");
      await expect(checkIn).toHaveAccessibleDescription("An officer gave you a PIN");
      for (const link of await choices.getByRole("link").all())
        expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(id).toBeInViewport({ ratio: 1 });
      const firstInput = (await id.boundingBox())!;
      await info.attach("registration layout", {
        body: JSON.stringify({ viewport: { width, height }, firstInput }),
        contentType: "application/json",
      });
      await screenshot(page, "registration-empty", width, theme);
      if (width === 393) expect(firstInput.y).toBeLessThan(393);
      await expect(name).toHaveAccessibleDescription(/Enter your full name as listed/);
      await checkNotice(page);
      if (theme === "light") {
        const scan = await new AxeBuilder({ page })
          .include(".ea-flow")
          .withRules(["color-contrast"])
          .analyze();
        expect(scan.violations.map(({ nodes }) => nodes.map((node) => node.target))).toEqual([]);
      }

      await id.fill(studentId);
      await name.fill("Wrong Synthetic Student");
      await page.getByRole("textbox", { name: "Program", exact: true }).fill("BSEd");
      await page.getByRole("checkbox", { name: consent }).check();
      await register.click();
      const registrationError = page
        .getByRole("alert")
        .filter({ hasText: "Check your student ID" });
      await expect(registrationError).toBeFocused();
      await expect(registrationError).toBeInViewport({ ratio: 1 });
      expect((await registrationError.boundingBox())!.y).toBeLessThan(
        (await register.boundingBox())!.y,
      );
      await expect(id).toHaveAttribute("aria-invalid", "true");
      await expect(name).toHaveAttribute("aria-invalid", "true");
      await expect(name).toHaveAccessibleDescription(/Enter your full name.*Check your student ID/);
      await screenshot(page, "registration-error", width, theme);
      await name.fill(fullName);
      await register.click();
      await expect(page.getByRole("heading", { name: "Your event pass" })).toBeFocused();
      const download = page.getByRole("link", { name: "Download pass image" });
      await expect(download).toHaveAttribute("download", "event-pass.png");
      await expect(download).toHaveAccessibleDescription(/Open it from your Downloads or Files/);
      expect((await download.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await screenshot(page, "registration-pass", width, theme);

      await checkIn.click();
      await expect(page).toHaveURL(/\?mode=pin$/);
      const pinHeading = page.getByRole("heading", { name: "PIN check-in", exact: true });
      await expect(pinHeading).toBeFocused();
      await expect(pinHeading).toBeInViewport({ ratio: 1 });
      await expect(crumbs.locator('[aria-current="page"]')).toHaveText("PIN check-in");
      await expect(checkIn).toHaveAttribute("aria-current", "page");
      const session = page.getByRole("combobox", { name: "Session", exact: true });
      await expect(session).toHaveValue(event.sessions[2]!.id);
      const options = await session.locator("option").evaluateAll((nodes) =>
        nodes.map((node) => ({
          text: node.textContent,
          disabled: (node as HTMLOptionElement).disabled,
        })),
      );
      expect(options.slice(0, 2)).toEqual([
        { text: "Earlier session · Closed", disabled: true },
        { text: "Upcoming session · Not open yet", disabled: true },
      ]);
      await checkNotice(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await screenshot(page, "pin-empty", width, theme);

      const pin = page.getByRole("textbox", { name: "Session PIN" });
      const sendPin = page.getByRole("button", { name: "Check in", exact: true });
      await id.fill(studentId);
      await name.fill(fullName);
      await page.getByRole("textbox", { name: "Program", exact: true }).fill("BSEd");
      await page.getByRole("checkbox", { name: consent }).check();
      const validPin = await pinFor(event, event.sessions[2]!.id);
      await pin.fill(validPin === "000000" ? "111111" : "000000");
      await sendPin.click();
      await expect(page.getByRole("alert").filter({ hasText: "current PIN" })).toBeFocused();
      await expect(pin).toHaveAttribute("aria-invalid", "true");
      await expect(pin).toHaveAccessibleDescription(/six-digit PIN.*try again/);
      await pin.fill(await pinFor(event, event.sessions[2]!.id));
      await sendPin.click();
      const confirmation = page.getByRole("heading", {
        name: "Attendance recorded for Morning check-in",
      });
      await expect(confirmation).toBeFocused();
      await screenshot(page, "pin-success", width, theme);
      await page.getByRole("button", { name: "Check in to another session" }).click();
      await expect(pinHeading).toBeFocused();
      await expect(session).toHaveValue(event.sessions[3]!.id);
      await expect(id).toHaveValue(studentId);
      await expect(name).toHaveValue(fullName);
      await expect(pin).toHaveValue("");

      await getPass.click();
      await expect(page).toHaveURL(/\?mode=registration$/);
      const attendanceCard = page.getByRole("region", { name: "My attendance" });
      const refresh = attendanceCard.getByRole("button", { name: "Check my attendance" });
      const status = attendanceCard.getByRole("status");
      const previousResults = attendanceCard.getByRole("list", {
        name: "Previous attendance results",
      });
      const lastChecked = attendanceCard.getByText(/^Last checked /);
      let attendanceRequests = 0;
      const countAttendance = (request: { url(): string }) => {
        if (new URL(request.url()).pathname.endsWith("/my-attendance")) attendanceRequests++;
      };
      page.on("request", countAttendance);
      try {
        await refresh.click();
        await expect(status).toHaveText("1 of 4 sessions recorded.");
        expect(attendanceRequests).toBe(1);
        const previousTimestamp = (await lastChecked.textContent()) ?? "";
        const previousTime = /^Last checked (.+)\. Scans made offline/.exec(previousTimestamp)?.[1];
        expect(previousTime).toBeTruthy();

        await page.context().setOffline(true);
        try {
          await refresh.click();
          await expect(status).toHaveText(
            `You're offline. Showing results from ${previousTime}. Reconnect and check again.`,
          );
          await expect(status).toBeFocused();
          await expect(previousResults).toContainText("Morning check-in:");
          await expect(lastChecked).toHaveText(previousTimestamp);
          expect(attendanceRequests).toBe(1);
        } finally {
          await page.context().setOffline(false);
        }

        let allowRetry!: () => void;
        const retryGate = new Promise<void>((resolve) => {
          allowRetry = resolve;
        });
        const newCheckedAt = previousTime?.includes("9:00")
          ? "2000-01-01T01:06:00.000Z"
          : "2000-01-01T01:00:00.000Z";
        await page.route(
          `${api}/my-attendance`,
          async (route) => {
            await retryGate;
            await route.fulfill({
              json: {
                checkedAt: newCheckedAt,
                sessions: [
                  {
                    id: event.sessions[2]!.id,
                    title: "Morning check-in",
                    opensAt: newCheckedAt,
                    state: "recorded",
                    checkedAt: newCheckedAt,
                  },
                  {
                    id: event.sessions[3]!.id,
                    title: "Newly recorded session",
                    opensAt: newCheckedAt,
                    state: "recorded",
                    checkedAt: newCheckedAt,
                  },
                ],
              },
            });
          },
          { times: 1 },
        );
        try {
          await refresh.click();
          await expect(status).toHaveText(`Checking again. Showing results from ${previousTime}.`);
          await expect(previousResults).toContainText("Morning check-in:");
        } finally {
          allowRetry();
        }
        await expect(status).toHaveText("2 of 2 sessions recorded.");
        await expect(attendanceCard.getByRole("list")).toContainText("Newly recorded session");
        await expect(lastChecked).not.toHaveText(previousTimestamp);
        await expect(previousResults).toHaveCount(0);
        expect(attendanceRequests).toBe(2);
      } finally {
        page.off("request", countAttendance);
      }

      await page.route(`${api}/my-attendance`, (route) => route.fulfill({ status: 500, json: {} }));
      await refresh.click();
      await expect(status).toContainText("Couldn't refresh. Showing results from");
      await expect(previousResults).toContainText("Morning check-in:");
      await page.unroute(`${api}/my-attendance`);

      await excuse.click();
      await expect(page).toHaveURL(/\?mode=excuse$/);
      await expect(
        page.getByRole("heading", { name: "Submit an excuse", exact: true }),
      ).toBeFocused();
      await expect(excuse).toHaveAttribute("aria-current", "page");
      await expect(name).toHaveAccessibleDescription(/Enter your full name as listed/);
      await expect(page.getByLabel("Supporting file (optional)")).toHaveAccessibleDescription(
        /Don't upload unrelated medical details/,
      );
      const existingExcuse = page.getByRole("link", { name: /Already sent one/ });
      await expect(existingExcuse).toHaveCSS("text-decoration-line", "underline");
      expect((await existingExcuse.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await checkNotice(page, "How we use your excuse");
      await page.evaluate(() => window.scrollTo(0, 0));
      await screenshot(page, "excuse-empty", width, theme);
      await id.fill(studentId);
      await name.fill(fullName);
      await page.getByRole("checkbox", { name: /^Earlier session/ }).check();
      await page.locator("textarea[name=reason]").fill("Synthetic reason for a missed session.");
      await page.getByRole("checkbox", { name: consent }).check();
      await page.getByRole("button", { name: "Submit excuse", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Excuse submitted" })).toBeFocused();
      const reference = (await page.getByLabel("Excuse code").textContent())!;
      await page.getByRole("link", { name: "Check status", exact: true }).click();
      await expect(page).toHaveURL(/\/excuse\/status$/);
      expect(page.url()).not.toContain(reference);
      await expect(page.getByRole("textbox", { name: "Excuse code" })).toHaveValue(reference);
      await expect(id).toHaveValue("");
      const lookup = page.getByRole("form", { name: "Check excuse status" });
      const checkStatus = lookup.getByRole("button", { name: "Check status" });
      await id.fill(studentId);
      await checkStatus.click();
      const prior = page.getByRole("region", { name: "Excuse status" });
      await expect(prior).toContainText("Waiting for a decision");
      let continueLookup!: () => void;
      const pauseLookup = new Promise<void>((resolve) => {
        continueLookup = resolve;
      });
      await page.route(`${api}/excuses`, async (route) => {
        await pauseLookup;
        await route.continue();
      });
      try {
        await id.fill("WRONG-001");
        await checkStatus.click();
        await expect(prior).toHaveCount(0);
        await expect(lookup.getByRole("button", { name: "Checking…" })).toBeDisabled();
      } finally {
        continueLookup();
      }
      await expect(lookup.getByRole("alert")).toBeFocused();
      await expect(lookup.getByRole("alert")).toContainText("We couldn't find an excuse");
      await expect(prior).toHaveCount(0);
      await screenshot(page, "excuse-status-failure", width, theme);
    });
  }
}

test("Given a closed registration and one open PIN session, discovery persists and the single session has no restart action", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "chromium", "This scenario sets its own viewport.");
  const now = Date.now();
  const publicEvent = CURRENT_EVENTS[0]!;
  const session = {
    id: randomUUID(),
    title: "Only open session",
    opensAt: new Date(now - 60_000).toISOString(),
    closesAt: new Date(now + 3_600_000).toISOString(),
  };
  const event = await save({
    publicEventId: publicEvent.id,
    registrationClosesAt: new Date(now - 60_000).toISOString(),
    excuseDeadline: new Date(now - 60_000).toISOString(),
    sessions: [session],
    privacyNotice: {},
  });
  const href = `/attend/${event.code}`;
  try {
    await page.setViewportSize({ width: 320, height: 800 });
    for (const path of ["/attendance", `/events/${publicEvent.slug}`]) {
      await page.goto(path);
      const link = page
        .getByRole("link", { name: "Attendance and excuses", exact: true })
        .and(page.locator(`a[href="${href}"]`));
      await expect(link).toHaveCount(1);
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      if (path === "/attendance")
        expect(
          (await page.getByRole("link", { name: publicEvent.title, exact: true }).boundingBox())!
            .height,
        ).toBeGreaterThanOrEqual(44);
    }
    await page.goto(href);
    const choices = page.getByRole("navigation", { name: "What do you need to do?" });
    await expect(choices.getByRole("link")).toHaveCount(1);
    await expect(choices.getByRole("link", { name: "Check in with a PIN" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("region", { name: privacy })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: consent })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    await page.getByRole("textbox", { name: "Student ID" }).fill(studentId);
    await page.getByRole("textbox", { name: "Full name" }).fill(fullName);
    await page.getByRole("textbox", { name: "Program" }).fill("BSEd");
    await page.getByRole("textbox", { name: "Session PIN" }).fill(await pinFor(event, session.id));
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Attendance recorded for Only open session" }),
    ).toBeFocused();
    await expect(page.getByRole("button", { name: "Check in to another session" })).toHaveCount(0);
  } finally {
    await save({ ...event, status: "closed", publicEventId: null });
  }
});
