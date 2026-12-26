import { mkdirSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import {
  expect,
  test,
  type BrowserContext,
  type Dialog,
  type Page,
  type Request,
  type Response,
} from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture, saveAttendanceFixture } from "./helpers/attendance-fixtures";
import { attendanceAfterShots } from "./helpers/attendance-after-shots";
import { injectCamera } from "./helpers/scanner-camera";
import {
  SCAN_ACK_MS,
  SCAN_RETRY_HOLD_MS,
} from "../../src/components/admin/event-attendance/scanner-feedback";
import type { AttendanceEvent } from "../../src/domain/event-attendance";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { testTempPath } from "../fixtures/temporary-directory";
import type { PassReceipt } from "../../src/domain/event-pass";
test.describe.configure({ mode: "serial" });
test.setTimeout(120000);
let context: BrowserContext;
let publicContext: BrowserContext;
let admin: Page;
let student: Page;
let scanner: Page;
let event: AttendanceEvent;
const passes: PassReceipt[] = [];
const endpoint = "/api/admin/event-attendance";
const scanEndpoint = `${endpoint}/scanner`;
const csvCode = (href: string | null) => new URLSearchParams(href!.split("?")[1]).get("code")!;
const shots =
  process.env.FTE_ATTENDANCE_E2E_SHOTS ?? testTempPath("fte-orc/ux/shots/att-regression");

test("R6 admin can retire a stale device with a reason and recover FINAL fines", async ({
  page,
}) => {
  await adminLogin(page);
  const endpoint = "/api/admin/event-attendance";
  const headers = { Origin: "http://localhost:3002" };
  const created = await page.request.post(endpoint, {
    headers,
    data: {
      action: "save",
      event: {
        title: "R6 stale device",
        date: "2026-10-25",
        venue: "",
        description: "",
        status: "closed",
        fields: ["name"],
        roster: [],
        privacyNotice: attendanceNotice,
        sessions: [
          {
            id: randomUUID(),
            title: "Ended",
            opensAt: "2026-10-20T00:00:00Z",
            closesAt: "2026-10-20T01:00:00Z",
          },
        ],
      },
    },
  });
  expect(created.ok()).toBe(true);
  const event = (await created.json()).event;
  const device = randomUUID();
  expect(
    (
      await page.request.post(scanEndpoint, {
        headers,
        data: { action: "prepare", code: event.code, deviceId: device },
      })
    ).ok(),
  ).toBe(true);
  const read = () => page.request.get(`${endpoint}?code=${event.code}`).then((r) => r.json());
  expect((await read()).fines.status).toBe("PROVISIONAL");
  await page.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await page.getByRole("tab", { name: "Devices and files" }).click();
  const section = page.getByRole("region", { name: "Prepared devices" });
  await expect(section).toContainText(`Device ${device.slice(-4)}`);
  await expect(section).not.toContainText(device);
  await expect(section).not.toContainText("env:");
  const deviceShots = testTempPath("fte-orc/att/shots");
  mkdirSync(deviceShots, { recursive: true });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await section.screenshot({ path: `${deviceShots}/r6-prepared-devices-${width}.png` });
    if (width === 390) {
      const serviceShots = testTempPath("fte-orc/svc/shots");
      mkdirSync(serviceShots, { recursive: true });
      await section.screenshot({ path: `${serviceShots}/prepared-devices-390-light.png` });
    }
    await page.screenshot({
      path: `${deviceShots}/attux-merge-devices-${width}.png`,
    });
  }
  await section.getByRole("button", { name: "Retire device…", exact: true }).click();
  const retire = page.getByRole("dialog", { name: "Retire device" });
  await retire.getByRole("textbox").fill("Lost device; evidence unavailable");
  await retire.getByRole("button", { name: "Retire device", exact: true }).click();
  await expect(section).toContainText("No prepared devices.");
  expect((await read()).fines.status).toBe("FINAL");
});

test("Scenario: scanner clears stale search matches and confirms a recovered walk-in", async ({
  page,
}) => {
  await adminLogin(page);
  const now = Date.now();
  const roster = [
    { studentId: "LOOKUP-1", name: "Synthetic Registered Student" },
    { studentId: "WALKIN-2", name: "Synthetic Walk-in Student" },
  ];
  const created = await postAttendanceFixture(page.request, endpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "save",
      event: {
        title: "Synthetic scanner recovery",
        date: "2026-11-30",
        venue: "",
        description: "",
        status: "open",
        fields: ["name"],
        roster,
        privacyNotice: attendanceNotice,
        registrationOpensAt: new Date(now - 3600000).toISOString(),
        registrationClosesAt: new Date(now + 3600000).toISOString(),
        sessions: [
          {
            id: randomUUID(),
            title: "Test session",
            opensAt: new Date(now - 3600000).toISOString(),
            closesAt: new Date(now + 3600000).toISOString(),
          },
        ],
      },
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { event } = (await created.json()) as { event: AttendanceEvent };
  const registered = await page.request.post(`/api/event-attendance/${event.code}`, {
    data: {
      student: roster[0],
      credential: randomBytes(32).toString("base64url"),
      noticeVersion: attendanceNotice.version,
      consent: true,
      website: "",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  await page.goto(`/admin/event-attendance/${event.code}/scan`);
  await page.getByRole("radio", { name: "Help desk", exact: true }).check();
  const desk = page.getByRole("region", { name: "Help desk" });
  const search = desk.getByRole("button", { name: "Search registrations" });
  const query = desk.getByLabel("Student ID or name");
  const oldRecord = desk.getByRole("button", { name: "Record LOOKUP-1", exact: true });
  await query.fill("LOOKUP-1");
  await search.click();
  await expect(oldRecord).toBeEnabled();

  const release = Promise.withResolvers<void>();
  await page.route(
    (url) => url.pathname === scanEndpoint && url.searchParams.get("q") === "WALKIN-2",
    async (route) => {
      await release.promise;
      await route.abort("failed");
    },
    { times: 1 },
  );
  await query.fill("WALKIN-2");
  await search.click();
  try {
    await expect(desk.getByRole("status")).toHaveText("Searching…", { timeout: 2500 });
    await expect(oldRecord).toHaveCount(0, { timeout: 2500 });
  } finally {
    release.resolve();
  }
  await expect(desk.getByRole("status")).toContainText("Search failed");
  await expect(oldRecord).toHaveCount(0);
  const connectionError = page.getByText(/^Connection unavailable/);
  await expect(connectionError).toBeVisible();
  await search.click();
  await expect(desk.getByRole("status")).toHaveText("No registration found for WALKIN-2.");
  await expect(connectionError).toHaveCount(0);

  await desk.getByRole("button", { name: "Record walk-in", exact: true }).click();
  await expect(desk.getByRole("textbox", { name: "Student ID", exact: true })).toHaveValue(
    "WALKIN-2",
  );
  await desk.getByRole("textbox", { name: "Full name", exact: true }).fill(roster[1]!.name);
  await desk.getByRole("checkbox", { name: "I checked the student's physical school ID" }).check();
  await desk.getByRole("button", { name: "Record walk-in for Test session", exact: true }).click();
  const result = page.getByRole("status").filter({ hasText: "Walk-in recorded" });
  await expect(result).toBeVisible();
  await expect(result).toContainText("Saved as a walk-in. You confirmed their school ID.");
  await expect(result.getByText("Check the school ID", { exact: true })).toHaveCount(0);
  await expect(connectionError).toHaveCount(0);
});

test("R3 reprepare refreshes mounted revision, sessions and camera callback while preserving evidence", async ({
  browser,
}) => {
  const now = Date.now();
  const created = await postAttendanceFixture(admin.request, endpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "save",
      event: {
        title: "Synthetic reprepare",
        date: "2026-10-24",
        venue: "",
        description: "",
        status: "open",
        fields: ["name"],
        privacyNotice: attendanceNotice,
        registrationOpensAt: new Date(now - 3600000).toISOString(),
        registrationClosesAt: new Date(now + 3600000).toISOString(),
        sessions: [
          {
            id: randomUUID(),
            title: "Original session",
            opensAt: new Date(now - 3600000).toISOString(),
            closesAt: new Date(now + 3600000).toISOString(),
          },
        ],
        roster: [1, 2, 3].map((i) => ({ studentId: `R3-${i}`, name: `Synthetic Reprepare ${i}` })),
      },
    },
  });
  expect(created.ok()).toBe(true);
  let current: AttendanceEvent = (await created.json()).event;
  const registered = [];
  for (const student of current.roster) {
    const response = await publicContext.request.post(`/api/event-attendance/${current.code}`, {
      data: {
        student,
        credential: randomBytes(32).toString("base64url"),
        noticeVersion: attendanceNotice.version,
        consent: true,
        website: "",
      },
    });
    expect(response.ok()).toBe(true);
    registered.push(await response.json());
  }
  const device = await browser.newContext();
  const page = await device.newPage();
  page.setDefaultTimeout(15000);
  const prepare = async () => {
    const response = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === scanEndpoint &&
        r.request().method() === "POST" &&
        r.request().postDataJSON()?.action === "prepare",
    );
    await menu(page, "Prepare offline");
    const snapshot = await (await response).json();
    await expect
      .poll(() =>
        page.evaluate(async (code) => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open("fte-event-attendance-v1", 1);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          try {
            return await new Promise<number | undefined>((resolve, reject) => {
              const tx = db.transaction("snapshots");
              const request = tx.objectStore("snapshots").getAll();
              tx.oncomplete = () => resolve(request.result.find((s) => s.code === code)?.revision);
              tx.onabort = () => reject(tx.error);
            });
          } finally {
            db.close();
          }
        }, current.code),
      )
      .toBe(snapshot.revision);
  };
  try {
    await adminLogin(page);
    await injectCamera(page);
    await page.goto(`/admin/event-attendance/${current.code}/scan`);
    console.log("R3 mounted scanner opened");
    await prepare();
    console.log("R3 initial snapshot persisted");
    await expect(
      page.getByRole("status").filter({ hasText: "Offline list saved until" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Start camera", exact: true }).click();
    await cameraRunning(page);
    console.log("R3 camera running");
    await device.setOffline(true);
    await page.evaluate((token) => {
      (window as typeof window & { __decode?: string }).__decode = token;
    }, registered[0].token);
    await expect(page.locator(".ea-scan-pending")).toBeVisible();
    console.log("R3 initial offline camera evidence queued");
    const original = (await queueRows(page))[0]!;
    // Keep the pre-existing evidence local while preparing online.
    await page.route("**/api/admin/event-attendance/scanner", (route) =>
      route.request().method() === "POST" && route.request().postDataJSON()?.action === "sync"
        ? route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "Synthetic retry later" }),
          })
        : route.continue(),
    );
    await device.setOffline(false);
    const added = { ...current.sessions[0]!, id: randomUUID(), title: "Added session" };
    const saved = await postAttendanceFixture(admin.request, endpoint, {
      headers: { Origin: "http://localhost:3002" },
      data: {
        action: "save",
        code: current.code,
        revision: current.revision,
        event: {
          ...current,
          title: "Synthetic refreshed title",
          sessions: [...current.sessions, added],
        },
      },
    });
    expect(saved.ok()).toBe(true);
    current = (await saved.json()).event;
    console.log("R3 event revision updated", current.revision);
    await prepare();
    console.log("R3 new snapshot persisted");
    await expect(
      page.getByRole("status").filter({ hasText: "Offline list saved until" }),
    ).toBeVisible();
    await device.setOffline(true);
    await page.getByRole("button", { name: "Find student", exact: true }).click();
    await page.getByRole("textbox", { name: /Student ID or name/ }).fill("R3-2");
    await page.getByRole("button", { name: "Search registrations", exact: true }).click();
    await expect(page.getByRole("button", { name: "Record R3-2", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Record R3-2", exact: true }).click();
    await expect.poll(async () => (await queueRows(page)).length).toBe(2);
    await expect(
      page.getByRole("combobox", { name: "Scanner session", exact: true }).locator("option"),
    ).toContainText(["Original session", "Added session"]);
    await expect(page.locator(".ea-scanner-title")).toHaveText("Synthetic refreshed title");
    await page
      .getByRole("combobox", { name: "Scanner session", exact: true })
      .selectOption(added.id);
    await page.getByRole("button", { name: "Switch to Added session", exact: true }).click();
    await page.getByRole("button", { name: "Resume scanning", exact: true }).click();
    // This callback was installed before preparation changed the page revision.
    await page.evaluate((token) => {
      (window as typeof window & { __decode?: string }).__decode = token;
    }, registered[2].token);
    await expect.poll(async () => (await queueRows(page)).length).toBe(3);
    expect((await queueRows(page)).find((row) => row.attemptId === original.attemptId)).toEqual(
      original,
    );
  } finally {
    await device.close();
  }
});
async function detail() {
  const r = await admin.request.get(`${endpoint}?code=${event.code}`);
  expect(r.ok()).toBe(true);
  return r.json();
}
async function save(patch: Partial<AttendanceEvent>) {
  const current = (await detail()).event;
  const r = await postAttendanceFixture(admin.request, endpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "save",
      code: event.code,
      revision: current.revision,
      event: { ...current, ...patch },
    },
  });
  expect(r.ok()).toBe(true);
  event = (await r.json()).event;
}
async function shot(page: Page, name: string, publicPage = false, scannerState = false) {
  if (scannerState) await attendanceAfterShots(page, name);
  const originalViewport = page.viewportSize();
  mkdirSync(shots, { recursive: true });
  for (const width of scannerState ? [390] : [390, 1440])
    for (const theme of publicPage ? ["light", "dark"] : ["light"]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      if (scannerState && (await page.locator(".ea-scan-result").count())) {
        const box = await page.locator(".ea-scan-result").boundingBox();
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(800);
        expect(await page.locator(".admin-tabbar").isVisible()).toBe(false);
      }
      await page.screenshot({
        path: `${shots}/${name}-${width}-${theme}-r5.png`,
        fullPage: !scannerState,
      });
    }
  if (originalViewport) await page.setViewportSize(originalViewport);
}
async function menu(page: Page, label: string) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Scanner actions", exact: true })).toBeHidden();
}
async function confirmMorning(page: Page) {
  const select = page.getByRole("combobox", { name: "Scanner session", exact: true });
  await expect(select).toHaveValue("");
  await select.selectOption(event.sessions[0]!.id);
  await page
    .getByRole("button", { name: `Switch to ${event.sessions[0]!.title}`, exact: true })
    .click();
  await expect(select).toHaveValue(event.sessions[0]!.id);
}
async function cameraRunning(page: Page) {
  await expect(page.getByText("Camera on", { exact: true })).toBeVisible();
}
async function decode(token: string) {
  await scanner.evaluate((token) => {
    (window as typeof window & { __decode?: string }).__decode = token;
  }, token);
}
async function queueRows(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("fte-event-attendance-v1", 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    try {
      return await new Promise<
        Array<{ attemptId: string; capturedAt: string; ack?: { status: string } }>
      >((resolve, reject) => {
        const tx = db.transaction("attempts");
        const r = tx.objectStore("attempts").getAll();
        tx.oncomplete = () => resolve(r.result);
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
}
test.beforeAll(async ({ browser }, info) => {
  context = await browser.newContext({
    viewport: { width: info.project.name === "mobile-393" ? 393 : 1440, height: 800 },
  });
  publicContext = await browser.newContext({ viewport: info.project.use.viewport });
  admin = await context.newPage();
  student = await publicContext.newPage();
  await adminLogin(admin);
});
test.afterAll(async () => {
  await context?.close();
  await publicContext?.close();
});
test("create event, independent registration window, roster and hidden draft", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  await admin.goto("/admin/event-attendance");
  await expect(
    admin.getByRole("button", { name: "New attendance event", exact: true }),
  ).toBeVisible();
  if (info.project.name === "chromium") await shot(admin, "admin-list");
  await admin.getByRole("button", { name: "New attendance event", exact: true }).click();
  await admin
    .getByRole("textbox", { name: "Title", exact: true })
    .fill(`Synthetic assembly ${info.project.name} ${randomUUID()}`);
  await admin.getByLabel("Venue", { exact: false }).fill("Synthetic hall");
  await admin.getByRole("button", { name: "Add session", exact: true }).click();
  await admin.getByLabel("Session 2 title").fill("PM In");
  await admin.getByText("Paste or upload a CSV instead", { exact: true }).click();
  await admin
    .getByLabel("Paste roster CSV or TSV")
    .fill(
      "studentId,name,program,year\n" +
        Array.from({ length: 5 }, (_, i) => `S-0${i + 1},Synthetic Student ${i + 1},BSEd,1`).join(
          "\n",
        ),
    );
  await admin.getByRole("button", { name: "Parse pasted roster", exact: true }).click();
  await expect(admin.getByRole("status")).toContainText("5 roster students");
  const editor = admin.locator("form.ea-admin-form");
  const rosterInput = admin.getByLabel("Paste roster CSV or TSV");
  const rosterInputId = await rosterInput.getAttribute("id");
  const validRoster = await rosterInput.inputValue();
  const editorValues = () =>
    editor.locator("input:not([type=file]), select, textarea").evaluateAll(
      (fields, rosterId) =>
        fields
          .filter((field) => field.id !== rosterId)
          .map((field) => {
            const control = field as HTMLInputElement;
            return { id: control.id, value: control.value, checked: control.checked };
          }),
      rosterInputId,
    );
  const preservedValues = await editorValues();
  for (const [malformed, column] of [
    ['studentId,name\nS1,"Synthetic"Student', 2],
    ['studentId,name\n"S"1,Synthetic', 1],
  ] as const) {
    for (const source of ["paste", "file"]) {
      await rosterInput.fill(validRoster);
      await admin.getByRole("button", { name: "Parse pasted roster", exact: true }).click();
      await expect(admin.locator(".ea-admin").getByRole("alert")).toHaveCount(0);
      if (source === "paste") {
        await rosterInput.fill(malformed);
        await admin.getByRole("button", { name: "Parse pasted roster", exact: true }).click();
      } else {
        await admin.getByLabel("Import CSV file", { exact: true }).setInputFiles({
          name: "synthetic-malformed.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(malformed),
        });
      }
      await expect(admin.locator(".ea-admin").getByRole("alert")).toHaveText(
        `Row 2, column ${column}: Malformed CSV quote.`,
      );
      await expect(rosterInput).toHaveValue(malformed);
      await expect(
        editor.getByText("5 students. Import replaces the roster after saving.", { exact: true }),
      ).toBeVisible();
      expect(await editorValues()).toEqual(preservedValues);
    }
  }
  await expect(admin.getByRole("checkbox", { name: /Lower assurance/ })).not.toBeChecked();
  if (info.project.name === "chromium") await shot(admin, "admin-editor");
  const countPolls: string[] = [];
  const onRequest = (r: Request) => {
    if (r.url().includes("counts=1")) countPolls.push(r.url());
  };
  admin.on("request", onRequest);
  await saveAttendanceFixture(
    admin,
    admin.getByRole("button", { name: "Save event", exact: true }),
  );
  await expect(admin.getByRole("button", { name: "Edit event", exact: true })).toBeVisible();
  await expect(admin.getByText(/To scan attendance or share the student link/)).toBeVisible();
  await expect(admin.getByRole("link", { name: "Open officer scanner" })).toHaveCount(0);
  await expect(admin.getByRole("button", { name: "Copy student link" })).toHaveCount(0);
  const href = await admin
    .getByRole("link", { name: "Download CSV", exact: true })
    .getAttribute("href");
  const response = await admin.request.get(`${endpoint}?code=${csvCode(href)}`);
  event = (await response.json()).event;
  admin.off("request", onRequest);
  expect(countPolls).toEqual([]);
  expect(event.roster).toEqual(
    Array.from({ length: 5 }, (_, i) => ({
      studentId: `S-0${i + 1}`,
      name: `Synthetic Student ${i + 1}`,
      program: "BSEd",
      year: "1",
    })),
  );
  await student.goto(`/attend/${event.code}`);
  await expect(
    student.getByRole("heading", { name: "That page is not published.", exact: true }),
  ).toBeVisible();
  if (info.project.name === "chromium") await shot(student, "public-draft", true);
  const unauthorized = await student.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: { action: "prepare", code: event.code, deviceId: randomUUID() },
  });
  expect(unauthorized.status()).toBe(403);
  const write = await student.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: { action: "scan" },
  });
  expect(write.status()).toBe(403);
});
test("private registration QR, download/print, same-device reopen, generic other-device denial and no attendance", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  await save({ status: "open", privacyNotice: attendanceNotice });
  await student.goto(`/attend/${event.code}/excuse`);
  await expect(student.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
  await expect(
    student.getByRole("button", { name: "Submit excuse", exact: true }),
  ).toHaveAccessibleDescription(/officer reviews your excuse.*status page/);
  await student.getByRole("link", { name: "Get my pass", exact: true }).press("Enter");
  await expect(student.getByRole("heading", { name: "Registration", exact: true })).toBeFocused();
  await student.goto(`/attend/${event.code}`);
  await expect(student.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
  if (info.project.name === "chromium") await shot(student, "public-registration", true);
  for (const [label, value] of [
    ["Student ID", "S-01"],
    ["Full name", "Synthetic Student 1"],
    ["Program", "BSEd"],
    ["Year level", "1"],
  ])
    await student
      .getByLabel(label === "Full name" ? /^Full name/ : label, { exact: label !== "Full name" })
      .fill(value);
  await expect(student.getByLabel("Section", { exact: true })).toHaveCount(0);
  await student.getByRole("checkbox").check();
  await student.getByRole("button", { name: "Register and get my pass", exact: true }).click();
  await expect(
    student.getByRole("heading", { name: "Your event pass", exact: true }),
  ).toBeVisible();
  await expect(student.getByRole("link", { name: "Download pass image" })).toHaveAttribute(
    "href",
    /^data:image\/png/,
  );
  await expect(student.getByRole("button", { name: "Print", exact: true })).toBeVisible();
  await expect(
    student.getByRole("heading", { name: "Your event pass", exact: true }),
  ).toBeFocused();
  await student.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = "true";
    };
  });
  await student.getByRole("button", { name: "Print", exact: true }).click();
  expect(await student.locator("body").getAttribute("data-printed")).toBe("true");
  const downloadPromise = student.waitForEvent("download");
  await student.getByRole("link", { name: "Download pass image" }).click();
  expect((await downloadPromise).suggestedFilename()).toBe("event-pass.png");
  const pass = await student.evaluate(
    (code) => JSON.parse(localStorage.getItem(`fte-event-pass:${code}`)!),
    event.code,
  );
  passes.push(pass);
  expect(pass.token).toMatch(/^FTE1:[A-Za-z0-9_-]{43}$/);
  expect(pass.token).not.toContain("S-01");
  expect((await detail()).records).toHaveLength(0);
  if (info.project.name === "chromium") await shot(student, "public-pass", true);
  await student.reload();
  await expect(
    student.getByRole("heading", { name: "Your event pass", exact: true }),
  ).toBeVisible();
  expect(
    await student.evaluate(
      (code) => JSON.parse(localStorage.getItem(`fte-event-pass:${code}`)!).token,
      event.code,
    ),
  ).toBe(pass.token);
  const freshContext = await context.browser()!.newContext({ baseURL: "http://localhost:3002" });
  try {
    const freshPage = await freshContext.newPage();
    await freshPage.goto(`/attend/${event.code}`);
    for (const [label, value] of [
      ["Student ID", "S-01"],
      ["Full name", "Synthetic Student 1"],
      ["Program", "BSEd"],
      ["Year level", "1"],
    ])
      await freshPage
        .getByLabel(label === "Full name" ? /^Full name/ : label, { exact: label !== "Full name" })
        .fill(value);
    await freshPage.getByRole("checkbox").check();
    const refusal = freshPage.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith(`/api/event-attendance/${event.code}`),
    );
    await freshPage.getByRole("button", { name: "Register and get my pass", exact: true }).click();
    const response = await refusal;
    expect(response.status()).toBe(400);
    expect(await response.text()).not.toMatch(/FTE1:|recoveryHash|passHash/);
    await expect(freshPage.getByRole("alert").filter({ hasText: "ask an officer" })).toBeVisible();
    await expect(
      freshPage.getByRole("heading", { name: "Your event pass", exact: true }),
    ).toHaveCount(0);
    expect(
      await freshPage.evaluate(
        (code) => localStorage.getItem(`fte-event-pass:${code}`),
        event.code,
      ),
    ).toBeNull();
  } finally {
    await freshContext.close();
  }
  const fresh = await student.request.post(`/api/event-attendance/${event.code}`, {
    data: {
      student: {
        studentId: "S-01",
        name: "Synthetic Student 1",
        program: "BSEd",
        year: "1",
        section: "A",
      },
      credential: randomBytes(32).toString("base64url"),
      consent: true,
      noticeVersion: attendanceNotice.version,
      website: "",
    },
  });
  expect(fresh.status()).toBe(400);
  const denied = await fresh.json();
  expect(denied.error).toMatch(/ask an officer/);
  expect(denied.token).toBeUndefined();
  for (let i = 2; i <= 5; i++) {
    const r = await student.request.post(`/api/event-attendance/${event.code}`, {
      data: {
        student: {
          studentId: `S-0${i}`,
          name: `Synthetic Student ${i}`,
          program: "BSEd",
          year: "1",
          section: "A",
        },
        credential: randomBytes(32).toString("base64url"),
        consent: true,
        noticeVersion: attendanceNotice.version,
        website: "",
      },
    });
    expect(r.ok()).toBe(true);
    passes.push(await r.json());
  }
});
test("camera records once, duplicate original time, invalid pass, undo and camera cleanup", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  scanner = await context.newPage();
  await injectCamera(scanner);
  const scannerResponse = await scanner.goto(`/admin/event-attendance/${event.code}/scan`);
  for (const [response, camera, worker] of [
    [scannerResponse!, "camera=(self)", true],
    [await admin.request.get("/"), "camera=()", false],
    [await admin.request.get("/admin"), "camera=()", false],
  ] as const) {
    const headers = await response.headersArray();
    for (const name of ["permissions-policy", "content-security-policy"])
      expect(headers.filter((header) => header.name.toLowerCase() === name)).toHaveLength(1);
    const values = Object.fromEntries(
      headers.map((header) => [header.name.toLowerCase(), header.value]),
    );
    expect(values["permissions-policy"]).toBe(`${camera}, microphone=(), geolocation=()`);
    if (worker) expect(values["content-security-policy"]).toContain("worker-src 'self' blob:");
    else expect(values["content-security-policy"]).not.toContain("worker-src");
  }
  await confirmMorning(scanner);
  const sessionSelect = scanner
    .getByRole("main", { name: "Event scanner", exact: true })
    .getByRole("combobox", { name: "Scanner session", exact: true });
  await sessionSelect.selectOption(event.sessions[1]!.id);
  await scanner.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(sessionSelect).toHaveValue(event.sessions[0]!.id);
  await sessionSelect.selectOption(event.sessions[1]!.id);
  await scanner.getByRole("button", { name: "Switch to PM In", exact: true }).click();
  await expect(scanner.locator(".ea-scanner-session")).toContainText("PM In");
  await sessionSelect.selectOption(event.sessions[0]!.id);
  await scanner
    .getByRole("button", { name: `Switch to ${event.sessions[0]!.title}`, exact: true })
    .click();
  await expect(scanner.getByRole("button", { name: "Start camera", exact: true })).toBeVisible();
  if (info.project.name === "chromium") await shot(scanner, "scanner-ready", false, true);
  await scanner.getByRole("button", { name: "Start camera", exact: true }).click();
  await cameraRunning(scanner);
  await decode(passes[0]!.token);
  const firstResult = scanner.getByRole("status").filter({ hasText: "Check the school ID" });
  await expect(firstResult.getByRole("heading")).toHaveText("Recorded");
  await expect(firstResult.getByText("Check the school ID", { exact: true })).toBeVisible();
  expect((await firstResult.textContent())?.match(/Synthetic Student 1/g)).toHaveLength(1);
  const acknowledgedAt = await scanner.evaluate(() => Date.now());
  if (info.project.name === "chromium") await shot(scanner, "scanner-recorded", false, true);
  const before = (await detail()).records[0];
  const second = await context
    .browser()!
    .newContext({ baseURL: "http://localhost:3002", viewport: info.project.use.viewport });
  try {
    const page = await second.newPage();
    await adminLogin(page);
    await injectCamera(page);
    await page.goto(`/admin/event-attendance/${event.code}/scan`);
    await confirmMorning(page);
    await page.getByRole("button", { name: "Start camera", exact: true }).click();
    await cameraRunning(page);
    await page.evaluate((token) => {
      (window as typeof window & { __decode?: string }).__decode = token;
    }, passes[0]!.token);
    const result = page.locator(".ea-scan-duplicate");
    await expect(result).toContainText("Already recorded at");
    for (const text of ["Synthetic Student 1", "S-01", "BSEd", "BSEd · 1"])
      await expect(result).toContainText(text);
    await expect(result).toContainText(
      new Date(before.checkedAt).toLocaleTimeString("en-PH", {
        timeZone: "Asia/Manila",
        hour: "numeric",
        minute: "2-digit",
      }),
    );
    const rows = (await detail()).records.filter(
      (r: { sessionId: string; student: { studentId: string } }) =>
        r.sessionId === event.sessions[0]!.id && r.student.studentId === "S-01",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(before.id);
    expect(rows[0].checkedAt).toBe(before.checkedAt);
  } finally {
    await second.close();
  }
  const start = performance.now();
  const duplicate = await admin.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "scan",
      code: event.code,
      sessionId: event.sessions[0]!.id,
      attemptId: randomUUID(),
      token: passes[0]!.token,
    },
  });
  const elapsed = performance.now() - start;
  console.log(`ATT scan-to-result ${info.project.name}: ${elapsed.toFixed(1)}ms`);
  if (elapsed >= 300) console.log(`ATT duplicate request HTTP status: ${duplicate.status()}`);
  expect(elapsed).toBeLessThan(300);
  expect((await duplicate.json()).record.checkedAt).toBe(before.checkedAt);
  // Wait for the acknowledged scan's cache window, then emit exactly one frame.
  // Repeatedly decoding inside a UI poll can overwrite the timestamp result.
  await expect
    .poll(() => scanner.evaluate(() => Date.now()), { timeout: SCAN_ACK_MS + 5000 })
    .toBeGreaterThanOrEqual(acknowledgedAt + SCAN_ACK_MS);
  const [rescanned] = await Promise.all([
    scanner.waitForResponse((response) => {
      const request = response.request();
      if (new URL(request.url()).pathname !== scanEndpoint || request.method() !== "POST")
        return false;
      const body = request.postDataJSON();
      return body.action === "scan" && body.token === passes[0]!.token;
    }),
    decode(passes[0]!.token),
  ]);
  expect(rescanned.ok()).toBe(true);
  const rescannedData = await rescanned.json();
  expect(rescannedData.duplicate).toBe(true);
  expect(rescannedData.record.id).toBe(before.id);
  expect(rescannedData.record.checkedAt).toBe(before.checkedAt);
  await expect(
    scanner.getByRole("status").filter({ hasText: "Already recorded at" }),
  ).toBeVisible();
  if (info.project.name === "chromium") await shot(scanner, "scanner-duplicate", false, true);
  await decode(`FTE1:${randomBytes(32).toString("base64url")}`);
  await expect(
    scanner.getByRole("alert").filter({ hasText: "This pass doesn't work for this event." }),
  ).toBeVisible();
  if (info.project.name === "chromium") await shot(scanner, "scanner-invalid", false, true);
  // FLOW-01: A's acknowledgement must never count B after B's rejected request.
  await decode(passes[0]!.token);
  await expect(scanner.locator(".ea-scan-duplicate")).toContainText("S-01");
  let bRequests = 0;
  const bOutcomes: Array<{
    responseStatusObserved: number | null;
    requestFinishedObserved: boolean;
  }> = [];
  let retryCheckpoint = "first rejection";
  const bByRequest = new WeakMap<Request, (typeof bOutcomes)[number]>();
  const isBScan = (request: Request) => {
    if (request.method() !== "POST" || new URL(request.url()).pathname !== scanEndpoint)
      return false;
    const body = request.postDataJSON();
    return body.action === "scan" && body.token === passes[1]!.token;
  };
  const observeBResponse = (response: Response) => {
    const outcome = bByRequest.get(response.request());
    if (outcome) outcome.responseStatusObserved = response.status();
  };
  const observeBFinished = (request: Request) => {
    const outcome = bByRequest.get(request);
    if (outcome) outcome.requestFinishedObserved = true;
  };
  scanner.on("response", observeBResponse);
  scanner.on("requestfinished", observeBFinished);
  try {
    await scanner.route(`**${scanEndpoint}`, async (route) => {
      if (isBScan(route.request())) {
        bRequests++;
        if (bOutcomes.length < 4) {
          const outcome = { responseStatusObserved: null, requestFinishedObserved: false };
          bOutcomes.push(outcome);
          bByRequest.set(route.request(), outcome);
        }
        if (bRequests === 1)
          return route.fulfill({
            status: 400,
            json: { error: "Not registered / revoked / wrong event." },
          });
      }
      return route.continue();
    });
    try {
      await decode(passes[1]!.token);
      await expect.poll(() => bRequests).toBe(1);
      const failure = scanner.getByRole("alert").filter({ hasText: "This pass doesn't work" });
      await expect(failure).toBeVisible();
      await expect(failure).not.toContainText("Already counted: Synthetic Student 1");
      const failedAt = Date.now();
      const rejectedAt = await scanner.evaluate(() => Date.now());
      retryCheckpoint = "retry hold";
      // Another synthetic frame after success can replace the recorded result with
      // the cached duplicate acknowledgement. Poll only the browser clock.
      await expect
        .poll(() => scanner.evaluate(() => Date.now()), { timeout: 3_000 })
        .toBeGreaterThanOrEqual(rejectedAt + SCAN_RETRY_HOLD_MS);
      retryCheckpoint = "retry request";
      const [retry] = await Promise.all([
        scanner.waitForRequest(isBScan, { timeout: 3_000 }),
        decode(passes[1]!.token),
      ]);
      expect(Date.now() - failedAt).toBeLessThan(4000);
      retryCheckpoint = "retry response";
      const response = await retry.response();
      expect(response?.ok()).toBe(true);
      retryCheckpoint = "visible confirmation";
      const recorded = scanner.getByRole("status").filter({ hasText: "Check the school ID" });
      await expect(recorded).toContainText("S-02");
      expect(bRequests).toBe(2);
    } finally {
      await scanner.unroute(`**${scanEndpoint}`);
    }
  } catch (error) {
    console.log(
      "ATT retry diagnostics",
      JSON.stringify({
        project: info.project.name,
        retry: info.retry,
        checkpoint: retryCheckpoint,
        interceptedRequests: bRequests,
        outcomesInOrder: bOutcomes,
      }),
    );
    throw error;
  } finally {
    scanner.off("response", observeBResponse);
    scanner.off("requestfinished", observeBFinished);
  }
  await expect(scanner.getByRole("button", { name: "Undo last scan", exact: true })).toBeVisible();
  await scanner.getByRole("button", { name: "Undo last scan", exact: true }).click();
  await expect(scanner.getByRole("status").filter({ hasText: "Undone" })).toContainText(
    "Synthetic Student 2",
  );
  expect(
    (await detail()).records.map((r: { student: { studentId: string } }) => r.student.studentId),
  ).toEqual(["S-01"]);
  if (info.project.name === "chromium") await shot(scanner, "scanner-undone", false, true);
  await menu(scanner, "Stop camera");
  expect(
    await scanner.evaluate(
      () => (window as typeof window & { __cameraStopped?: boolean }).__cameraStopped,
    ),
  ).toBe(true);
});
test("typed exception desk and durable offline queue with mixed reconnect acknowledgements", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  await scanner.getByRole("button", { name: "Find student", exact: true }).click();
  await scanner.getByLabel("Student ID or name").fill("S-02");
  await scanner.getByRole("button", { name: "Search registrations", exact: true }).click();
  await scanner.getByRole("button", { name: "Record S-02", exact: true }).click();
  await expect(
    scanner.getByRole("status").filter({ hasText: "Check the school ID" }),
  ).toContainText("S-02");
  await menu(scanner, "Prepare offline");
  await expect(scanner.getByRole("status").filter({ hasText: "Offline list saved" })).toBeVisible();
  const duplicate = await admin.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "scan",
      code: event.code,
      sessionId: event.sessions[0]!.id,
      attemptId: randomUUID(),
      token: passes[2]!.token,
    },
  });
  expect(duplicate.ok()).toBe(true);
  await scanner.getByRole("button", { name: "Start camera", exact: true }).click();
  await cameraRunning(scanner);
  await context.setOffline(true);
  for (const [index, pass] of passes.slice(2).entries()) {
    await decode(pass.token);
    await expect(
      scanner.getByRole("status").filter({ hasText: "Saved on this phone" }),
    ).toContainText(`S-0${index + 3}`);
  }
  await expect(scanner.getByText("Saved on this phone: 3", { exact: false })).toBeVisible();
  if (info.project.name === "chromium") await shot(scanner, "scanner-offline-pending", false, true);
  await menu(scanner, "Clear offline data");
  await scanner.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(scanner.getByRole("status").filter({ hasText: "must be reconciled" })).toBeVisible();
  await context.setOffline(false);
  await menu(scanner, "Sync now");
  await expect(
    scanner.getByRole("status").filter({ hasText: "2 accepted · 1 already recorded" }),
  ).toBeVisible();
  await expect(scanner.getByText("Saved on this phone: 0", { exact: false })).toBeVisible();
  expect((await detail()).records).toHaveLength(5);
  if (info.project.name === "chromium") await shot(scanner, "scanner-synced", false, true);
  await menu(scanner, "Stop camera");
});
test("self-hosted worker decodes a real generated QR frame", async ({ browserName }, info) => {
  expect(browserName).toBe("chromium");
  // The canvas exists before its asynchronous QR render has completed.
  const pass = student.locator("main .ea-public");
  await expect(
    pass.getByRole("link", { name: "Download pass image", exact: true }),
  ).toHaveAttribute("href", /^data:image\/png/);
  const image = await pass
    .getByRole("img", { name: "Personal event pass QR", exact: true })
    .evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const before = (await detail()).records.find(
    (record: { sessionId: string; student: { studentId: string } }) =>
      record.sessionId === event.sessions[0]!.id && record.student.studentId === "S-01",
  );
  expect(before).toBeDefined();
  const page = await context.newPage();
  try {
    await injectCamera(page, true);
    const workerRequests: string[] = [];
    const workerUrls: string[] = [];
    page.on("worker", (worker) => workerUrls.push(worker.url()));
    page.on("request", (request) => {
      if (/worker/i.test(request.url())) workerRequests.push(request.url());
    });
    await page.goto(`/admin/event-attendance/${event.code}/scan`);
    await confirmMorning(page);
    await page.evaluate((image) => {
      (window as typeof window & { __qrImage?: string }).__qrImage = image;
    }, image);
    // Continuous frames replace the server's text with its cached acknowledgement.
    // Verify the decoded token and original record at the response boundary, then
    // assert the visible student identity without racing that intentional copy change.
    const decodedResponse = page.waitForResponse((response) => {
      const request = response.request();
      if (new URL(request.url()).pathname !== scanEndpoint || request.method() !== "POST")
        return false;
      const body = request.postDataJSON();
      return (
        body.action === "scan" &&
        body.code === event.code &&
        body.sessionId === event.sessions[0]!.id &&
        body.token === passes[0]!.token
      );
    });
    await page.getByRole("button", { name: "Start camera", exact: true }).click();
    const response = await decodedResponse;
    expect(response.ok()).toBe(true);
    const decoded = await response.json();
    expect(decoded.duplicate).toBe(true);
    expect(decoded.record.id).toBe(before.id);
    expect(decoded.record.checkedAt).toBe(before.checkedAt);
    expect(decoded.record.student.studentId).toBe("S-01");
    const result = page.locator(".ea-scan-duplicate");
    await expect(result).toContainText("Synthetic Student 1");
    await expect(result).toContainText("S-01");
    await expect(result).toContainText(/Already (recorded at|scanned just now)/);
    expect(workerUrls.length).toBeGreaterThan(0);
    const origin = new URL(page.url()).origin;
    expect(workerUrls.every((url) => new URL(url).origin === origin)).toBe(true);
    expect(workerRequests.every((url) => new URL(url).origin === origin)).toBe(true);
    const rows = (await detail()).records.filter(
      (record: { sessionId: string; student: { studentId: string } }) =>
        record.sessionId === event.sessions[0]!.id && record.student.studentId === "S-01",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(before.id);
    expect(rows[0].checkedAt).toBe(before.checkedAt);
    if (info.project.name === "chromium") await shot(page, "scanner-worker-result", false, true);
    await menu(page, "Stop camera");
    expect(
      await page.evaluate(
        () => (window as typeof window & { __cameraStopped?: boolean }).__cameraStopped,
      ),
    ).toBe(true);
  } finally {
    await page.close();
  }
});
test("registration table, reissue revocation, reasoned removal and absentee CSV", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  await admin.reload();
  await admin.getByRole("button", { name: event.title, exact: true }).click();
  await expect(
    admin.getByRole("link", { name: "Open officer scanner", exact: true }),
  ).toHaveAttribute("href", `/admin/event-attendance/${event.code}/scan`);
  await admin.getByRole("tab", { name: "Registrations", exact: true }).click();
  await expect(admin.getByText("S-01 · Synthetic Student 1 · BSEd", { exact: true })).toBeVisible();
  if (info.project.name === "chromium") await shot(admin, "admin-registrations");
  await admin
    .getByRole("textbox", { name: "Reissue reason for S-01", exact: true })
    .fill("Lost phone verified at desk");
  await admin.getByRole("button", { name: "Reissue S-01", exact: true }).click();
  await expect(admin.getByText(/Old pass and device recovery revoked/)).toBeVisible();
  if (info.project.name === "chromium") await shot(admin, "admin-reissue");
  const revoked = await admin.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "scan",
      code: event.code,
      sessionId: event.sessions[0]!.id,
      attemptId: randomUUID(),
      token: passes[0]!.token,
    },
  });
  expect(revoked.status()).toBe(400);
  await scanner.getByRole("button", { name: "Start camera", exact: true }).click();
  await cameraRunning(scanner);
  await decode(passes[0]!.token);
  const rejectedPass = scanner
    .getByRole("alert")
    .filter({ hasText: "This pass doesn't work for this event." });
  await expect(rejectedPass).toBeVisible();
  await expect(rejectedPass).toContainText(
    "Send the student to the help desk with their school ID.",
  );
  if (info.project.name === "chromium") await shot(scanner, "scanner-revoked", false, true);
  await menu(scanner, "Stop camera");
  expect((await detail()).records).toHaveLength(5);
  await admin.getByRole("tab", { name: "Attendees", exact: true }).click();
  for (const id of ["S-04", "S-05"]) {
    await admin.getByRole("button", { name: `Remove ${id}`, exact: true }).click();
    if (id === "S-04" && info.project.name === "chromium")
      await shot(admin, "admin-removal-reason");
    await admin.getByLabel("Removal reason").fill("Synthetic paper correction");
    await admin.getByRole("button", { name: "Confirm removal", exact: true }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Attendance removed" })).toBeVisible();
  }
  await admin.getByRole("tab", { name: "Absentees", exact: true }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "prepared device" })).toBeVisible();
  await expect(admin.locator("tbody tr")).toHaveCount(2);
  await expect(admin.locator("tbody")).toContainText("S-04");
  await expect(admin.locator("tbody")).toContainText("S-05");
  const csv = await admin.request.get(`${endpoint}?code=${event.code}&export=csv`);
  expect((await csv.text()).match(/"AM In","Not recorded \(provisional\)"/g)).toHaveLength(2);
  if (info.project.name === "chromium") await shot(admin, "admin-absentees");
  await admin.getByRole("tab", { name: "Student summary", exact: true }).click();
  if (info.project.name === "chromium") await shot(admin, "admin-summary");
  await admin.getByRole("tab", { name: "Manual correction", exact: true }).click();
  if (info.project.name === "chromium") await shot(admin, "admin-manual");
});
test("closed session refusal and closed public page; closed event stays out of Student services", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  const past = event.sessions.map((s) => ({
    ...s,
    opensAt: new Date(Date.now() - 120000).toISOString(),
    closesAt: new Date(Date.now() - 60000).toISOString(),
  }));
  await save({ sessions: past });
  const r = await admin.request.post(scanEndpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "scan",
      code: event.code,
      sessionId: event.sessions[0]!.id,
      attemptId: randomUUID(),
      token: passes[3]!.token,
    },
  });
  expect(r.status()).toBe(400);
  expect((await r.json()).error).toContain("window");
  await scanner.getByRole("button", { name: "Start camera", exact: true }).click();
  await cameraRunning(scanner);
  await decode(passes[3]!.token);
  const closedSession = scanner
    .getByRole("alert")
    .filter({ hasText: "AM In is closed. Scans aren't counted." });
  await expect(closedSession).toBeVisible();
  await expect(closedSession).toContainText("Switch session, or record it later as a correction.");
  if (info.project.name === "chromium") await shot(scanner, "scanner-session-closed", false, true);
  await menu(scanner, "Stop camera");
  await save({ status: "closed" });
  const manual = await postAttendanceFixture(admin.request, endpoint, {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "manual",
      code: event.code,
      sessionId: event.sessions[0]!.id,
      student: {
        studentId: "S-04",
        name: "Synthetic Student 4",
        program: "BSEd",
        year: "1",
        section: "A",
      },
      reason: "Verified paper entry after session closure",
    },
  });
  expect(manual.ok()).toBe(true);
  await publicContext.clearCookies();
  const page = await context.browser()!.newPage();
  await page.goto(`/attend/${event.code}?mode=registration`);
  await expect(
    page.getByRole("heading", { name: "Registration is closed", exact: true }),
  ).toBeVisible();
  if (info.project.name === "chromium") await shot(page, "public-closed", true);
  await page.goto("/");
  await expect(page.locator(`a[href="/attend/${event.code}"]`)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Student services" })).toBeVisible();
  expect(await (await page.request.get("/sitemap.xml")).text()).not.toContain("/attend/");
  await page.close();
});
test("3000-row roster imports, reloads, prepares and exports without truncation; optional PIN stays explicit", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  await admin.goto("/admin/event-attendance");
  await admin.getByRole("button", { name: "New attendance event", exact: true }).click();
  await admin
    .getByRole("textbox", { name: "Title", exact: true })
    .fill(`Synthetic capacity ${info.project.name}`);
  await admin.getByLabel("Event status").selectOption("open");
  for (const [label, value] of Object.entries({
    "Notice version": attendanceNotice.version,
    "Data controller": attendanceNotice.controller,
    "Privacy contact and rights/withdrawal desk": attendanceNotice.contact,
    "Processing purposes and fields (including imported roster fields)": attendanceNotice.purposes,
    "Retention, disposal and exceptions (central records, evidence, exports, backups)":
      attendanceNotice.retention,
    "Approved basis, sensitive-data authority and participation/withdrawal consequences":
      attendanceNotice.authority,
    "Authorized recipients and hosting/database processors": attendanceNotice.recipients,
  }))
    await admin.getByLabel(label, { exact: true }).fill(value);

  await admin.getByRole("checkbox", { name: /Lower assurance/ }).check();
  await admin.getByText("Paste or upload a CSV instead", { exact: true }).click();
  await admin
    .getByLabel("Paste roster CSV or TSV")
    .fill(
      "studentId,name,program,year\n" +
        Array.from({ length: 3000 }, (_, i) => `CAP-${i},Synthetic Capacity ${i},BSEd,1`).join(
          "\n",
        ),
    );
  await admin.getByRole("button", { name: "Parse pasted roster", exact: true }).click();
  await expect(admin.getByRole("status")).toContainText("3000 roster students");
  await saveAttendanceFixture(
    admin,
    admin.getByRole("button", { name: "Save event", exact: true }),
  );
  await expect(admin.getByRole("button", { name: "Edit event", exact: true })).toBeVisible();
  const href = await admin
    .getByRole("link", { name: "Download CSV", exact: true })
    .getAttribute("href");
  const code = csvCode(href);
  const loaded = await (await admin.request.get(`${endpoint}?code=${code}`)).json();
  expect(loaded.event.roster).toHaveLength(3000);
  expect(loaded.event.roster[2999].studentId).toBe("CAP-2999");
  await expect(admin.locator("tbody tr")).toHaveCount(100);
  for (const i of [0, 2999]) {
    const registered = await student.request.post(`/api/event-attendance/${code}`, {
      data: {
        student: {
          studentId: `CAP-${i}`,
          name: `Synthetic Capacity ${i}`,
          program: "BSEd",
          year: "1",
          section: "A",
        },
        credential: randomBytes(32).toString("base64url"),
        consent: true,
        noticeVersion: attendanceNotice.version,
        website: "",
      },
    });
    expect(registered.ok()).toBe(true);
  }
  const prepared = await (
    await admin.request.post(scanEndpoint, {
      headers: { Origin: "http://localhost:3002" },
      data: { action: "prepare", code, deviceId: randomUUID() },
    })
  ).json();
  expect(
    prepared.registrations
      .map((r: { student: { studentId: string } }) => r.student.studentId)
      .sort(),
  ).toEqual(["CAP-0", "CAP-2999"]);
  const csv = await (await admin.request.get(`${endpoint}?code=${code}&export=csv`)).text();
  expect(csv.trim().split("\n")).toHaveLength(3001);
  expect(csv).toContain('"CAP-2999"');
  if (info.project.name === "chromium") await shot(admin, "admin-attendees");
  await admin.getByRole("tab", { name: "PIN", exact: true }).click();
  const pinDialog = admin.getByRole("dialog", { name: "Session PIN display", exact: true });
  await expect(pinDialog).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await admin.keyboard.press("Tab");
    expect(await pinDialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await expect(admin.getByLabel("Current PIN")).toBeVisible();
  if (info.project.name === "chromium") await shot(admin, "admin-pin");
  await admin.keyboard.press("Escape");
  await expect(pinDialog).toBeHidden();
  await expect(admin.getByRole("tab", { name: "PIN", exact: true })).toBeFocused();
  await student.goto(`/attend/${code}`);
  await student
    .getByRole("link", {
      name: /^Check in with a PIN/,
      exact: true,
    })
    .click();
  await expect(
    student
      .getByRole("navigation", { name: "What do you need to do?" })
      .getByRole("link", { name: "Get my pass", exact: true }),
  ).toBeVisible();
  if (info.project.name === "chromium") await shot(student, "public-pin", true);
});
test("expired prepared data is removed while pending evidence survives; sign-out clears resolved data and requires confirmed discard for unsynced/review attempts", async () => {
  await context.setOffline(false);
  await scanner.goto(`/admin/event-attendance/${event.code}/scan`);
  await menu(scanner, "Prepare offline");
  await expect(scanner.getByRole("status").filter({ hasText: "Offline list saved" })).toBeVisible();
  async function seed(expired: boolean, unresolved: boolean) {
    await scanner.evaluate(
      async ({ code, expired, unresolved }) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open("fte-event-attendance-v1", 1);
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(["snapshots", "attempts"], "readwrite");
          tx.oncomplete = () => resolve();
          tx.onabort = tx.onerror = () => reject(tx.error);
          const r = tx.objectStore("snapshots").getAll();
          r.onsuccess = () => {
            const s = r.result.find((s) => s.code === code);
            if (expired)
              tx.objectStore("snapshots").put(
                { ...s, expiresAt: new Date(Date.now() - 1000).toISOString() },
                `${s.actor}:${s.code}`,
              );
            for (const status of unresolved
              ? [undefined, "needs review", "accepted"]
              : ["accepted", "already recorded"]) {
              const attemptId = crypto.randomUUID();
              tx.objectStore("attempts").put(
                {
                  actor: s.actor,
                  code,
                  eventId: s.eventId,
                  attemptId,
                  sessionId: s.sessions[0].id,
                  registrationId: s.registrations[0].id,
                  passHash: s.registrations[0].passHash,
                  capturedAt: new Date().toISOString(),
                  preparedAt: s.preparedAt,
                  ...(status ? { ack: { attemptId, status } } : {}),
                },
                attemptId,
              );
            }
          };
        });
        db.close();
      },
      { code: event.code, expired, unresolved },
    );
  }
  async function sizes() {
    return scanner.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const r = indexedDB.open("fte-event-attendance-v1", 1);
        r.onsuccess = () => resolve(r.result);
      });
      const sizes = await Promise.all(
        ["snapshots", "attempts", "markers"].map(
          (name) =>
            new Promise<number>((resolve) => {
              const r = db.transaction(name).objectStore(name).count();
              r.onsuccess = () => resolve(r.result);
            }),
        ),
      );
      db.close();
      return sizes;
    });
  }
  async function signOut(discard?: boolean) {
    const account = scanner.getByRole("button", { name: /^Account menu/ });
    const accountMenu = scanner.getByRole("menu", { name: "Account", exact: true });
    if ((await account.getAttribute("aria-expanded")) === "true") {
      await scanner.keyboard.press("Escape");
    }
    await expect(accountMenu).toBeHidden();
    await account.click();
    await expect(account).toHaveAttribute("aria-expanded", "true");
    const signOutAction = accountMenu.getByRole("menuitem", { name: "Sign out", exact: true });
    if (discard === undefined) {
      await signOutAction.click();
      return;
    }
    let ownedDialogHandler: ((dialog: Dialog) => void) | undefined;
    const handled = new Promise<void>((resolve, reject) => {
      ownedDialogHandler = (dialog) => {
        const response = discard ? dialog.accept() : dialog.dismiss();
        void response.then(resolve, reject);
      };
      scanner.once("dialog", ownedDialogHandler);
    });
    try {
      await Promise.all([handled, signOutAction.click()]);
    } finally {
      if (ownedDialogHandler) scanner.off("dialog", ownedDialogHandler);
    }
  }
  // Resolved records and prepared identities are cleared without a discard prompt.
  await seed(false, false);
  await signOut();
  await scanner.waitForURL((url) => !url.pathname.startsWith("/admin"));
  expect(await sizes()).toEqual([0, 0, 0]);
  await adminLogin(scanner);
  await scanner.goto(`/admin/event-attendance/${event.code}/scan`);
  await menu(scanner, "Prepare offline");
  await expect(scanner.getByRole("status").filter({ hasText: "Offline list saved" })).toBeVisible();
  await context.setOffline(true);
  await seed(true, true);
  // Prevent automatic sync of deliberately retained evidence during this retention test.
  await scanner.route("**/api/admin/event-attendance/scanner", async (route) => {
    if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "sync")
      await route.abort();
    else await route.continue();
  });
  await context.setOffline(false);
  await scanner.reload();
  await expect.poll(async () => (await sizes())[0]).toBe(1);
  // Reload completes before React's asynchronous expiry transaction necessarily
  // commits. A count of one also matches the original full snapshot.
  await expect
    .poll(async () => {
      const tombstone = await scanner.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const r = indexedDB.open("fte-event-attendance-v1", 1);
          r.onsuccess = () => resolve(r.result);
        });
        try {
          return await new Promise<Record<string, unknown>>((resolve) => {
            const r = db.transaction("snapshots").objectStore("snapshots").getAll();
            r.onsuccess = () => resolve(r.result[0]);
          });
        } finally {
          db.close();
        }
      });
      return Object.keys(tombstone).sort();
    })
    .toEqual(["actor", "code", "deviceId"]);
  expect((await sizes())[1]).toBe(3);
  await signOut(false);
  await expect(scanner.getByRole("button", { name: "Start camera", exact: true })).toBeVisible();
  expect((await sizes())[1]).toBe(3);
  await signOut(true);
  await scanner.waitForURL((url) => !url.pathname.startsWith("/admin"));
  expect(await sizes()).toEqual([0, 0, 0]);
  await adminLogin(admin);
  expect((await detail()).preparedDevices).toBe(0);
});

test("network loss queues with the original attempt, survives remount, retries a lost sync acknowledgement and resolves review evidence", async ({
  browser,
}, info) => {
  const device = await browser.newContext({
    baseURL: "http://localhost:3002",
    viewport: info.project.use.viewport,
  });
  try {
    const page = await device.newPage();
    await adminLogin(page);
    const now = Date.now();
    const sessionId = randomUUID();
    const input = {
      title: "R4 network recovery",
      date: "2026-10-23",
      venue: "Synthetic desk",
      description: "",
      status: "open",
      fields: ["name", "program", "year"],
      privacyNotice: attendanceNotice,
      roster: [],
      registrationOpensAt: new Date(now - 60_000).toISOString(),
      registrationClosesAt: new Date(now + 3600_000).toISOString(),
      sessions: [
        {
          id: sessionId,
          title: "AM In",
          opensAt: new Date(now - 60_000).toISOString(),
          closesAt: new Date(now + 3600_000).toISOString(),
        },
      ],
    };
    const created = await postAttendanceFixture(page.request, endpoint, {
      headers: { Origin: "http://localhost:3002" },
      data: { action: "save", event: input },
    });
    expect(created.ok()).toBe(true);
    const e = (await created.json()).event;
    const register = async (id: string) => {
      const response = await page.request.post(`/api/event-attendance/${e.code}`, {
        data: {
          student: {
            studentId: id,
            name: `Synthetic ${id}`,
            program: "BSEd",
            year: "1",
            section: "A",
          },
          credential: randomBytes(32).toString("base64url"),
          noticeVersion: attendanceNotice.version,
          consent: true,
          website: "",
        },
      });
      expect(response.ok()).toBe(true);
      return response.json() as Promise<PassReceipt>;
    };
    const pass = await register("R4-1");
    const reviewPass = await register("R4-2");
    await injectCamera(page);
    await page.goto(`/admin/event-attendance/${e.code}/scan`);
    await menu(page, "Prepare offline");
    await expect(page.getByRole("status").filter({ hasText: "Offline list saved" })).toBeVisible();
    let onlineAttempt = "";
    let syncHeld = true;
    let loseSync = true;
    const batches: string[][] = [];
    await page.route("**/api/admin/event-attendance/scanner", async (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.continue();
      const body = request.postDataJSON();
      if (body.action === "scan") {
        onlineAttempt = body.attemptId;
        // Server commits; only the response is lost while navigator stays online.
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        return route.abort("failed");
      }
      if (body.action === "sync") {
        batches.push(body.attempts.map((a: { attemptId: string }) => a.attemptId));
        expect(body.attempts.length).toBeLessThanOrEqual(50);
        if (syncHeld) return route.abort("failed");
        if (loseSync) {
          loseSync = false;
          await route.fetch();
          return route.abort("failed");
        }
      }
      return route.continue();
    });
    await page.getByRole("button", { name: "Start camera", exact: true }).click();
    await cameraRunning(page);
    await page.evaluate((token) => {
      (window as typeof window & { __decode?: string }).__decode = token;
    }, pass.token);
    await expect(page.locator(".ea-scan-pending")).toContainText("Saved on this phone");
    expect(await page.evaluate(() => navigator.onLine)).toBe(true);
    const saved = await queueRows(page);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.attemptId).toBe(onlineAttempt);
    await page.reload();
    await expect(page.getByText("Saved on this phone: 1", { exact: false })).toBeVisible();
    expect((await queueRows(page))[0]!.attemptId).toBe(onlineAttempt);
    syncHeld = false;
    await menu(page, "Sync now");
    await expect.poll(() => batches.length).toBeGreaterThan(0);
    await menu(page, "Sync now");
    await expect.poll(async () => (await queueRows(page)).length).toBe(0);
    const rows = (await (await page.request.get(`${endpoint}?code=${e.code}`)).json()).records;
    expect(rows).toHaveLength(1);
    expect(rows[0].student.studentId).toBe("R4-1");
    expect(batches.every((batch) => batch.length === 1 && batch[0] === onlineAttempt)).toBe(true);
    // A successful ack is an acknowledged duplicate, never a nonexistent pending item.
    await page.getByRole("button", { name: "Start camera", exact: true }).click();
    await cameraRunning(page);
    await device.setOffline(true);
    await page.evaluate((token) => {
      (window as typeof window & { __decode?: string }).__decode = token;
    }, pass.token);
    await expect(page.locator(".ea-scan-duplicate")).toContainText(
      "This student is in the last synced list.",
    );
    expect(await queueRows(page)).toHaveLength(0);
    await page.evaluate((token) => {
      (window as typeof window & { __decode?: string }).__decode = token;
    }, reviewPass.token);
    await expect(page.locator(".ea-scan-pending")).toContainText("Saved on this phone");
    syncHeld = true;
    await device.setOffline(false);
    const detailResponse = await page.request.get(`${endpoint}?code=${e.code}`);
    const current = (await detailResponse.json()).event;
    const closed = await postAttendanceFixture(page.request, endpoint, {
      headers: { Origin: "http://localhost:3002" },
      data: {
        action: "save",
        code: e.code,
        revision: current.revision,
        event: { ...current, status: "closed" },
      },
    });
    expect(closed.ok()).toBe(true);
    syncHeld = false;
    await menu(page, "Sync now");
    await expect(page.getByRole("status").filter({ hasText: /^Needs review: 1\.$/ })).toBeVisible();
    await expect(page.locator(".ea-scanner-pending")).toContainText("Needs review: 1");
    const unresolved = (await queueRows(page))[0]!;
    expect(unresolved.ack?.status).toBe("needs review");
    await shot(page, "scanner-reconciliation");
    await page.getByRole("button", { name: "Resolve…", exact: true }).click();
    await page
      .getByRole("dialog", { name: /^Resolve scan for/ })
      .getByLabel(/^Reason/)
      .fill("Reviewed PAPER-R4-2; closed session dismissed, no attendance credit");
    await page.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect.poll(async () => (await queueRows(page)).length).toBe(0);
    await menu(page, "Clear offline data");
    await expect(
      page.getByRole("status").filter({ hasText: "Offline data cleared" }),
    ).toBeVisible();
    const final = await (await page.request.get(`${endpoint}?code=${e.code}`)).json();
    expect(final.preparedDevices).toBe(0);
    expect(final.records).toHaveLength(1);
  } finally {
    await device.close();
  }
});
