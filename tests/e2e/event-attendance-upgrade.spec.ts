import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture, saveAttendanceFixture } from "./helpers/attendance-fixtures";
import { attendanceAfterShots as fixShots } from "./helpers/attendance-after-shots";
import type { AttendanceEvent } from "../../src/domain/event-attendance";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { testTempPath } from "../fixtures/temporary-directory";
test.describe.configure({ mode: "default" });
test.setTimeout(120_000);
let adminContext: BrowserContext;
let studentContext: BrowserContext;
let admin: Page;
let student: Page;
const endpoint = "/api/admin/event-attendance";
const headers = { Origin: "http://localhost:3002" };
async function fixture(patch = {}): Promise<AttendanceEvent> {
  const now = Date.now();
  const response = await postAttendanceFixture(admin.request, endpoint, {
    headers,
    data: {
      action: "save",
      event: {
        title: "Synthetic upgrade event",
        date: "2026-10-23",
        venue: "Synthetic hall",
        description: "",
        status: "closed",
        fields: ["name"],
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: new Date(now - 7200_000).toISOString(),
            closesAt: new Date(now - 3600_000).toISOString(),
          },
        ],
        roster: Array.from({ length: 6 }, (_, i) => ({
          studentId: `UP-${i}`,
          name: `Synthetic Student ${i}`,
          program: i < 3 ? "BSEd" : "BSCS",
          year: "1",
        })),
        requiredAttendees: { mode: "filter", program: "BSEd", year: "1" },
        authorityReference: "Synthetic policy 1",
        finePerAbsenceCentavos: 2500,
        privacyNotice: attendanceNotice,
        ...patch,
      },
    },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()).event;
}
const publicBody = (event: AttendanceEvent) => ({
  action: "submit",
  noticeVersion: attendanceNotice.version,
  attachmentRetentionDays: 30,
  student: { studentId: "UP-0", name: "Synthetic Student 0" },
  sessionIds: [event.sessions[0]!.id],
  reason: "Synthetic absence evidence",
  consent: true,
  website: "",
});
const publicUrl = (event: AttendanceEvent) => `/api/event-attendance/${event.code}/excuses`;
async function submit(event: AttendanceEvent) {
  const response = await student.request.post(publicUrl(event), { data: publicBody(event) });
  expect(response.status()).toBe(201);
  return response.json();
}
async function detail(event: AttendanceEvent) {
  const r = await admin.request.get(`${endpoint}?code=${event.code}`);
  expect(r.ok()).toBe(true);
  return r.json();
}
async function decide(event: AttendanceEvent, approved: boolean, revision: number) {
  const excuseId = (await detail(event)).excuses[0].id;
  const response = await postAttendanceFixture(admin.request, `${endpoint}/excuses`, {
    headers,
    data: {
      action: "decide",
      code: event.code,
      excuseId,
      revision,
      approved,
      reason: "Synthetic officer decision",
    },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}
async function shots(page: Page, name: string, publicPage = false) {
  const directory = testTempPath("fte-orc/att/shots");
  mkdirSync(directory, { recursive: true });
  for (const width of [390, 1440])
    for (const theme of publicPage ? ["light", "dark"] : ["light"]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await page.screenshot({
        path: `${directory}/${name}-${width}-${theme}-up1.png`,
        fullPage: true,
      });
    }
}
test.beforeEach(async ({ browser }) => {
  if (adminContext) return;
  let nextAdminContext: BrowserContext | undefined;
  let nextStudentContext: BrowserContext | undefined;
  try {
    nextAdminContext = await browser.newContext();
    nextStudentContext = await browser.newContext();
    const nextAdmin = await nextAdminContext.newPage();
    const nextStudent = await nextStudentContext.newPage();
    await adminLogin(nextAdmin);
    adminContext = nextAdminContext;
    studentContext = nextStudentContext;
    admin = nextAdmin;
    student = nextStudent;
  } catch (error) {
    await nextAdminContext?.close().catch(() => undefined);
    await nextStudentContext?.close().catch(() => undefined);
    throw error;
  }
});
test.afterAll(async () => {
  await adminContext?.close();
  await studentContext?.close();
});

test("R4 same-device recovery survives response loss and event closure", async ({ browser }) => {
  const now = Date.now();
  let event = await fixture({
    status: "open",
    registrationOpensAt: new Date(now - 3600000).toISOString(),
    registrationClosesAt: new Date(now + 3600000).toISOString(),
  });
  const device = await browser.newContext();
  const page = await device.newPage();
  page.setDefaultTimeout(10_000);
  const key = `fte-event-pass:${event.code}`;
  const url = `/api/event-attendance/${event.code}`;
  const registrations = async () =>
    (await (await admin.request.get(`${endpoint}/scanner?code=${event.code}`)).json()).total;
  try {
    let original: { token: string; registrationId: string } | undefined;
    await page.route(`**${url}`, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      original = await response.json();
      await route.abort();
    });
    await page.goto(`/attend/${event.code}`);
    await page.getByLabel("Student ID", { exact: true }).fill("UP-0");
    await page.getByLabel(/^Full name/).fill("Synthetic Student 0");
    await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
    await page.getByRole("button", { name: "Register and get my pass", exact: true }).click();
    await expect(page.locator("main .ea-public").getByRole("alert")).toContainText(
      "We couldn't reach the server.",
    );
    expect(original).toBeDefined();
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
    const proof = await page.evaluate((k) => localStorage.getItem(`${k}:device`), key);
    expect(proof).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await page.unroute(`**${url}`);
    const saved = await postAttendanceFixture(admin.request, endpoint, {
      headers,
      data: {
        action: "save",
        code: event.code,
        revision: event.revision,
        event: { ...event, status: "closed" },
      },
    });
    expect(saved.ok()).toBe(true);
    event = (await saved.json()).event;
    await page.reload();
    const recovery = page.getByRole("button", { name: "Recover saved registration", exact: true });
    await expect(recovery).toBeVisible();
    await page.getByLabel("Student ID", { exact: true }).fill("UP-0");
    await page.getByLabel(/^Full name/).fill("Synthetic Student 0");
    await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
    await recovery.click();
    await expect(page.getByRole("heading", { name: "Your event pass", exact: true })).toBeVisible();
    const recovered = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);
    expect(recovered).toMatchObject(original!);
    expect(await page.evaluate((k) => localStorage.getItem(`${k}:device`), key)).toBe(proof);
    expect(await registrations()).toBe(1);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Your event pass", exact: true })).toBeVisible();
    // A foreign valid proof cannot recover somebody else's registration or create a new one.
    await page.evaluate((k) => {
      localStorage.removeItem(k);
      localStorage.setItem(`${k}:device`, "z".repeat(43));
    }, key);
    await page.reload();
    await page.getByLabel("Student ID", { exact: true }).fill("UP-0");
    await page.getByLabel(/^Full name/).fill("Synthetic Student 0");
    await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
    await recovery.click();
    await expect(page.locator("main .ea-public").getByRole("alert")).toContainText("desk");
    expect(await registrations()).toBe(1);
    await page.goto(`/attend/${event.code}?mode=registration`);
    for (const proof of [null, "malformed"]) {
      await page.evaluate(
        ({ key, proof }) => {
          if (proof === null) localStorage.removeItem(`${key}:device`);
          else localStorage.setItem(`${key}:device`, proof);
        },
        { key, proof },
      );
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Registration is closed", exact: true }),
      ).toBeVisible();
      await expect(recovery).toHaveCount(0);
    }
    // Fresh navigation uses a different event's key and cannot reuse this pass or proof.
    const other = await fixture();
    await page.goto(`/attend/${other.code}?mode=registration`);
    await expect(
      page.getByRole("heading", { name: "Registration is closed", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your event pass", exact: true })).toHaveCount(
      0,
    );
    await page.addInitScript(() => {
      Storage.prototype.getItem = () => {
        throw new Error("Synthetic unavailable storage");
      };
    });
    await page.reload();
    await expect(page.locator("main .ea-public").getByRole("alert")).toContainText(
      "Browser storage is unavailable",
    );
    await expect(recovery).toHaveCount(0);
  } finally {
    await device.close();
  }
});

test("R4 decision drafts stay with their subject through normal, rapid and appeal switches", async () => {
  admin.setDefaultTimeout(10_000);
  const event = await fixture();
  await submit(event);
  const second = await student.request.post(publicUrl(event), {
    data: { ...publicBody(event), student: event.roster[1] },
  });
  expect(second.status()).toBe(201);
  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  const a = admin.getByRole("button", { name: "Review UP-0 · Submitted", exact: true });
  const b = admin.getByRole("button", { name: "Review UP-1 · Submitted", exact: true });
  const dialog = admin.getByRole("dialog");
  const reason = dialog.getByLabel("Reason (the student will see this)");
  await a.click();
  await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
  await reason.fill("Synthetic rationale for A");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
  await expect(reason).toHaveValue("Synthetic rationale for A");
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(dialog.getByRole("heading", { name: "Discard your reason?" })).toBeVisible();
  await dialog.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(reason).toHaveValue("Synthetic rationale for A");
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(dialog).toBeHidden();
  await b.click();
  await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
  await expect(reason).toHaveValue("");
  expect(
    (await detail(event)).excuses.every((x: { status: string }) => x.status === "Submitted"),
  ).toBe(true);
  await reason.fill("Synthetic rejection for B");
  await saveAttendanceFixture(
    admin,
    dialog.getByRole("button", { name: "Reject excuse", exact: true }),
    `${endpoint}/excuses`,
  );
  await expect(dialog.getByRole("status").first()).toContainText(
    "Rejected. The student can appeal once.",
  );
  const receipt = await second.json();
  const appealed = await student.request.post(publicUrl(event), {
    data: {
      action: "appeal",
      reference: receipt.reference,
      studentId: "UP-1",
      statement: "Synthetic B appeal",
      website: "",
    },
  });
  expect(appealed.ok()).toBe(true);
  await admin.reload();
  await admin.getByRole("button", { name: "Review UP-1 · Appealed", exact: true }).click();
  await expect(dialog.getByRole("note")).toContainText("You made the first decision");
  await expect(dialog.getByRole("button", { name: "Approve appeal", exact: true })).toBeEnabled();
  await saveAttendanceFixture(
    admin,
    dialog.getByRole("button", { name: "Approve appeal", exact: true }),
    `${endpoint}/excuses`,
  );
  await expect(dialog.getByRole("status").first()).toContainText("Appeal approved.");
  const entries = (await detail(event)).excuses;
  expect(
    entries.find((x: { student: { studentId: string } }) => x.student.studentId === "UP-0").status,
  ).toBe("Submitted");
  expect(
    entries.find((x: { student: { studentId: string } }) => x.student.studentId === "UP-1"),
  ).toMatchObject({ status: "Appeal approved", appealDecision: { approved: true } });
});

for (const width of [393, 1440]) {
  test(`Officer checks a lost Attendance decision reply at ${width}px`, async () => {
    const event = await fixture();
    await submit(event);
    const previous = admin.viewportSize();
    const url = `**${endpoint}/excuses*`;
    let decisions = 0;
    let upstreamStatus = 0;
    let statusChecks = 0;
    await admin.route(url, async (route) => {
      if (
        width === 393 &&
        decisions === 1 &&
        route.request().method() === "GET" &&
        new URL(route.request().url()).searchParams.has("id")
      ) {
        statusChecks += 1;
        if (statusChecks === 1) return route.abort();
      }
      if (
        route.request().method() !== "POST" ||
        route.request().postDataJSON()?.action !== "decide"
      ) {
        return route.continue();
      }
      decisions += 1;
      if (decisions !== 1) return route.continue();
      if (width === 393) {
        // The real endpoint saves first; the browser never receives the response.
        const saved = await route.fetch({ maxRetries: 0 });
        upstreamStatus = saved.status();
        return route.abort();
      }
      // No server mutation: report an unusable success reply instead.
      return route.fulfill({ status: 200, json: {} });
    });
    try {
      await admin.setViewportSize({ width, height: 900 });
      await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
      await admin.getByRole("button", { name: "Review UP-0 · Submitted", exact: true }).click();
      const dialog = admin.getByRole("dialog");
      await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
      const reason = dialog.getByLabel("Reason (the student will see this)");
      const reject = dialog.getByRole("button", { name: "Reject excuse", exact: true });
      await reason.fill("Fictional reason must survive an unreadable reply.");
      await reject.click();
      const check = dialog.getByRole("button", { name: "Check current status", exact: true });
      await expect(check).toBeFocused();
      await expect(reason).toHaveValue("Fictional reason must survive an unreadable reply.");
      await expect(reject).toBeDisabled();
      expect(decisions).toBe(1);
      if (width === 393) expect(upstreamStatus).toBe(200);
      await admin.keyboard.press("Enter");
      if (width === 393) {
        await expect(
          dialog.getByText("Couldn’t check the current status.", { exact: false }),
        ).toBeVisible();
        await expect(check).toBeFocused();
        await expect(reason).toHaveValue("Fictional reason must survive an unreadable reply.");
        expect(decisions).toBe(1);
        await admin.keyboard.press("Enter");
        await expect(dialog.getByRole("status").first()).toContainText("Current status: Rejected.");
        await expect(dialog.getByRole("status").first()).toBeFocused();
        expect(statusChecks).toBe(2);
        await expect(reject).toHaveCount(0);
        expect(decisions).toBe(1);
      } else {
        await expect(dialog.getByRole("status").first()).toContainText(
          "Current status: Submitted.",
        );
        await expect(reason).toHaveValue("Fictional reason must survive an unreadable reply.");
        await expect(reject).toBeEnabled();
        expect(decisions).toBe(1);
        await reject.click();
        await expect(dialog.getByRole("status").first()).toContainText(
          "Rejected. The student can appeal once.",
        );
        expect(decisions).toBe(2);
      }
    } finally {
      await admin.unroute(url);
      if (previous) await admin.setViewportSize(previous);
    }
  });
}

for (const editWhileWaiting of [false, true]) {
  test(`Officer keeps the right reason guidance during decision recovery (edited: ${editWhileWaiting})`, async () => {
    const event = await fixture();
    await submit(event);
    const url = `**${endpoint}/excuses*`;
    let decisions = 0;
    let firstStatus = 0;
    let releaseFirstReply!: () => void;
    const holdFirstReply = new Promise<void>((resolve) => {
      releaseFirstReply = resolve;
    });
    await admin.route(url, async (route) => {
      if (
        route.request().method() !== "POST" ||
        route.request().postDataJSON()?.action !== "decide"
      ) {
        return route.continue();
      }
      decisions += 1;
      if (decisions !== 1) return route.continue();
      const reply = await route.fetch({ maxRetries: 0 });
      firstStatus = reply.status();
      if (editWhileWaiting) await holdFirstReply;
      return route.fulfill({ response: reply });
    });
    try {
      await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
      await admin.getByRole("button", { name: "Review UP-0 · Submitted", exact: true }).click();
      const dialog = admin.getByRole("dialog");
      await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
      const reason = dialog.getByLabel("Reason (the student will see this)");
      const reject = dialog.getByRole("button", { name: "Reject excuse", exact: true });
      const check = dialog.getByRole("button", { name: "Check current status", exact: true });
      const guidance = dialog.getByText("Use plain text for the reason. Replace tabs with spaces.");
      const invalid = "Medical\tappointment";
      const corrected = "Medical appointment";
      await reason.fill(invalid);
      await reject.click();
      if (editWhileWaiting) {
        await expect.poll(() => firstStatus).toBe(400);
        await reason.fill(corrected);
        releaseFirstReply();
      }
      await expect(check).toBeFocused();
      expect(firstStatus).toBe(400);
      if (!editWhileWaiting) await fixShots(admin, "admin-excuse-invalid-reason");
      if (editWhileWaiting) await expect(guidance).toHaveCount(0);
      else await expect(guidance).toBeVisible();
      await expect(reject).toBeDisabled();
      expect(decisions).toBe(1);
      await admin.keyboard.press("Enter");
      await expect(dialog.getByRole("status").first()).toContainText("Current status: Submitted.");
      await expect(reason).toHaveValue(editWhileWaiting ? corrected : invalid);
      if (editWhileWaiting) await expect(guidance).toHaveCount(0);
      else await expect(guidance).toBeVisible();
      expect(decisions).toBe(1);
      if (!editWhileWaiting) await reason.fill(corrected);
      await expect(guidance).toHaveCount(0);
      await reject.click();
      await expect(dialog.getByRole("status").first()).toContainText(
        "Rejected. The student can appeal once.",
      );
      expect(decisions).toBe(2);
    } finally {
      releaseFirstReply();
      await admin.unroute(url);
    }
  });
}

test("Officer must explicitly reopen a decision form after a stale rejection", async () => {
  const event = await fixture();
  await submit(event);
  const initial = (await detail(event)).excuses[0];
  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await admin.getByRole("button", { name: "Review UP-0 · Submitted", exact: true }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
  const reason = dialog.getByLabel("Reason (the student will see this)");
  await reason.fill("Fictional reason for the stale rejection");
  const decided = await admin.request.post(`${endpoint}/excuses`, {
    headers,
    data: {
      action: "decide",
      code: event.code,
      excuseId: initial.id,
      revision: initial.revision,
      approved: true,
      reason: "Separate fictional approval.",
    },
  });
  expect(decided.ok()).toBe(true);
  const reject = dialog.getByRole("button", { name: "Reject excuse", exact: true });
  await reject.click();
  await expect(reject).toBeDisabled();
  await dialog.getByRole("button", { name: "Reload", exact: true }).click();
  await expect(dialog.getByRole("status").first()).toContainText("Current status: Approved.");
  await expect(reason).toHaveCount(0);
  await expect(reject).toHaveCount(0);
  expect((await detail(event)).excuses[0]).toMatchObject({
    status: "Approved",
    revision: initial.revision + 1,
  });
});

test("Officer stays on the same queued excuse while checking status", async () => {
  const event = await fixture();
  await submit(event);
  const second = await student.request.post(publicUrl(event), {
    data: { ...publicBody(event), student: event.roster[1] },
  });
  expect(second.status()).toBe(201);
  const url = `**${endpoint}/excuses*`;
  let decisions = 0;
  let checks = 0;
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await admin.route(url, async (route) => {
    if (
      route.request().method() === "POST" &&
      route.request().postDataJSON()?.action === "decide"
    ) {
      decisions += 1;
      return route.fulfill({ status: 200, json: {} });
    }
    if (
      route.request().method() === "GET" &&
      new URL(route.request().url()).searchParams.has("id")
    ) {
      checks += 1;
      await hold;
    }
    return route.continue();
  });
  try {
    await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
    await admin.getByRole("button", { name: "Review next", exact: true }).click();
    const dialog = admin.getByRole("dialog");
    const originalTitle = await dialog.getByRole("heading").first().textContent();
    await dialog.getByRole("button", { name: "Approve excuse", exact: true }).click();
    await dialog.getByRole("button", { name: "Check current status", exact: true }).click();
    await expect.poll(() => checks).toBe(1);
    await expect(dialog.getByRole("button", { name: "Skip", exact: true })).toBeDisabled();
    await admin.keyboard.press("Escape");
    await expect(dialog.getByRole("heading").first()).toHaveText(originalTitle ?? "");
    release();
    await expect(dialog.getByRole("status").first()).toContainText("Current status: Submitted.");
    await expect(dialog.getByRole("heading").first()).toHaveText(originalTitle ?? "");
    expect(decisions).toBe(1);
  } finally {
    release();
    await admin.unroute(url);
  }
});

test("R3 early closure keeps attendance views and both exports provisional", async () => {
  for (const startsIn of [-3600000, 3600000]) {
    const now = Date.now();
    const event = await fixture({
      title: `Synthetic early close ${startsIn} ${randomUUID()}`,
      status: "open",
      sessions: [
        {
          id: randomUUID(),
          title: "Unfinished session",
          opensAt: new Date(now + startsIn).toISOString(),
          closesAt: new Date(now + 7200000).toISOString(),
        },
      ],
    });
    const response = await postAttendanceFixture(admin.request, endpoint, {
      headers,
      data: {
        action: "save",
        code: event.code,
        revision: event.revision,
        event: { ...event, status: "closed" },
      },
    });
    expect(response.ok()).toBe(true);
    const csv = await admin.request.get(`${endpoint}?code=${event.code}&export=csv`);
    expect(await csv.text()).toContain("Not recorded (provisional)");
    expect(await csv.text()).toContain("sessions are still open");
    const fines = await admin.request.get(`${endpoint}?code=${event.code}&export=fines`);
    expect(await fines.text()).toContain("PROVISIONAL");
    await admin.goto("/admin/event-attendance");
    await admin.getByRole("button", { name: event.title, exact: true }).click();
    for (const width of [390, 1440]) {
      await admin.setViewportSize({ width, height: 800 });
      await expect(admin.getByText(/Provisional: sessions are still open/).first()).toBeVisible();
    }
  }
});

test("R3 prepared device prevents session removal with an actionable response", async () => {
  const event = await fixture();
  const deviceId = randomUUID();
  const prepared = await admin.request.post(`${endpoint}/scanner`, {
    headers,
    data: { action: "prepare", code: event.code, deviceId },
  });
  expect(prepared.ok()).toBe(true);
  const removal = await postAttendanceFixture(admin.request, endpoint, {
    headers,
    data: {
      action: "save",
      code: event.code,
      revision: event.revision,
      event: { ...event, sessions: [{ ...event.sessions[0]!, id: randomUUID() }] },
    },
  });
  expect(removal.status()).toBe(400);
  expect(await removal.text()).toContain(
    "Reconcile and clear every prepared device before removing sessions.",
  );
  expect((await detail(event)).event.revision).toBe(event.revision);
});

test("R3 preparation clears a removed mounted selection and requires confirmed reselection", async () => {
  const now = Date.now();
  const event = await fixture({
    status: "open",
    sessions: [
      {
        id: randomUUID(),
        title: "Old session",
        opensAt: new Date(now - 3600000).toISOString(),
        closesAt: new Date(now + 3600000).toISOString(),
      },
    ],
  });
  const scanner = await adminContext.newPage();
  try {
    await scanner.goto(`/admin/event-attendance/${event.code}/scan`);
    const selection = scanner.getByRole("combobox", { name: "Scanner session", exact: true });
    await expect(selection).toHaveValue(event.sessions[0]!.id);
    // No device has been prepared yet, so replacing this unused session is permitted.
    const replacement = { ...event.sessions[0]!, id: randomUUID(), title: "Replacement session" };
    const saved = await postAttendanceFixture(admin.request, endpoint, {
      headers,
      data: {
        action: "save",
        code: event.code,
        revision: event.revision,
        event: { ...event, sessions: [replacement] },
      },
    });
    expect(saved.ok()).toBe(true);
    await scanner.getByRole("button", { name: "More", exact: true }).click();
    await scanner.getByRole("button", { name: "Prepare offline", exact: true }).click();
    await expect(
      scanner.getByRole("status").filter({ hasText: "Choose and confirm a current session" }),
    ).toBeVisible();
    await expect(selection).toHaveValue("");
    await expect(selection.locator("option")).toHaveText([
      "Choose a session",
      "Replacement session",
    ]);
    await selection.selectOption(replacement.id);
    const switchSession = scanner.getByRole("dialog", {
      name: "Switch to Replacement session?",
      exact: true,
    });
    await expect(switchSession).toBeVisible();
    await expect(selection).toHaveValue("");
    await switchSession.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(switchSession).toBeHidden();
    await expect(selection).toHaveValue("");
    await selection.selectOption(replacement.id);
    await expect(switchSession).toBeVisible();
    await switchSession
      .getByRole("button", { name: "Switch to Replacement session", exact: true })
      .click();
    await expect(switchSession).toBeHidden();
    await expect(selection).toHaveValue(replacement.id);
  } finally {
    await scanner.close();
  }
});

test("Given six roster students and three required, absentees and fines contain exactly three", async () => {
  const event = await fixture();
  const data = await detail(event);
  expect(
    data.absentees[event.sessions[0]!.id].map((s: { studentId: string }) => s.studentId),
  ).toEqual(["UP-0", "UP-1", "UP-2"]);
  expect(data.fines.rows).toHaveLength(3);
  const csv = await admin.request.get(`${endpoint}?code=${event.code}&export=fines`);
  expect(await csv.text()).not.toContain("UP-3");
  expect(await csv.text()).toContain('"25.00"');
});
test("Given an approved excuse, AM In is Excused and excluded from fines", async () => {
  const event = await fixture({ title: `Synthetic approved excuse ${randomUUID()}` });
  await submit(event);
  await decide(event, true, 1);
  const data = await detail(event);
  expect(
    data.summary.find((r: { student: { studentId: string } }) => r.student.studentId === "UP-0")
      .sessions[0].status,
  ).toBe("Excused");
  expect(data.fines.rows).toHaveLength(2);
  expect(data.absentees[event.sessions[0]!.id]).toHaveLength(2);
  await admin.goto("/admin/event-attendance");
  await admin.getByRole("button", { name: event.title, exact: true }).click();
  await admin.getByRole("tab", { name: "Absentees", exact: true }).click();
  const table = admin.getByRole("table");
  await expect(table.getByRole("row").filter({ hasText: "UP-0" })).toContainText("Excused");
  await expect(table.getByRole("row").filter({ hasText: "UP-0" })).toContainText(/Excuse …\S{6}/);
  await expect(table.getByRole("row").filter({ hasText: "UP-3" })).toHaveCount(0);
  await expect(admin.locator("#attendance-session-summary")).toHaveText(
    "AM In: 0 present · 2 absent · 1 excused · 3 not required",
  );
  await expect(table).toHaveAttribute("aria-describedby", "attendance-session-summary");
  await expect(
    admin.getByRole("link", { name: "Excuses, rules and fines (0 waiting)" }),
  ).toBeVisible();
  await admin.locator(".adm-page-toolbar").getByRole("button", { name: "Filter" }).click();
  await admin
    .getByRole("group", { name: "Filter options" })
    .getByRole("radio", { name: "Unexcused only" })
    .click();
  await admin.keyboard.press("Escape");
  await expect(admin.getByText("Absence: Unexcused only")).toBeVisible();
  await expect(table.getByRole("row").filter({ hasText: "UP-0" })).toHaveCount(0);
  await expect(table.getByRole("row").filter({ hasText: "UP-1" })).toHaveCount(1);
  await fixShots(admin, "admin-absentees-caption-filter");
  await admin.getByRole("tab", { name: "Student summary", exact: true }).click();
  await expect(admin.getByRole("table").getByRole("row").filter({ hasText: "UP-0" })).toContainText(
    "Excused",
  );
});
test("Given a rejected excuse, one appeal is decided finally and a second appeal is refused", async () => {
  const event = await fixture();
  const receipt = await submit(event);
  await decide(event, false, 1);
  const data = {
    action: "appeal",
    reference: receipt.reference,
    studentId: "UP-0",
    statement: "Synthetic appeal",
    consent: true,
    website: "",
  };
  const response = await student.request.post(publicUrl(event), { data });
  expect((await response.json()).status).toBe("Appealed");
  expect(await decide(event, false, 3)).toMatchObject({
    excuse: { status: "Appeal rejected" },
    warning: expect.stringContaining("original decider"),
  });
  expect((await student.request.post(publicUrl(event), { data })).status()).toBe(400);
});
test("Given an unmatched roster name or unknown ID, the public excuse response has no roster data", async () => {
  const event = await fixture();
  const bad = await student.request.post(publicUrl(event), {
    data: { ...publicBody(event), student: { studentId: "UP-0", name: "Mismatch" } },
  });
  const unknown = await student.request.post(publicUrl(event), {
    data: { ...publicBody(event), student: { studentId: "UNKNOWN", name: "Mismatch" } },
  });
  expect(bad.status()).toBe(400);
  expect(await bad.text()).toBe(await unknown.text());
  expect(await bad.text()).not.toMatch(/UP-0|Synthetic Student|BSEd/);
});
test("Given pending excuses or prepared devices, fines stay PROVISIONAL until reconciliation and closed sessions", async () => {
  const event = await fixture();
  await submit(event);
  expect((await detail(event)).fines.status).toBe("PROVISIONAL");
  await decide(event, false, 1);
  expect((await detail(event)).fines.status).toBe("PROVISIONAL");
  const closed = await postAttendanceFixture(admin.request, endpoint, {
    headers,
    data: {
      action: "save",
      code: event.code,
      revision: event.revision,
      event: { ...event, excuseDeadline: new Date(Date.now() - 1000).toISOString() },
    },
  });
  expect(closed.ok()).toBe(true);
  expect((await detail(event)).fines.status).toBe("FINAL");
  const deviceId = randomUUID();
  const prepare = await admin.request.post(`${endpoint}/scanner`, {
    headers,
    data: { action: "prepare", code: event.code, deviceId },
  });
  expect(prepare.ok()).toBe(true);
  expect((await detail(event)).fines.status).toBe("PROVISIONAL");
  const clear = await admin.request.post(`${endpoint}/scanner`, {
    headers,
    data: { action: "clear-device", code: event.code, deviceId },
  });
  expect(clear.ok()).toBe(true);
  expect((await detail(event)).fines.status).toBe("FINAL");
});
test("Given an elapsed excuse deadline, a new submission is refused clearly", async () => {
  const event = await fixture({ excuseDeadline: new Date(Date.now() - 1000).toISOString() });
  const response = await student.request.post(publicUrl(event), { data: publicBody(event) });
  expect(response.status()).toBe(400);
  expect(await response.text()).toContain("deadline has passed");
});
for (const width of [393, 1440]) {
  test(`Excuse lookup keeps keyboard retry focus at ${width}px`, async () => {
    const viewport = student.viewportSize();
    const event = await fixture();
    const receipt = await submit(event);
    await student.setViewportSize({ width, height: 900 });
    await student.goto(`/attend/${event.code}/excuse/status`);
    const form = student.getByRole("form", { name: "Check excuse status" });
    const studentId = form.getByLabel("Student ID");
    const button = form.locator('button[type="submit"]');
    const url = new URL(publicUrl(event), student.url()).href;
    let attempts = 0;
    let allowRetry = false;
    const trackFocus = (control: typeof button) =>
      control.evaluateHandle((node) => {
        const focus = { node, blurred: false };
        node.addEventListener(
          "blur",
          () => {
            focus.blurred = true;
          },
          { once: true },
        );
        return focus;
      });
    const stayedFocused = ({ node, blurred }: { node: Element; blurred: boolean }) =>
      node.isConnected && node === document.activeElement && !blurred;
    let release = () => {};
    let releaseAfterMoving = () => {};
    let releaseSuccessAfterMoving = () => {};
    const holdSuccessAfterMoving = new Promise<void>((resolve) => {
      releaseSuccessAfterMoving = resolve;
    });
    const holdAfterMoving = new Promise<void>((resolve) => {
      releaseAfterMoving = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await student.route(url, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      attempts += 1;
      if (attempts === 2 && allowRetry) return route.continue();
      if (attempts === 4) {
        await holdSuccessAfterMoving;
        return route.continue();
      }
      if (attempts !== 1 && attempts !== 3) return route.abort();
      await (attempts === 1 ? hold : holdAfterMoving);
      await route.fulfill({ status: 503, json: { error: "Temporary fixture error" } });
    });
    try {
      await form.getByLabel("Excuse code").fill(receipt.reference);
      await studentId.fill("UP-0");
      await student.keyboard.press("Tab");
      await expect(button).toBeFocused();
      const trackedButton = await trackFocus(button);
      await student.keyboard.press("Enter");
      await expect(button).toHaveText("Checking…");
      await expect.poll(() => attempts).toBe(1);
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).toBeFocused();
      await student.keyboard.press("Enter");
      await student.keyboard.press("Space");
      release();
      await expect(form.getByRole("alert")).toContainText("Temporary fixture error");
      await expect(studentId).toHaveValue("UP-0");
      await expect(button).toBeFocused();
      expect(await trackedButton.evaluate(stayedFocused)).toBe(true);
      await trackedButton.dispose();
      expect(attempts).toBe(1);
      allowRetry = true;
      await student.keyboard.press("Enter");
      await expect(student.getByRole("heading", { name: "Waiting for a decision" })).toBeFocused();
      expect(attempts).toBe(2);

      await student.goto(`/attend/${event.code}/excuse/status`);
      await form.getByLabel("Excuse code").fill(receipt.reference);
      await studentId.fill("UP-0");
      await student.keyboard.press("Tab");
      await expect(button).toBeFocused();
      await student.keyboard.press("Enter");
      await expect(button).toHaveText("Checking…");
      await expect.poll(() => attempts).toBe(3);
      const box = await button.boundingBox();
      if (!box) throw new Error("The busy lookup button is not visible.");
      await student.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await student.keyboard.press("Shift+Tab");
      await expect(studentId).toBeFocused();
      const trackedInput = await trackFocus(studentId);
      releaseAfterMoving();
      await expect(form.getByRole("alert")).toContainText("Temporary fixture error");
      await expect(studentId).toBeFocused();
      expect(await trackedInput.evaluate(stayedFocused)).toBe(true);
      await trackedInput.dispose();
      expect(attempts).toBe(3);

      await student.goto(`/attend/${event.code}/excuse/status`);
      await form.getByLabel("Excuse code").fill(receipt.reference);
      await studentId.fill("UP-0");
      await student.keyboard.press("Tab");
      await expect(button).toBeFocused();
      await student.keyboard.press("Enter");
      await expect.poll(() => attempts).toBe(4);
      await student.keyboard.press("Shift+Tab");
      await expect(studentId).toBeFocused();
      await studentId.fill("DEMO-NEWER");
      const trackedSuccessfulInput = await trackFocus(studentId);
      releaseSuccessAfterMoving();
      await expect(student.getByRole("heading", { name: "Waiting for a decision" })).toBeVisible();
      await expect(button).toHaveText("Check status");
      expect(await trackedSuccessfulInput.evaluate(stayedFocused)).toBe(true);
      await expect(studentId).toHaveValue("DEMO-NEWER");
      await trackedSuccessfulInput.dispose();
      expect(attempts).toBe(4);
    } finally {
      release();
      releaseAfterMoving();
      releaseSuccessAfterMoving();
      await student.unroute(url);
      if (viewport) await student.setViewportSize(viewport);
    }
  });
}

test("Students submit, check and appeal an excuse while officers set rules and decide", async () => {
  const event = await fixture();
  await student.goto(`/attend/${event.code}`);
  await expect(student.getByRole("link", { name: "Submit an excuse", exact: true })).toBeVisible();
  await student.goto(`/attend/${event.code}/excuse`);
  await expect(student.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
  await shots(student, "public-excuse-form", true);
  const form = student.getByRole("form", { name: "Submit excuse", exact: true });
  await form.getByLabel("Student ID", { exact: true }).fill("UP-0");
  await form.getByLabel(/^Full name/).fill("Synthetic Student 1");
  await form.getByLabel(/^AM In/).check();
  await form.getByLabel(/^Reason/).fill("Synthetic UI evidence for the morning session");
  await form.getByLabel(/^I agree/).check();
  await form.getByRole("button", { name: "Submit excuse", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("We couldn't accept this excuse.");
  await expect(form.getByLabel(/^Reason/)).toHaveValue(
    "Synthetic UI evidence for the morning session",
  );
  await shots(student, "public-excuse-errors", true);
  await form.getByLabel(/^Full name/).fill("Synthetic Student 0");
  await form.getByRole("button", { name: "Submit excuse", exact: true }).click();
  await expect(student.getByRole("heading", { name: "Excuse submitted" })).toBeFocused();
  const reference = (await student.getByLabel("Excuse code").textContent())!;
  expect(reference).toMatch(/^FTEEX1:/);
  await expect(student.locator("main")).not.toContainText("BSEd");
  await shots(student, "public-excuse-success", true);

  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await expect(admin.getByRole("heading", { name: event.title })).toBeVisible();
  await admin.getByRole("tab", { name: "Rules" }).click();
  const policy = admin.getByRole("form", { name: "Attendance rules" });
  await expect(policy.getByRole("status")).toHaveText("3 of 6 roster students must attend.");
  await policy.getByLabel("Fine per missed session").fill("30.00");
  await saveAttendanceFixture(admin, policy.getByRole("button", { name: "Save rules" }));
  expect((await detail(event)).event.finePerAbsenceCentavos).toBe(3000);
  await admin.getByRole("tab", { name: /^Excuses/ }).click();
  await admin.getByRole("button", { name: "Review UP-0 · Submitted" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
  const reason = dialog.getByLabel("Reason (the student will see this)");
  await reason.fill("Short");
  await dialog.getByRole("button", { name: "Reject excuse", exact: true }).click();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue("Short");
  await reason.fill("Synthetic rejection for appeal");
  await saveAttendanceFixture(
    admin,
    dialog.getByRole("button", { name: "Reject excuse", exact: true }),
    `${endpoint}/excuses`,
  );
  await expect(dialog.getByRole("status").first()).toContainText(
    "Rejected. The student can appeal once.",
  );

  await student.goto(`/attend/${event.code}/excuse/status`);
  const lookup = student.getByRole("form", { name: "Check excuse status" });
  await lookup.getByLabel("Excuse code").fill(reference);
  const studentIdInput = lookup.getByLabel("Student ID");
  const checkStatus = lookup.getByRole("button", { name: "Check status" });
  await studentIdInput.fill("UP-0");
  await student.route(
    new URL(publicUrl(event), student.url()).href,
    (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{" }),
    { times: 1 },
  );
  await checkStatus.click();
  await expect(lookup.getByRole("alert")).toContainText(
    "We couldn't read the status response. Try again.",
  );
  await expect(studentIdInput).toHaveValue("UP-0");
  await checkStatus.click();
  await expect(student.getByRole("heading", { name: "Excuse rejected" })).toBeFocused();
  await expect(studentIdInput).toHaveValue("");

  const pendingLookup = Promise.withResolvers<void>();
  const releaseLookup = Promise.withResolvers<void>();
  const excuseEndpoint = new URL(publicUrl(event), student.url()).href;
  await student.route(
    excuseEndpoint,
    async (route) => {
      pendingLookup.resolve();
      await releaseLookup.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await studentIdInput.fill("UP-0");
  try {
    await checkStatus.click();
    await pendingLookup.promise;
    await studentIdInput.press("ControlOrMeta+a");
    await studentIdInput.press("Backspace");
    await student.keyboard.insertText("UP-0");
  } finally {
    releaseLookup.resolve();
  }
  await expect(student.getByRole("heading", { name: "Excuse rejected" })).toBeVisible();
  await expect(studentIdInput).toBeFocused();
  await expect(studentIdInput).toHaveValue("UP-0");

  const rejectedResult = student.getByRole("region", { name: "Excuse status" });
  await expect(rejectedResult).toContainText(
    "Reason from the council: Synthetic rejection for appeal",
  );
  await expect(rejectedResult).toContainText(/Decided.*PHT/);
  const appealButton = student.getByRole("button", { name: "Appeal this decision" });
  await expect(appealButton).toHaveCount(0);
  await checkStatus.click();
  await expect(student.getByRole("heading", { name: "Excuse rejected" })).toBeFocused();
  await expect(studentIdInput).toHaveValue("");
  await expect(appealButton).toBeVisible();
  await shots(student, "public-excuse-status-rejected", true);
  await appealButton.click();
  const statement = student.getByLabel("Why should the council reconsider?");
  await expect(statement).toBeFocused();
  await statement.fill("Synthetic additional evidence for the officer");
  await shots(student, "public-excuse-appeal-form", true);
  await student.route(
    excuseEndpoint,
    (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{" }),
    { times: 1 },
  );
  const sendAppeal = student.getByRole("button", { name: "Send appeal", exact: true });
  await sendAppeal.click();
  const appealAlert = student
    .getByRole("form", { name: "Appeal this decision" })
    .getByRole("alert");
  await expect(appealAlert).toHaveText(
    "We couldn't confirm your appeal. Check your excuse status before trying again.",
  );
  await expect(appealAlert).toBeFocused();
  await expect(statement).toHaveValue("Synthetic additional evidence for the officer");
  await sendAppeal.click();
  await expect(student.getByRole("heading", { name: "Appeal sent" })).toBeFocused();
  await expect(student.getByRole("button", { name: "Appeal this decision" })).toHaveCount(0);
});

test("Officer rules use checkbox groups and cross-field errors; fines, history and cleanup follow the audit fixes", async () => {
  const event = await fixture({ title: `Synthetic audit fixes ${randomUUID()}` });
  await submit(event);
  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await expect(admin.getByRole("heading", { name: event.title })).toBeVisible();

  await admin.getByRole("tab", { name: "Rules" }).click();
  const rules = admin.getByRole("form", { name: "Attendance rules" });
  const count = rules.getByRole("status").filter({ hasText: "roster students must attend" });
  await expect(count).toHaveText("3 of 6 roster students must attend.");
  await rules.getByRole("checkbox", { name: "BSCS (3)" }).check();
  await expect(count).toHaveText("6 of 6 roster students must attend.");
  await expect(rules.getByText("2 selected")).toBeVisible();
  await fixShots(admin, "admin-rules-checkbox-groups");
  await rules.getByRole("checkbox", { name: "BSEd (3)" }).uncheck();
  await rules.getByRole("checkbox", { name: "BSCS (3)" }).uncheck();
  await expect(count).toHaveText("6 of 6 roster students must attend.");
  await rules.getByLabel("Authority / policy reference").fill("");
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(
    rules.getByText("Add who approved these fines and the policy they follow.").first(),
  ).toBeVisible();
  await expect(rules.getByLabel("Authority / policy reference")).toBeFocused();
  await fixShots(admin, "admin-rules-authority-error");
  await rules.getByLabel("Authority / policy reference").fill("Synthetic policy 2");
  await rules.getByRole("checkbox", { name: "BSEd (3)" }).check();
  // MoneyField refuses below-minimum values before committing them upward.
  // A cleared value exercises the page's required-fine summary and focus target.
  await rules.getByLabel("Fine per missed session").fill("");
  await rules.getByRole("button", { name: "Save rules", exact: true }).click();
  await rules.getByRole("link", { name: "Enter a fine of at least ₱1.00.", exact: true }).click();
  await expect(rules.locator("#policy-fines")).toBeFocused();
  await rules.getByLabel("Fine per missed session").fill("25.00");
  await rules.getByLabel("Maximum per student (optional)").fill("1.00");
  await rules.getByRole("button", { name: "Save rules", exact: true }).click();
  await rules
    .getByRole("link", {
      name: "The maximum can't be lower than the fine for one session.",
      exact: true,
    })
    .click();
  await expect(rules.locator("#policy-fines")).toBeFocused();
  await fixShots(admin, "admin-rules-fine-error-summary");
  await rules.getByLabel("Maximum per student (optional)").fill("");
  await saveAttendanceFixture(admin, rules.getByRole("button", { name: "Save rules" }));
  const saved = (await detail(event)).event;
  expect(saved.requiredAttendees).toEqual({ mode: "filter", program: ["BSEd"], year: ["1"] });
  expect(saved.authorityReference).toBe("Synthetic policy 2");

  await admin.getByRole("tab", { name: "Fines" }).click();
  await expect(admin.getByText("PROVISIONAL").first()).toBeVisible();
  await admin.getByRole("button", { name: "Edit fine settings" }).click();
  await expect(admin.getByRole("switch", { name: "Compute fines for this event" })).toBeFocused();

  await admin.getByRole("tab", { name: /^Excuses/ }).click();
  await admin.getByRole("button", { name: "Review UP-0 · Submitted" }).click();
  const dialog = admin.getByRole("dialog");
  await saveAttendanceFixture(
    admin,
    dialog.getByRole("button", { name: "Approve excuse", exact: true }),
    `${endpoint}/excuses`,
  );
  await expect(dialog.getByRole("status").first()).toContainText("Approved.");
  await dialog.getByRole("button", { name: "History" }).click();
  await expect(
    dialog.locator(".adm-history-list__action").filter({ hasText: /^Approved by / }),
  ).toBeVisible();
  await expect(dialog.getByText(/^Submitted by the student/)).toBeVisible();
  await fixShots(admin, "admin-excuse-history");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "History" })).toBeVisible();
  await admin.keyboard.press("Escape");

  await admin.getByRole("tab", { name: "Devices and files" }).click();
  await expect(
    admin
      .getByRole("tabpanel", { name: "Devices and files", exact: true })
      .getByText(/days after the final decision/),
  ).toBeVisible();
  await admin.getByRole("button", { name: "Remove expired files" }).click();
  const cleanup = admin.getByRole("dialog", { name: "Check for unfinished file removal?" });
  await expect(cleanup).toContainText("interrupted");
  await cleanup.getByRole("button", { name: "Check and finish cleanup" }).click();
  await expect(admin.getByText("No expired files to remove.").first()).toBeAttached();
  await fixShots(admin, "admin-devices-files");
});

test("Students see the council's reason and decision time before appealing", async () => {
  const event = await fixture({ title: `Synthetic public decision ${randomUUID()}` });
  const receipt = await submit(event);
  await decide(event, false, 1);
  await student.goto(`/attend/${event.code}/excuse/status`);
  const lookup = student.getByRole("form", { name: "Check excuse status" });
  await lookup.getByLabel("Excuse code").fill(receipt.reference);
  await lookup.getByLabel("Student ID").fill("UP-0");
  await lookup.getByRole("button", { name: "Check status" }).click();
  await expect(student.getByRole("heading", { name: "Excuse rejected" })).toBeFocused();
  const result = student.getByRole("region", { name: "Excuse status" });
  await expect(result).toContainText("Reason from the council: Synthetic officer decision");
  await expect(result).toContainText("You can appeal once.");
  await expect(result).toContainText(/Decided.*PHT/);
  await expect(student.getByRole("button", { name: "Appeal this decision" })).toBeVisible();
  await fixShots(student, "public-excuse-status-reason");
  const appeal = await student.request.post(publicUrl(event), {
    data: {
      action: "appeal",
      reference: receipt.reference,
      studentId: "UP-0",
      statement: "Synthetic dated evidence for the final decision",
      consent: true,
      website: "",
    },
  });
  expect(appeal.ok(), await appeal.text()).toBe(true);
  await decide(event, true, 3);
  await student.reload();
  await lookup.getByLabel("Excuse code").fill(receipt.reference);
  await lookup.getByLabel("Student ID").fill("UP-0");
  await lookup.getByRole("button", { name: "Check status" }).click();
  await expect(student.getByRole("heading", { name: "Appeal approved" })).toBeFocused();
  await expect(result).toContainText("Reason from the council: Synthetic officer decision");
  await expect(result).toContainText(/First decision.*PHT.*Final decision.*PHT/);
  await fixShots(student, "public-excuse-status-final-approved");
  await student.goto(`/attend/${event.code}/excuse`);
  await expect(
    student.getByText(
      "PDF (up to 3 MB, auto-compressed) or any image (auto-compressed under 1 MB WebP).",
      { exact: false },
    ),
  ).toBeVisible();
  await fixShots(student, "public-excuse-form-3mb");
  const form = student.getByRole("form", { name: "Submit excuse", exact: true });
  await form.getByLabel("Student ID", { exact: true }).fill("UP-1");
  await form.getByLabel(/^Full name/).fill("Synthetic Student 1");
  await form.getByLabel(/^AM In/).check();
  await form.getByLabel(/^Reason/).fill("Synthetic evidence for a platform body-limit response");
  await form.getByLabel(/^I agree/).check();
  await student.route(`**${publicUrl(event)}`, (route) =>
    route.fulfill({ status: 413, contentType: "text/plain", body: "Request Entity Too Large" }),
  );
  try {
    await form.getByRole("button", { name: "Submit excuse", exact: true }).click();
    await expect(form.getByRole("alert")).toContainText("This file is too large to send.");
    await expect(form.getByLabel(/^Reason/)).toHaveValue(
      "Synthetic evidence for a platform body-limit response",
    );
    await fixShots(student, "public-excuse-non-json-413");
  } finally {
    await student.unroute(`**${publicUrl(event)}`);
  }
});

test("Given disjoint attendee groups, When rules are saved, Then zero matches show a focused error and disabled fines may be zero", async () => {
  const event = await fixture({
    title: `Synthetic zero required ${randomUUID()}`,
    roster: [
      { studentId: "UP-0", name: "Synthetic Student 0", program: "BSEd", year: "1" },
      { studentId: "UP-1", name: "Synthetic Student 1", program: "BSCS", year: "2" },
    ],
  });
  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await expect(admin.getByRole("heading", { name: event.title })).toBeVisible();
  await admin.getByRole("tab", { name: "Rules", exact: true }).click();
  const form = admin.getByRole("form", { name: "Attendance rules" });
  await form.getByRole("checkbox", { name: "1 (1)", exact: true }).uncheck();
  await form.getByRole("checkbox", { name: "2 (1)", exact: true }).check();
  await expect(form.getByRole("status")).toHaveText("0 of 2 roster students must attend.");
  await form.getByRole("button", { name: "Save rules", exact: true }).click();
  await expect(
    form
      .getByText(
        "No roster students match these choices. Change them so at least one student must attend.",
      )
      .first(),
  ).toBeVisible();
  await expect(form.getByRole("checkbox", { name: "BSCS (1)", exact: true })).toBeFocused();
  await fixShots(admin, "admin-rules-zero-required-error");
  await form.getByRole("radio", { name: /^Everyone on the roster/ }).check();
  await form.getByRole("switch", { name: "Compute fines for this event" }).uncheck();
  await form.getByLabel("Authority / policy reference").fill("");
  await saveAttendanceFixture(admin, form.getByRole("button", { name: "Save rules", exact: true }));
  const saved = (await detail(event)).event;
  expect(saved.finePerAbsenceCentavos ?? 0).toBe(0);
  expect(saved.authorityReference ?? "").toBe("");
});

test("Given the last queued excuse, When it is approved, Then the queue end receives focus and announces the outcome", async () => {
  const event = await fixture({ title: `Synthetic queue end ${randomUUID()}` });
  await submit(event);
  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await expect(admin.getByRole("heading", { name: event.title })).toBeVisible();
  await fixShots(admin, "admin-excuses-waiting");
  const announcement = admin.locator(".ea-queue-announce");
  await expect(announcement).toBeEmpty();
  await admin.getByRole("button", { name: "Review next", exact: true }).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "History", exact: true })).toBeVisible();
  await fixShots(admin, "admin-excuse-review-history-button");
  await saveAttendanceFixture(
    admin,
    dialog.getByRole("button", { name: "Approve excuse", exact: true }),
    `${endpoint}/excuses`,
  );
  await expect(dialog).toHaveCount(0);
  await expect(admin.locator(".ea-queue-end")).toBeFocused();
  await expect(announcement).toContainText("Decided this session: 1. Skipped: 0.");
  await expect(admin.getByRole("button", { name: "Review next", exact: true })).toBeDisabled();
  await fixShots(admin, "admin-excuses-queue-end");
});

test("Given thirteen program choices, When an officer searches and selects several, Then hidden choices stay selected and the count uses OR", async () => {
  const event = await fixture({
    title: `Synthetic searchable rules ${randomUUID()}`,
    roster: Array.from({ length: 13 }, (_, i) => ({
      studentId: `UP-${i}`,
      name: `Synthetic Student ${i}`,
      program: `Program ${String(i + 1).padStart(2, "0")}`,
      year: "1",
    })),
    requiredAttendees: { mode: "filter", year: ["1"] },
  });
  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await expect(admin.getByRole("heading", { name: event.title })).toBeVisible();
  await admin.getByRole("tab", { name: "Rules", exact: true }).click();
  const form = admin.getByRole("form", { name: "Attendance rules" });
  const search = form.getByRole("searchbox", { name: "Find a program", exact: true });
  await search.fill("Program 01");
  await form.getByRole("checkbox", { name: "Program 01 (1)", exact: true }).check();
  await search.fill("Program 02");
  await form.getByRole("checkbox", { name: "Program 02 (1)", exact: true }).check();
  await expect(form.getByText("2 selected", { exact: true })).toBeVisible();
  await expect(form.getByRole("status")).toHaveText("2 of 13 roster students must attend.");
  await fixShots(admin, "admin-rules-search-selected");
  await search.fill("");
  await expect(form.getByRole("checkbox", { name: "Program 01 (1)", exact: true })).toBeChecked();
  await saveAttendanceFixture(admin, form.getByRole("button", { name: "Save rules", exact: true }));
  expect((await detail(event)).event.requiredAttendees).toEqual({
    mode: "filter",
    program: ["Program 01", "Program 02"],
    year: ["1"],
  });
});

test("Given a prepared device and stale fine details, When refresh fails, Then the warning offers Retry and Manage devices opens the remedy", async () => {
  const event = await fixture({ title: `Synthetic stale fines ${randomUUID()}` });
  const prepared = await admin.request.post(`${endpoint}/scanner`, {
    headers,
    data: { action: "prepare", code: event.code, deviceId: randomUUID() },
  });
  expect(prepared.ok()).toBe(true);
  await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await expect(admin.getByRole("heading", { name: event.title })).toBeVisible();
  await admin.getByRole("tab", { name: "Fines", exact: true }).click();
  await expect(admin.getByRole("button", { name: "Manage devices", exact: true })).toBeVisible();
  await expect(admin.getByText("PROVISIONAL", { exact: true })).toBeVisible();
  await fixShots(admin, "admin-fines-device-blocker");
  const target = `**/api/admin/event-attendance?code=${event.code}`;
  await admin.route(target, (route) =>
    route.fulfill({ status: 503, json: { error: "Synthetic refresh outage" } }),
  );
  await admin.getByRole("button", { name: "Refresh", exact: true }).click();
  const stale = admin.getByRole("alert").filter({ hasText: "Couldn't refresh." });
  await expect(stale).toContainText("The status above may be out of date.");
  await fixShots(admin, "admin-fines-refresh-failed");
  await admin.unroute(target);
  await stale.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(stale).toHaveCount(0);
  await admin.getByRole("button", { name: "Manage devices", exact: true }).click();
  await expect(admin.getByRole("tab", { name: "Devices and files", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await fixShots(admin, "admin-devices-manage-prepared");
});

test("Given an expired decided file, When opened and cleanup requested, Then expiry is explained and deletion needs counted confirmation", async () => {
  const event = await fixture({ title: `Synthetic expired evidence ${randomUUID()}` });
  await submit(event);
  const payload = await detail(event);
  const old = new Date(Date.now() - 31 * 86400_000).toISOString();
  payload.excuses[0] = {
    ...payload.excuses[0],
    status: "Approved",
    revision: 2,
    decision: {
      actor: "synthetic-officer",
      approved: true,
      reason: "Synthetic dated letter",
      at: old,
    },
    attachment: { key: "synthetic-expired-file", contentType: "image/png", size: 10 },
  };
  // Expired evidence metadata is synthetic; never alter a real decision's clock or stored file.
  const target = `**/api/admin/event-attendance?code=${event.code}`;
  let attachmentRequests = 0;
  const attachmentTarget = `**/api/admin/event-attendance/excuses?code=${event.code}&attachment=*`;
  await admin.route(target, (route) => route.fulfill({ json: payload }));
  await admin.route(attachmentTarget, (route) => {
    attachmentRequests++;
    return route.fulfill({ status: 410, body: "Synthetic expired file" });
  });
  try {
    await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
    await expect(admin.getByRole("heading", { name: event.title })).toBeVisible();
    await admin.getByRole("button", { name: "Filter", exact: true }).click();
    await admin.getByRole("checkbox", { name: /^Approved/ }).check();
    await admin.keyboard.press("Escape");
    await admin.getByRole("button", { name: "Review UP-0 · Approved" }).click();
    const dialog = admin.getByRole("dialog");
    await expect(
      dialog.getByText("This file was removed after the 30-day retention period."),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Retry", exact: true })).toHaveCount(0);
    expect(attachmentRequests).toBe(0);
    await fixShots(admin, "admin-excuse-file-expired");
    await admin.keyboard.press("Escape");
    await admin.getByRole("tab", { name: "Devices and files", exact: true }).click();
    await admin.getByRole("button", { name: "Remove expired files", exact: true }).click();
    const confirm = admin.getByRole("dialog", { name: "Remove 1 expired file?" });
    await expect(confirm).toContainText("This can't be undone.");
    await fixShots(admin, "admin-file-purge-confirm-count");
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirm).toHaveCount(0);
  } finally {
    await admin.unroute(target);
    await admin.unroute(attachmentTarget);
  }
});
