import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import type { AttendanceEvent } from "../../src/domain/event-attendance";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { adminLogin, assertSandbox, sandboxOrigin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture } from "./helpers/attendance-fixtures";

const statementText = "Synthetic additional evidence for the officer";
const reference = "FICTIONAL-APPEAL-001";
const studentId = "UP-0";

let event: AttendanceEvent;

test.beforeAll(async ({ browser }) => {
  await assertSandbox();
  const adminContext = await browser.newContext();
  try {
    const admin = await adminContext.newPage();
    await adminLogin(admin);
    const now = Date.now();
    const response = await postAttendanceFixture(admin.request, "/api/admin/event-attendance", {
      headers: { Origin: sandboxOrigin },
      data: {
        action: "save",
        event: {
          title: "Synthetic appeal transport " + randomUUID(),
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

for (const committed of [false, true]) {
  test(`Appeal transport loss when the fake store ${committed ? "records it" : "does not record it"}`, async ({
    page,
  }, info) => {
    if (info.project.name === "chromium") await page.setViewportSize({ width: 1440, height: 900 });
    if (info.project.name === "mobile-393") await page.setViewportSize({ width: 393, height: 852 });
    const endpoint = `${sandboxOrigin}/api/event-attendance/${event.code}/excuses`;
    const path = `/attend/${event.code}/excuse/status`;
    let status = "Rejected";
    const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
    let drops = 0;
    await page.route(endpoint, async (route) => {
      const request = route.request();
      const body = request.postDataJSON() as Record<string, unknown>;
      calls.push({ method: request.method(), body });
      // This endpoint is never forwarded. The simulated commit only changes this test's local variable.
      if (request.method() === "POST" && body.action === "status") {
        await route.fulfill({
          json: {
            reference,
            status,
            student: { studentId },
            sessionIds: [],
            canAppeal: status === "Rejected",
          },
        });
      } else {
        if (request.method() === "POST" && body.action === "appeal") {
          if (committed) status = "Appealed";
          drops += 1;
        }
        await route.abort("connectionreset");
      }
    });

    await page.goto(path);
    const lookup = page.getByRole("form", { name: "Check excuse status" });
    await lookup.getByLabel("Excuse code").fill(reference);
    const student = lookup.getByLabel("Student ID");
    await student.fill(studentId);
    await lookup.getByRole("button", { name: "Check status" }).press("Enter");
    const rejected = page.getByRole("heading", { name: "Excuse rejected" });
    await expect(rejected).toBeVisible();
    await page.getByRole("button", { name: "Appeal this decision" }).press("Enter");
    const form = page.getByRole("form", { name: "Appeal this decision" });
    const statement = form.getByLabel("Why should the council reconsider?");
    await expect(statement).toBeFocused();
    await statement.fill(statementText);
    await form.getByRole("button", { name: "Send appeal" }).press("Enter");

    const alert = form.getByRole("alert");
    await expect(alert).toBeFocused();
    await expect(alert).toHaveText(
      "We couldn't confirm your appeal. Check your excuse status before trying again.",
    );
    await expect(statement).toHaveValue(statementText);
    expect(drops).toBe(1);
    expect(calls).toEqual([
      { method: "POST", body: { website: "", action: "status", reference, studentId } },
      {
        method: "POST",
        body: { website: "", action: "appeal", reference, studentId, statement: statementText },
      },
    ]);

    await student.fill(studentId);
    await lookup.getByRole("button", { name: "Check status" }).press("Enter");
    await expect(
      page.getByRole("heading", { name: committed ? "Appeal sent" : "Excuse rejected" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Appeal this decision" })).toHaveCount(
      committed ? 0 : 1,
    );
    expect(calls.map(({ body }) => body.action)).toEqual(["status", "appeal", "status"]);
    expect(drops).toBe(1);
  });
}
