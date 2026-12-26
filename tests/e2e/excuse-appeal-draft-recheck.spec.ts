import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import type { AttendanceEvent } from "../../src/domain/event-attendance";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { adminLogin, assertSandbox, sandboxOrigin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture } from "./helpers/attendance-fixtures";

const statementText = "Synthetic additional evidence for the officer";
const reference = "FICTIONAL-RECHECK-001";
const studentId = "UP-01";

let event: AttendanceEvent;

test.beforeAll(async ({ browser }) => {
  await assertSandbox();
  const adminContext = await browser.newContext({
    baseURL: sandboxOrigin,
    serviceWorkers: "block",
  });
  try {
    const admin = await adminContext.newPage();
    await adminLogin(admin);
    const now = Date.now();
    const adminEndpoint = `${sandboxOrigin}/api/admin/event-attendance`;
    const response = await postAttendanceFixture(admin.request, adminEndpoint, {
      maxRedirects: 0,
      headers: { Origin: sandboxOrigin },
      data: {
        action: "save",
        event: {
          title: "Synthetic appeal draft recheck " + randomUUID(),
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
          roster: [{ studentId, name: "Synthetic Student 0", program: "BSEd", year: "1" }],
          requiredAttendees: { mode: "filter", program: "BSEd", year: "1" },
          authorityReference: "Synthetic policy",
          finePerAbsenceCentavos: 2500,
          privacyNotice: attendanceNotice,
        },
      },
    });
    expect(response.ok()).toBe(true);
    event = (await response.json()).event;
    expect(event.status).toBe("closed");
    expect(event.code).toBeTruthy();
  } finally {
    await adminContext.close();
  }
});

test.use({ serviceWorkers: "block" });

for (const differentId of [false, true]) {
  test(`Appeal draft after failed recheck with ${differentId ? "a different ID" : "the same ID"}`, async ({
    page,
  }) => {
    await page.route("**/*", (route) => {
      const request = route.request();
      const safeRead = request.method() === "GET" || request.method() === "HEAD";
      return safeRead && new URL(request.url()).origin === sandboxOrigin
        ? route.fallback()
        : route.abort();
    });
    const actions: string[] = [];
    let checks = 0;
    await page.route(
      `${sandboxOrigin}/api/event-attendance/${event.code}/excuses`,
      async (route) => {
        const request = route.request();
        if (request.method() !== "POST") return route.abort();
        const body = request.postDataJSON() as Record<string, unknown>;
        actions.push(String(body.action));
        if (body.action === "appeal") {
          expect(body.studentId === studentId && body.statement === statementText).toBe(true);
          return route.fulfill({ status: 500, body: "", contentType: "application/json" });
        }
        expect(body.action === "status" && body.reference === reference).toBe(true);
        checks += 1;
        if (checks === 2) {
          expect(body.studentId === (differentId ? "UP-0" : studentId)).toBe(true);
          return route.fulfill({
            status: 503,
            json: { error: "Fictional recheck did not return." },
          });
        }
        expect(body.studentId === studentId).toBe(true);
        return route.fulfill({
          json: {
            reference,
            status: "Rejected",
            student: { studentId: "Masked" },
            sessionIds: [],
            canAppeal: true,
          },
        });
      },
    );

    await page.goto(`${sandboxOrigin}/attend/${event.code}/excuse/status`);
    const lookup = page.getByRole("form", { name: "Check excuse status" });
    const student = lookup.getByLabel("Student ID");
    const check = lookup.getByRole("button", { name: "Check status" });
    const rejected = page.getByRole("heading", { name: "Excuse rejected" });
    const reopen = page.getByRole("button", { name: "Appeal this decision" });
    const statement = page.locator('textarea[name="statement"]');
    const expectNoText = async () =>
      expect
        .poll(() =>
          statement.evaluateAll((els) =>
            els.every((el) => (el as HTMLTextAreaElement).value === ""),
          ),
        )
        .toBe(true);

    await lookup.getByLabel("Excuse code").fill(reference);
    await student.fill(studentId);
    await check.press("Enter");
    await expect(rejected).toBeVisible();
    await expect(student).toHaveValue("");
    await reopen.press("Enter");
    await expect(statement).toBeFocused();
    await statement.fill(statementText);
    await page.getByRole("button", { name: "Send appeal" }).press("Enter");
    const ambiguous = page.getByRole("alert").filter({ hasText: "couldn't confirm your appeal" });
    await expect(ambiguous).toBeVisible();
    await expect(ambiguous).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(check).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(student).toBeFocused();
    await student.pressSequentially(differentId ? "UP-0" : "X");
    await expectNoText();
    await expect(reopen).toHaveCount(0);
    if (!differentId) {
      await student.press("Backspace");
      await student.pressSequentially(studentId);
    }

    await check.press("Enter");
    const recheckAlert = lookup.getByRole("alert");
    await expect(recheckAlert).toBeVisible();
    await expect(recheckAlert).toHaveText(/^(?:⚠\s*)?Fictional recheck did not return\.$/);
    await expectNoText();
    await expect(reopen).toHaveCount(0);
    if (differentId) {
      await student.focus();
      await student.press("ControlOrMeta+a");
      await student.pressSequentially(studentId);
    }

    await check.press("Enter");
    await expect(rejected).toBeVisible();
    await expect(student).toHaveValue("");
    await expectNoText();
    await reopen.press("Enter");
    await expect(statement).toBeFocused();
    await expect(statement).toHaveValue(differentId ? "" : statementText);
    expect(actions).toEqual(["status", "appeal", "status", "status"]);
  });
}
