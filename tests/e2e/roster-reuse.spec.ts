import { expect, test, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { STUDENT_CSV_HEADER } from "../../src/domain/student-roster-csv";
import { testTempPath } from "../fixtures/temporary-directory";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";
import { saveAttendanceFixture } from "./helpers/attendance-fixtures";

const attendanceEndpoint = "/api/admin/event-attendance";
const paymentsEndpoint = "/api/admin/payments";
const sandboxRoster = [
  { studentId: "S-SETTINGS-001", name: "Synthetic Student One", program: "", year: "" },
  { studentId: "S-SETTINGS-002", name: "Synthetic Student Two", program: "BSIT", year: "2" },
  { studentId: "S-SETTINGS-003", name: "Synthetic Student Three", program: "BSEd", year: "1" },
];
const priorRoster = [
  { ...sandboxRoster[0], program: "A", year: "A" },
  { studentId: "OLD-1", name: "Synthetic Older Student", program: "A", year: "A" },
];
// The student roster has no program or year for the first student, so the saved ones stay.
const replacedRoster = [priorRoster[0], ...sandboxRoster.slice(1)];

async function post(page: Page, path: string, data: unknown) {
  const response = await page.request.post(path, { headers: { Origin: sandboxOrigin }, data });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function previewRoster(block: Locator, counts: string) {
  const useRoster = block.getByRole("button", { name: "Use student roster (3)", exact: true });
  await expect(useRoster).toBeVisible();
  await expect
    .poll(async () => (await useRoster.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(44);
  await useRoster.click();
  await expect(useRoster).toHaveCount(0);
  const preview = block.getByRole("region", { name: "student roster preview" });
  await expect(preview.getByRole("status")).toHaveText(counts);
  await expect(preview.getByRole("columnheader", { name: "Student ID" })).toBeVisible();
  await expect(preview.getByRole("columnheader", { name: "Name" })).toBeVisible();
  await expect(preview.locator("tbody tr")).toHaveCount(3);
  for (const { studentId, name } of sandboxRoster) {
    await expect(preview.getByRole("row").filter({ hasText: studentId })).toContainText(name);
  }
  return preview;
}

async function expectNoRosterOverflow(page: Page, block: Locator) {
  expect(
    await block.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  expect(
    await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
}

async function expectRosterTargets(block: Locator) {
  const preview = block.getByRole("region", { name: "student roster preview" });
  for (const control of [
    preview.getByRole("button", { name: "Discard", exact: true }),
    preview.getByRole("button", { name: "Add roster", exact: true }),
    block.getByText("Paste or upload a CSV instead", { exact: true }),
  ]) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
}

async function captureRosterBlock(page: Page, block: Locator, name: string) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("The roster screenshot requires a fixed viewport.");
  await page.setViewportSize({ width: 320, height: 900 });
  await expectNoRosterOverflow(page, block);
  await expectRosterTargets(block);
  if (test.info().project.name === "chromium") {
    const shots = testTempPath("fte-roster-shots");
    await mkdir(shots, { recursive: true });
    for (const width of [393, 1440]) {
      await page.setViewportSize({ width, height: 1200 });
      await expectRosterTargets(block);
      for (const theme of ["light", "dark"]) {
        await page.evaluate(
          (value) => document.documentElement.setAttribute("data-theme", value),
          theme,
        );
        await block.screenshot({
          path: `${shots}/${name}-${width}-${theme}.png`,
          animations: "disabled",
        });
      }
    }
  }
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  await page.setViewportSize(viewport);
}

test.describe("Reuse the Settings roster", () => {
  test.setTimeout(120_000);

  test("Given 3 Settings students, attendance adds and replaces the saved event roster", async ({
    page,
    context,
  }) => {
    await adminLogin(page);
    await page.goto("/admin/event-attendance");
    await page.getByRole("button", { name: "New attendance event", exact: true }).click();
    const title = `Settings roster event ${randomUUID()}`;
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
    const block = page.getByRole("group", { name: "Expected roster (optional)" });
    const fallback = block.locator("details").filter({ hasText: "Paste or upload a CSV instead" });
    await expect(fallback).toHaveJSProperty("open", false);
    let preview = await previewRoster(block, "Adds 3");
    await captureRosterBlock(page, block, "attendance");
    await preview.getByRole("button", { name: "Add roster", exact: true }).click();
    const save = () =>
      saveAttendanceFixture(page, page.getByRole("button", { name: "Save event", exact: true }));
    const created = await save();
    expect(created.ok(), await created.text()).toBe(true);
    const { event } = await created.json();
    expect(event.roster).toEqual(sandboxRoster);

    await post(page, attendanceEndpoint, {
      action: "save",
      code: event.code,
      revision: event.revision,
      event: { ...event, roster: priorRoster },
    });
    await page.goto("/admin/event-attendance");
    await page.getByRole("button", { name: title, exact: true }).click();
    await page.getByRole("button", { name: "Edit event", exact: true }).click();
    preview = await previewRoster(block, "Adds 2 · Removes 1 · Keeps 1");
    await preview.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(preview).toBeHidden();
    await expect(
      block.getByText("2 students. Import replaces the roster after saving."),
    ).toBeVisible();
    preview = await previewRoster(block, "Adds 2 · Removes 1 · Keeps 1");
    await preview.getByRole("button", { name: "Replace roster", exact: true }).click();
    const updated = await save();
    expect(updated.ok(), await updated.text()).toBe(true);
    const reopened = await page.request.get(`${attendanceEndpoint}?code=${event.code}`);
    expect((await reopened.json()).event.roster).toEqual(replacedRoster);

    await page.getByRole("button", { name: "Edit event", exact: true }).click();
    await fallback.getByText("Paste or upload a CSV instead", { exact: true }).click();
    await page.setViewportSize({ width: 320, height: 900 });
    await expectNoRosterOverflow(page, block);
    await expect(fallback.getByTestId("student-csv-header")).toHaveText(STUDENT_CSV_HEADER);
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: sandboxOrigin,
    });
    await fallback.getByRole("button", { name: "Copy CSV header", exact: true }).click();
    await expect(fallback.getByText("Header copied.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(STUDENT_CSV_HEADER);
  });

  test("Given 3 Settings students, payments adds and replaces the saved payable roster", async ({
    page,
  }) => {
    await adminLogin(page);
    const list = await page.request.get(paymentsEndpoint);
    const base = (await list.json()).payables.find((p: { slug: string }) => p.slug === "org-shirt");
    const { payable } = await post(page, paymentsEndpoint, {
      action: "save_payable",
      payable: {
        ...base,
        id: "",
        version: 0,
        slug: `settings-roster-${randomUUID()}`,
        title: "Synthetic Settings roster payable",
        pricing: "fixed",
        priceCents: 10000,
        goods: false,
      },
    });
    const collection = `${paymentsEndpoint}/upgrade?payableId=${payable.id}`;
    const read = async () => (await page.request.get(collection)).json();
    await page.goto(`/admin/payments/${payable.id}/report`);
    await page.getByRole("button", { name: "Import roster", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import expected payers", exact: true });
    await expect(dialog.locator("details")).toHaveJSProperty("open", false);
    let preview = await previewRoster(dialog, "Adds 3");
    await captureRosterBlock(page, dialog, "payable");
    await preview.getByRole("button", { name: "Add roster", exact: true }).click();
    await expect(dialog).toBeHidden();
    const added = await read();
    expect(added.roster).toEqual(sandboxRoster);

    await post(page, `${paymentsEndpoint}/upgrade`, {
      action: "roster",
      payableId: payable.id,
      version: added.version,
      roster: priorRoster,
    });
    await page.reload();
    await page.getByRole("button", { name: "Replace roster", exact: true }).click();
    preview = await previewRoster(dialog, "Adds 2 · Removes 1 · Keeps 1");
    await preview.getByRole("button", { name: "Replace roster", exact: true }).click();
    await expect(dialog).toBeHidden();
    expect((await read()).roster).toEqual(replacedRoster);
    await page.getByRole("button", { name: "Replace roster", exact: true }).click();
    await dialog.getByText("Paste or upload a CSV instead", { exact: true }).click();
    await page.setViewportSize({ width: 320, height: 900 });
    await expectNoRosterOverflow(page, dialog);
  });
});
