import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture } from "./helpers/attendance-fixtures";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import { STUDENT_CSV_HEADER, STUDENT_CSV_TEMPLATE } from "../../src/domain/student-roster-csv";

async function checkTemplate(
  page: Page,
  importer: Locator,
  expectedHeader: string,
  filename: string,
  instructions: string,
  settingsFallback = false,
) {
  await expect(importer).toContainText(instructions);
  let expectedFileContent: string;

  if (settingsFallback) {
    await importer.getByText("Paste or upload a CSV instead", { exact: true }).click();
    const csvHeader = importer.getByTestId("student-csv-header");
    await expect(csvHeader).toBeVisible();
    await expect(csvHeader).toHaveText(expectedHeader);
    await expect(importer.locator("details code").nth(1)).toHaveText(
      STUDENT_CSV_TEMPLATE.split("\r\n")[1],
    );
    expectedFileContent = STUDENT_CSV_TEMPLATE;
  } else {
    const code = importer.locator("pre code");
    await expect(code).toBeVisible();
    const example = (await code.innerText()).split("\n");
    expect(example).toHaveLength(3);
    expect(example[0]).toBe(expectedHeader);
    for (const row of example.slice(1)) expect(row).toMatch(/^\d{2}-\d-\d{5},.+/);
    expectedFileContent = example.join("\r\n");
  }

  const downloaded = page.waitForEvent("download");
  await importer.getByRole("button", { name: "Download template", exact: true }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe(filename);
  expect(await readFile((await download.path())!, "utf8")).toBe(expectedFileContent);
}

test("attendance roster offers a matching CSV template and ignores a legacy column", async ({
  page,
}) => {
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/event-attendance");
  await page.getByRole("button", { name: "New attendance event" }).click();
  const editor = page.getByRole("group", { name: "Required identity fields" });
  await expect(editor.getByRole("checkbox", { name: "College", exact: true })).toHaveCount(0);
  await expect(editor.getByRole("checkbox", { name: "Section", exact: true })).toHaveCount(0);
  const importer = page.getByRole("group", { name: "Expected roster (optional)" });
  await checkTemplate(
    page,
    importer,
    STUDENT_CSV_HEADER,
    "attendance-roster-template.csv",
    "Up to 3,000 students.",
    true,
  );
  await importer
    .getByLabel("Paste roster CSV or TSV")
    .fill("studentId,name,college,program,year,section\nS-1,Ana,LEGACY,BSIT,2,A");
  await importer.getByRole("button", { name: "Parse pasted roster" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "1 roster students ready" }),
  ).toBeVisible();

  const response = await postAttendanceFixture(page.request, "/api/admin/event-attendance", {
    headers: { Origin: "http://localhost:3002" },
    data: {
      action: "save",
      event: {
        title: "Synthetic CSV template check",
        date: "2026-11-01",
        venue: "",
        description: "",
        status: "closed",
        fields: ["name"],
        privacyNotice: attendanceNotice,
        roster: [
          { studentId: "S-1", name: "Ana", college: "LEGACY", program: "BSIT", section: "A" },
        ],
        requiredAttendees: {
          mode: "filter",
          college: ["LEGACY"],
          section: ["A"],
          program: ["BSIT"],
        },
        sessions: [
          {
            id: randomUUID(),
            title: "Session",
            opensAt: "2026-11-01T00:00:00Z",
            closesAt: "2026-11-01T01:00:00Z",
          },
        ],
      },
    },
  });
  expect(response.ok()).toBe(true);
  const { event } = await response.json();
  expect(event.roster[0]).toEqual({ studentId: "S-1", name: "Ana", program: "BSIT" });
  expect(event.requiredAttendees).toEqual({ mode: "filter", program: ["BSIT"] });
  await page.goto(`/admin/event-attendance/${event.code}/upgrade`);
  await page.getByRole("tab", { name: "Rules", exact: true }).click();
  const rules = page.getByRole("form", { name: "Attendance rules" });
  await expect(rules.getByRole("checkbox", { name: "BSIT" })).toBeChecked();
  await expect(rules.getByRole("group", { name: "College", exact: true })).toHaveCount(0);
  await expect(rules.getByRole("group", { name: "Section", exact: true })).toHaveCount(0);
});

test("payment roster and class cash offer CSV templates and map legacy headers", async ({
  page,
}) => {
  expect(await adminLogin(page)).toBe(true);
  const response = await page.request.get("/api/admin/payments");
  expect(response.ok()).toBe(true);
  const payable = (await response.json()).payables.find(
    (entry: { slug: string }) => entry.slug === "org-shirt",
  );
  expect(payable).toBeDefined();

  await page.goto(`/admin/payments/${payable.id}/report`);
  await page.getByRole("button", { name: /^(Import|Replace) roster$/ }).click();
  const roster = page.getByRole("dialog");
  await checkTemplate(
    page,
    roster,
    STUDENT_CSV_HEADER,
    "expected-payer-roster-template.csv",
    "All four columns are required.",
    true,
  );
  await roster
    .getByLabel("Paste the list")
    .fill("name,college,section,studentId,program,year\nAna,LEGACY,SEC-A,S-1,BSIT,2");
  await roster.getByRole("button", { name: "Check list" }).click();
  await expect(roster.getByText("Ana", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(roster).not.toContainText("LEGACY");
  await expect(roster).not.toContainText("SEC-A");

  await page.goto(`/admin/payments/${payable.id}`);
  await page.getByRole("button", { name: "Class cash list" }).click();
  const cash = page.getByRole("dialog");
  await checkTemplate(
    page,
    cash,
    STUDENT_CSV_HEADER,
    "class-cash-template.csv",
    "Up to 200 students.",
  );
  await cash
    .getByLabel("Class list")
    .fill("name,college,section,studentId,program,year\nAna,LEGACY,SEC-A,S-1,BSIT,2");
  await cash.getByRole("button", { name: "Check list" }).click();
  const student = cash.getByRole("row").filter({ hasText: "Ana" });
  await expect(student).toContainText("S-1");
  await expect(student).toContainText("BSIT 2");
  await expect(student).not.toContainText("LEGACY");
  await expect(student).not.toContainText("SEC-A");

  await page.goto(`/admin/payments/${payable.id}/edit`);
  const fields = page.getByRole("table", { name: "Payer identity fields" });
  await expect(fields.getByRole("checkbox", { name: "Collect Program / course" })).toBeVisible();
  await expect(fields.getByRole("checkbox", { name: "Collect College" })).toHaveCount(0);
  await expect(fields.getByRole("checkbox", { name: "Collect Section" })).toHaveCount(0);
});

for (const [kind, header, profiles] of [
  ["with details", "Student ID,Name,Program,Year", {}],
  ["without details", "student_id,name,source_note", undefined],
] as const)
  test(`Settings student roster ${kind} offers a matching CSV template`, async ({ page }) => {
    expect(await adminLogin(page)).toBe(true);
    await page.route("**/api/admin/settings/roster", async (route) => {
      const action = route.request().postDataJSON()?.action;
      if (action !== "bootstrap" && action !== "reload") return route.fallback();
      await route.fulfill({
        json: {
          sessionKey: "a".repeat(64),
          result: {
            termId: "term-e2e",
            templateId: "template-e2e",
            termLabel: "Synthetic term",
            roster: { revision: 1, identities: [], memberships: [], profiles },
            pendingHandles: [],
          },
        },
      });
    });
    await page.goto("/admin/ui-kit?rosterHarness=1&transport=http");
    await page.getByRole("button", { name: "Import list", exact: true }).click();
    const importer = page.getByRole("dialog", { name: "Import list", exact: true });
    await importer.getByText("Need a template?", { exact: true }).click();
    await checkTemplate(
      page,
      importer,
      header,
      "student-roster-template.csv",
      "Import up to 2,000 students at a time and 5,000 per term.",
    );
  });
