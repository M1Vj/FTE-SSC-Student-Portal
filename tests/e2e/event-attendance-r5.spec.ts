import { mkdirSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { testTempPath } from "../fixtures/temporary-directory";
import type { AttendanceEvent } from "../../src/domain/event-attendance";
import type { PassReceipt } from "../../src/domain/event-pass";

const endpoint = "/api/admin/event-attendance";
const scanEndpoint = `${endpoint}/scanner`;
test.setTimeout(90000);
async function fixture(page: Page) {
  await adminLogin(page);
  const now = Date.now();
  const students = [1, 2].map((i) => ({
    studentId: `R5-${i}`,
    name: `Synthetic R5 ${i}`,
    program: "BSEd",
  }));
  const response = await page.request.post(endpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "save",
      event: {
        title: `R5 ${randomUUID()}`,
        date: "2026-10-24",
        venue: "Synthetic hall",
        description: "",
        status: "open",
        privacyNotice: attendanceNotice,
        fields: ["name", "program"],
        roster: students,
        registrationOpensAt: new Date(now - 60000).toISOString(),
        registrationClosesAt: new Date(now + 3600000).toISOString(),
        sessions: ["AM In", "PM In"].map((title) => ({
          id: randomUUID(),
          title,
          opensAt: new Date(now - 60000).toISOString(),
          closesAt: new Date(now + 3600000).toISOString(),
        })),
      },
    },
  });
  expect(response.ok()).toBe(true);
  const event: AttendanceEvent = (await response.json()).event;
  const passes: PassReceipt[] = [];
  for (const student of students) {
    const registered = await page.request.post(`/api/event-attendance/${event.code}`, {
      data: {
        student,
        credential: randomBytes(32).toString("base64url"),
        consent: true,
        noticeVersion: attendanceNotice.version,
        website: "",
      },
    });
    expect(registered.ok()).toBe(true);
    passes.push(await registered.json());
  }
  return { event, passes };
}
async function record(page: Page, event: AttendanceEvent, pass: PassReceipt) {
  const response = await page.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "scan",
      code: event.code,
      sessionId: event.sessions[0]!.id,
      attemptId: randomUUID(),
      token: pass.token,
    },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}
async function openEvent(page: Page, event: AttendanceEvent) {
  await page.goto("/admin/event-attendance");
  await page.getByRole("button", { name: event.title, exact: true }).click();
  await expect(page.locator("#attendance-session-summary")).toBeVisible();
}
async function shot(page: Page, name: string) {
  const shots = testTempPath("fte-orc/att/shots");
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}-r5.png`, fullPage: false });
}
test("R5 public empty-field boundaries contrast in both themes", async ({ page }) => {
  const { event } = await fixture(page);
  await page.goto(`/attend/${event.code}`);
  for (const width of [390, 1440])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
      const ratios = await page
        .locator('.ea-public input:not([type="checkbox"]):visible')
        .first()
        .evaluate((input) => {
          const luminance = (color: string) => {
            const channels = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map((c) => {
                const v = Number(c) / 255;
                return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
              });
            return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
          };
          const style = getComputedStyle(input);
          const border = luminance(style.borderTopColor);
          return [
            style.backgroundColor,
            getComputedStyle(input.closest(".ea-public")!).backgroundColor,
          ].map((color) => {
            const surface = luminance(color);
            return (Math.max(border, surface) + 0.05) / (Math.min(border, surface) + 0.05);
          });
        });
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(3);
      await shot(page, `public-registration-${width}-${theme}`);
    }
});
async function confirmMorning(page: Page) {
  const select = page.getByRole("combobox", { name: "Scanner session", exact: true });
  await expect(select).toHaveValue("");
  await select.selectOption({ label: "AM In" });
  await page.getByRole("button", { name: "Switch to AM In", exact: true }).click();
}
test("R5 camera respects current feedback and holds the session until response", async ({
  page,
}) => {
  const { event, passes } = await fixture(page);
  await page.addInitScript(() => {
    const state = window as typeof window & { __decode?: string; __vibrations?: number };
    state.__vibrations = 0;
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: () => {
        state.__vibrations!++;
        return true;
      },
    });
    Object.defineProperty(navigator, "userAgentData", { configurable: true, value: undefined });
    class Detector {
      static async getSupportedFormats() {
        return ["qr_code"];
      }
      async detect() {
        const rawValue = state.__decode;
        state.__decode = undefined;
        return rawValue
          ? [
              {
                rawValue,
                cornerPoints: [
                  { x: 20, y: 20 },
                  { x: 500, y: 20 },
                  { x: 500, y: 500 },
                  { x: 20, y: 500 },
                ],
              },
            ]
          : [];
      }
    }
    Object.defineProperty(window, "BarcodeDetector", { configurable: true, value: Detector });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 640;
        const draw = () => canvas.getContext("2d")!.fillRect(0, 0, 640, 640);
        draw();
        const timer = setInterval(draw, 50);
        const stream = canvas.captureStream(12);
        for (const track of stream.getTracks()) {
          const stop = track.stop.bind(track);
          track.stop = () => {
            clearInterval(timer);
            stop();
          };
        }
        return stream;
      },
    });
  });
  await page.goto(`/admin/event-attendance/${event.code}/scan`);
  await confirmMorning(page);
  await page.getByRole("button", { name: "Start camera", exact: true }).click();
  await expect(page.getByText("Camera on", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sound and vibration: On", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const posted = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route(`**${scanEndpoint}`, async (route) => {
    if (route.request().method() !== "POST" || route.request().postDataJSON()?.action !== "scan")
      return route.continue();
    started();
    await gate;
    await route.continue();
  });
  await page.evaluate((token) => {
    (window as typeof window & { __decode?: string }).__decode = token;
  }, passes[0]!.token);
  await posted;
  const select = page.getByRole("combobox", { name: "Scanner session", exact: true });
  try {
    await expect(select).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.locator(".ea-scan-result")).toContainText("Recorded");
  await expect(page.locator(".ea-scanner-session")).toContainText(/AM In.*1 recorded/);
  await expect
    .poll(() =>
      page.evaluate(() => (window as typeof window & { __vibrations?: number }).__vibrations),
    )
    .toBe(1);
  await page.unroute(`**${scanEndpoint}`);
  await page.getByRole("button", { name: "Sound and vibration: On", exact: true }).click();
  await page.evaluate((token) => {
    (window as typeof window & { __decode?: string }).__decode = token;
  }, passes[1]!.token);
  await expect(page.locator(".ea-scanner-session")).toContainText(/AM In.*2 recorded/);
  expect(
    await page.evaluate(() => (window as typeof window & { __vibrations?: number }).__vibrations),
  ).toBe(1);
  await page.setViewportSize({ width: 390, height: 800 });
  await shot(page, "scanner-recorded-390");
  await expect(select).toBeEnabled();
  await select.selectOption(event.sessions[1]!.id);
  const switchSession = page.getByRole("dialog", { name: "Switch to PM In?", exact: true });
  await expect(switchSession).toBeVisible();
  await expect(select).toHaveValue(event.sessions[0]!.id);
  await switchSession.getByRole("button", { name: "Switch to PM In", exact: true }).click();
  await expect(switchSession).toBeHidden();
  await expect(select).toHaveValue(event.sessions[1]!.id);
  await expect(page.locator(".ea-scanner-session")).toContainText(/PM In.*· 0 recorded$/);
});
test("Sign-out clears another scanner tab and rejects its pending preparation", async ({
  page,
}) => {
  const { event } = await fixture(page);
  const scanner = await page.context().newPage();
  await scanner.goto(`/admin/event-attendance/${event.code}/scan`);
  const prepare = async () => {
    await scanner.getByRole("button", { name: "More", exact: true }).click();
    await scanner.getByRole("button", { name: "Prepare offline", exact: true }).click();
  };
  await prepare();
  await expect(scanner.getByText(/Offline list saved until/)).toBeVisible();

  // Keep this scanner's roster visible from its offline roster in a second tab.
  await scanner.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    window.dispatchEvent(new Event("offline"));
  });
  await scanner.getByRole("button", { name: "Find student", exact: true }).click();
  await scanner.getByRole("textbox", { name: /Student ID or name/ }).fill("R5-1");
  await scanner.getByRole("button", { name: "Search registrations", exact: true }).click();
  await expect(scanner.getByText(/R5-1 · Synthetic R5 1 · BSEd/)).toBeVisible();
  await scanner.keyboard.press("Escape");

  // Pause delivery to the app after the real response body is downloaded, so
  // the scanner's network timeout does not determine the order of this test.
  await scanner.evaluate(() => {
    const fetch = window.fetch.bind(window);
    const delivery = Promise.withResolvers<void>();
    window.addEventListener("release-test-preparation", () => delivery.resolve(), { once: true });
    window.fetch = async (input, init) => {
      const response = await fetch(input, init);
      if (
        typeof input === "string" &&
        input.includes("/api/admin/event-attendance/scanner") &&
        init?.method === "POST" &&
        typeof init.body === "string" &&
        init.body.includes('"action":"prepare"') &&
        response.ok
      ) {
        const json = response.json.bind(response);
        response.json = async () => {
          const snapshot = await json();
          document.documentElement.dataset.preparationReady = "true";
          await delivery.promise;
          return snapshot;
        };
      }
      return response;
    };
  });
  await prepare();
  await expect(scanner.locator("html")).toHaveAttribute("data-preparation-ready", "true");
  await page.getByRole("button", { name: /^Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(
    scanner
      .locator(".ea-scanner")
      .getByRole("status")
      .filter({ hasText: "Scanner session ended or could not be verified." }),
  ).toBeVisible();
  await expect(
    scanner.locator(".ea-scanner").getByRole("button", { name: "Reload scanner", exact: true }),
  ).toBeVisible();
  await expect(
    scanner
      .locator(".ea-scanner")
      .getByRole("link", { name: "Back to event attendance", exact: true }),
  ).toBeVisible();
  await expect(scanner.locator(".ea-scanner").getByText(/\bSigned out\b/i)).toHaveCount(0);

  await scanner.evaluate(() => window.dispatchEvent(new Event("release-test-preparation")));
  await page.waitForURL((url) => !url.pathname.startsWith("/admin"));
  await expect(scanner.getByText(/R5-1 · Synthetic R5 1 · BSEd/)).toHaveCount(0);
  await expect(scanner.getByRole("button", { name: "Find student", exact: true })).toHaveCount(0);
  expect(
    await scanner.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("fte-event-attendance-v1", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise<number>((resolve, reject) => {
          const request = db.transaction("snapshots").objectStore("snapshots").count();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      } finally {
        db.close();
      }
    }),
  ).toBe(0);
});
test("Scanner cannot restart after access denial and sign-out cancellation", async ({ page }) => {
  const { event } = await fixture(page);
  await page.addInitScript(() => {
    const state = window as typeof window & {
      releaseCameraStart?: () => void;
      delayedCameraTrack?: MediaStreamTrack;
    };
    let requests = 0;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => {
        if (++requests > 1)
          return Promise.reject(new DOMException("Unexpected fallback request", "NotAllowedError"));
        return new Promise<MediaStream>((resolve) => {
          state.releaseCameraStart = () => {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 32;
            canvas.getContext("2d")?.fillRect(0, 0, 32, 32);
            const stream = canvas.captureStream(1);
            state.delayedCameraTrack = stream.getVideoTracks()[0]!;
            resolve(stream);
          };
        });
      },
    });
  });
  const denial = "Scanner access denied by the test fixture.";
  let deny = false;
  await page.route(
    (url) => url.pathname === scanEndpoint && url.searchParams.get("counts") === "1",
    async (route) => {
      if (!deny || route.request().method() !== "GET") return route.continue();
      return route.fulfill({ status: 403, json: { error: denial } });
    },
  );
  await page.goto(`/admin/event-attendance/${event.code}/scan`);
  await confirmMorning(page);
  const start = page.getByRole("button", { name: "Start camera", exact: true });
  await expect(start).toBeEnabled();
  await start.click();
  await page.waitForFunction(
    () =>
      typeof (window as typeof window & { releaseCameraStart?: () => void }).releaseCameraStart ===
      "function",
  );
  deny = true;
  await expect(
    page.getByRole("status").filter({ hasText: "Scanner access was denied. Sign in again" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(denial, { exact: true })).toHaveCount(0);
  await expect(start).toBeDisabled();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("fte-attendance-signout-start"));
    window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
    (window as typeof window & { releaseCameraStart?: () => void }).releaseCameraStart?.();
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as typeof window & { delayedCameraTrack?: MediaStreamTrack }).delayedCameraTrack
            ?.readyState,
      ),
    )
    .toBe("ended");
  await expect(page.getByText("Camera on", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "Camera is blocked." })).toHaveCount(0);
  await expect(start).toBeDisabled();
});
test("R5 live rows, provisional caption and removal failure inside modal", async ({
  page,
  browser,
}) => {
  const { event, passes } = await fixture(page);
  const peer = await browser.newContext();
  try {
    const officer = await peer.newPage();
    await adminLogin(officer);
    await openEvent(page, event);
    await expect(page.locator("#attendance-session-summary")).toContainText(
      "2 not recorded (provisional)",
    );
    await expect(page.getByRole("alert").filter({ hasText: "provisional" })).toBeVisible();
    await record(officer, event, passes[0]!);
    await expect(page.getByRole("button", { name: "Remove R5-1", exact: true })).toBeVisible({
      timeout: 15000,
    });
    await page.getByRole("tab", { name: "Absentees", exact: true }).click();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await record(officer, event, passes[1]!);
    await expect(page.locator("tbody tr")).toHaveCount(0, { timeout: 15000 });
    await page.getByRole("tab", { name: "Attendees", exact: true }).click();
    await page.getByRole("button", { name: "Remove R5-1", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /Remove attendance for R5-1/ });
    await dialog.getByLabel("Removal reason").fill("Synthetic correction");
    let removals = 0;
    await page.route(`**${endpoint}`, async (route) => {
      if (
        route.request().method() === "POST" &&
        route.request().postDataJSON()?.action === "remove"
      ) {
        removals++;
        if (removals === 2) {
          // The change lands, but the browser never receives the reply.
          const result = await route.fetch();
          expect(result.ok()).toBe(true);
          return route.abort("connectionreset");
        }
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Synthetic removal outage" }),
        });
      }
      return route.continue();
    });
    await dialog.getByRole("button", { name: "Confirm removal", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "The record is still in the attendee table. Review the reason before confirming removal again.",
    );
    await expect(dialog.getByRole("alert")).toBeFocused();
    expect(removals).toBe(1);
    await expect(page.getByText("Synthetic removal outage", { exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel("Removal reason")).toHaveValue("Synthetic correction");
    await shot(page, `admin-removal-error-${test.info().project.name}`);
    await dialog.getByRole("button", { name: "Confirm removal", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByText("The selected record is no longer in the attendee table."),
    ).toBeFocused();
    await expect(page.getByRole("button", { name: "Remove R5-1", exact: true })).toHaveCount(0);
    expect(removals).toBe(2);
    await page.unroute(`**${endpoint}`);
    await page.getByRole("button", { name: "Remove R5-2", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel removal", exact: true }).click();
    await shot(page, `admin-attendees-${test.info().project.name}`);
  } finally {
    await peer.close();
  }
});
test("R5 admin pass actions use kit and prepared devices keep finished sessions provisional", async ({
  page,
}) => {
  const { event } = await fixture(page);
  const prepared = await page.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: { action: "prepare", code: event.code, deviceId: randomUUID() },
  });
  expect(prepared.ok()).toBe(true);
  const response = await page.request.post(endpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "save",
      code: event.code,
      revision: event.revision,
      event: {
        ...event,
        sessions: event.sessions.map((s) => ({
          ...s,
          opensAt: new Date(Date.now() - 120000).toISOString(),
          closesAt: new Date(Date.now() - 60000).toISOString(),
        })),
      },
    },
  });
  expect(response.ok()).toBe(true);
  await openEvent(page, event);
  await expect(page.locator("#attendance-session-summary")).toContainText(
    "2 not recorded (provisional)",
  );
  await expect(page.getByRole("alert").filter({ hasText: "prepared device" })).toBeVisible();
  await page.getByRole("tab", { name: "Registrations", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Reissue reason for R5-1", exact: true })
    .fill("Synthetic lost pass");
  await page.getByRole("button", { name: "Reissue R5-1", exact: true }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toHaveClass(
    /admin-kit-button/,
  );
  await expect(page.getByRole("link", { name: "Download image", exact: true })).toHaveClass(
    /admin-kit-button/,
  );
  await shot(page, `admin-reissue-${test.info().project.name}`);
});
