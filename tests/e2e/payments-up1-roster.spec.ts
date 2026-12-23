import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { testTempPath } from "../fixtures/temporary-directory";
import { adminLogin } from "./helpers/admin-login.mjs";

const origin = "http://localhost:3002";
const SHOTS = process.env.SVC_FINAL_SHOTS ?? testTempPath("fte-orc/fix-payroster/shots");
const proof = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6C4sAAAAASUVORK5CYII=",
  "base64",
);

async function afterPaymentBudget<T extends { status(): number }>(send: () => Promise<T>) {
  let response = await send();
  if (response.status() === 429)
    await expect
      .poll(
        async () => {
          response = await send();
          return response.status();
        },
        {
          timeout: 65_000,
          intervals: [1_000, 2_000, 5_000],
          message: "Wait for the sandbox's explicit pre-write rate rejection to clear",
        },
      )
      .not.toBe(429);
  return response;
}

async function post(page: Page, path: string, body: unknown) {
  const r = await afterPaymentBudget(() =>
    page.request.post(path, { headers: { Origin: origin }, data: body }),
  );
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
async function collection(page: Page) {
  const base = (await (await page.request.get("/api/admin/payments")).json()).payables.find(
    (p: { slug: string }) => p.slug === "org-shirt",
  );
  return (
    await post(page, "/api/admin/payments", {
      action: "save_payable",
      payable: {
        ...base,
        id: "",
        version: 0,
        slug: `roster-${randomUUID()}`,
        title: "Synthetic roster collection",
        pricing: "fixed",
        priceCents: 10000,
        goods: false,
      },
    })
  ).payable;
}
const details = (studentId: string, cash: boolean) => ({
  identity: { studentId, name: "Synthetic Payer", program: "BSIT", year: "3" },
  extras: {},
  lines: [{ variantId: "base", quantity: 1 }],
  methodId: cash ? "cash" : "gcash",
  transactionReference: randomUUID().replaceAll("-", "").slice(0, 20),
  paidCents: 10000,
  consent: true,
});
async function cash(page: Page, payableId: string, studentId: string) {
  return (
    await post(page, "/api/admin/payments", {
      action: "cash",
      payableId,
      details: details(studentId, true),
    })
  ).submission;
}
async function pending(page: Page, payableId: string, studentId: string) {
  const current = (await (await page.request.get("/api/admin/payments")).json()).payables.find(
    (p: { id: string }) => p.id === payableId,
  );
  const r = await afterPaymentBudget(() =>
    page.request.post("/api/pay/submit", {
      headers: { Origin: origin },
      multipart: {
        details: JSON.stringify({
          payableId,
          payableVersion: current.version,
          ...details(studentId, false),
        }),
        proof: { name: "synthetic.png", mimeType: "image/png", buffer: proof },
      },
    }),
  );
  expect(r.status(), await r.text()).toBe(201);
}
async function shots(page: Page, name: string, prepare?: () => Promise<void>) {
  if (test.info().project.name !== "chromium") return;
  await mkdir(SHOTS, { recursive: true });
  const manifestPath = `${SHOTS}/manifest.json`;
  const manifest: { file: string; URL: string; state: string; width: number; theme: string }[] =
    await readFile(manifestPath, "utf8").then(JSON.parse, () => []);
  const size = page.viewportSize();
  for (const width of [390, 1280, 1440])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      await prepare?.();
      const file = `${name}-${width}-${theme}.png`;
      await page.screenshot({ path: `${SHOTS}/${file}`, animations: "disabled", fullPage: true });
      const entry = { file, URL: page.url(), state: name, width, theme };
      const previous = manifest.findIndex((item) => item.file === file);
      if (previous < 0) manifest.push(entry);
      else manifest[previous] = entry;
    }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  if (size) await page.setViewportSize(size);
}
const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `R-${randomUUID().slice(0, 8)}-${i}`.toUpperCase());

test.describe("Payments roster import and section report", () => {
  test.describe.configure({ timeout: 120_000 });

  test("Scenario: Roster import blocks bad rows", async ({ page }) => {
    await adminLogin(page);
    const p = await collection(page);
    await page.goto(`/admin/payments/${p.id}/report`);
    await expect(page.getByRole("button", { name: "Import roster", exact: true })).toBeVisible();
    await shots(page, "report-no-roster");
    await page.getByRole("button", { name: "Import roster", exact: true }).click();
    await shots(page, "roster-input");
    const list = "Student ID,Name,Program,Year\nS-0042,Ana,BSIT,3\nS-0042,Ben,BSIT,3";
    await page.getByText("Paste or upload a CSV instead", { exact: true }).click();
    await page.getByLabel("Paste the list").fill(list);
    await page.getByRole("button", { name: "Check list" }).click();
    const summary = page.getByRole("status").filter({ hasText: "Found 2 students." });
    await expect(summary).toContainText("1 row needs fixing.");
    await expect(summary).toBeFocused();
    await expect(page.getByText("Row 3: S-0042 appears twice")).toBeVisible();
    await expect(page.getByText("Fix the rows above, then check again.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Import \d+ student/ })).toBeDisabled();
    await shots(page, "roster-preview-errors");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByLabel("Paste the list")).toHaveValue(list);
    await expect(page.getByLabel("Paste the list")).toBeFocused();
  });

  test("Scenario: Roster import success restores focus", async ({ page }) => {
    await adminLogin(page);
    const p = await collection(page);
    await page.goto(`/admin/payments/${p.id}/report`);
    await page.getByRole("button", { name: "Import roster", exact: true }).click();
    const rows = ids(6).map((id, i) => `${id}\tSurname, ${i}\tBSIT\t3`);
    await page.getByText("Paste or upload a CSV instead", { exact: true }).click();
    await page
      .getByLabel("Paste the list")
      .fill(["Student ID\tName\tProgram\tYear", ...rows].join("\n"));
    await page.getByRole("button", { name: "Check list" }).click();
    await expect(page.getByText("Found 6 students. No rows need fixing.")).toBeVisible();
    await shots(page, "roster-preview-valid");
    await page.getByRole("button", { name: "Import 6 students" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Roster imported: 6 students." }),
    ).toBeAttached();
    await expect(page.getByRole("button", { name: "Replace roster" })).toBeFocused();
    await shots(page, "report-imported");
  });

  test("Scenario: Section report lists who has not paid", async ({ page }) => {
    await adminLogin(page);
    let p = await collection(page);
    const roster = ids(6);
    p = (
      await post(page, "/api/admin/payments/upgrade", {
        action: "roster",
        payableId: p.id,
        version: 1,
        roster: roster.map((id) => `${id},Synthetic ${id},BSIT,3`).join("\n"),
      })
    ).payable;
    const paid = [];
    for (const id of roster.slice(0, 3)) paid.push(await cash(page, p.id, id));
    await pending(page, p.id, roster[3]);
    await cash(page, p.id, `OFF-${randomUUID().slice(0, 8)}`);
    await page.goto(`/admin/payments/${p.id}/report`);
    const figures = page.locator(".pay-admin-stack").first();
    await expect(figures.getByText("Paid, not on roster")).toBeVisible();
    await expect(page.getByText("Programs & years (1)")).toBeVisible();
    const sectionRow = page.locator("tr", { hasText: "BSIT · 3" });
    const desktop = test.info().project.name === "chromium";
    if (desktop) {
      const cells = sectionRow.locator("td");
      for (const [i, text] of ["BSIT · 3", "6", "3", "1", "2", "50%"].entries())
        await expect(cells.nth(i)).toHaveText(text);
      await expect(
        page.locator("tr", { hasText: "Not on roster" }).locator("td").nth(2),
      ).toHaveText("1");
    }
    await expect(page.getByRole("button", { name: "Filter" })).toBeVisible();
    await shots(page, "report-roster");
    if (desktop) {
      await page.getByRole("searchbox", { name: "Search programs and years" }).fill("BSIT");
      await expect(page.getByRole("link", { name: "Download report CSV" })).toHaveAttribute(
        "href",
        /query=BSIT/,
      );
    }
    await page.getByRole("searchbox", { name: "Search programs and years" }).fill("");
    await page.getByRole("button", { name: "Open BSIT · 3 students" }).first().click();
    const dialog = page.getByRole("dialog", { name: "BSIT · 3" });
    await expect(dialog.getByRole("radio", { name: "Not yet paid" })).toBeChecked();
    for (const id of roster.slice(4))
      await expect(dialog.getByText(id).filter({ visible: true }).first()).toBeVisible();
    await expect(dialog.getByText(roster[0])).toHaveCount(0);
    await expect(
      dialog
        .locator(".adm-status-chip", { hasText: "Not yet paid" })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    const csvHref = await dialog
      .getByRole("link", { name: "Download this group (CSV)" })
      .getAttribute("href");
    expect(csvHref).toContain("group=");
    const csv = await (await page.request.get(csvHref!)).text();
    for (const id of roster) expect(csv).toContain(`'${id}`);
    expect(csv).not.toContain("OFF-");
    expect(csv).toContain('"Verified","PAY-');
    expect(csv.match(/"Not yet paid"/g)).toHaveLength(2);
    await shots(page, "report-section-not-paid");
    await dialog.getByRole("radio", { name: "Everyone", exact: true }).check();
    await expect(dialog.getByText(roster[4]).filter({ visible: true }).first()).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: `Review ${paid[0].reference}`, exact: true }).first(),
    ).toBeVisible();
    await shots(page, "report-section-everyone");
    await dialog.getByRole("radio", { name: "Pending", exact: true }).check();
    await expect(
      dialog.getByText("Pending verification", { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
    await shots(page, "report-section-pending");
    await dialog.getByRole("radio", { name: "Verified", exact: true }).check();
    await expect(
      dialog.getByText(paid[0].reference).filter({ visible: true }).first(),
    ).toBeVisible();
    await shots(page, "report-section-dialog");
    await dialog.getByRole("radio", { name: "Everyone", exact: true }).check();
    await dialog
      .getByRole("button", { name: `Review ${paid[0].reference}` })
      .first()
      .click();
    await expect(page.getByRole("dialog", { name: "BSIT · 3" })).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Review payment" })).toBeVisible();
    await page.goto(`/admin/payments/${p.id}/report`);
    await page.getByRole("button", { name: "Open Not on roster students", exact: true }).click();
    const offRoster = page.getByRole("dialog", { name: "Not on roster", exact: true });
    await expect(
      offRoster
        .locator(".adm-status-chip", { hasText: "Paid, not on roster" })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await shots(page, "report-section-off-roster");
  });

  test("Scenario: Report without a roster hides roster-only numbers", async ({ page }) => {
    await adminLogin(page);
    const p = await collection(page);
    await cash(page, p.id, ids(1)[0]);
    await page.goto(`/admin/payments/${p.id}/report`);
    await expect(page.getByText("Programs & years (1)")).toBeVisible();
    await expect(
      page.getByText("No roster yet. Import a list of expected payers to see who hasn't paid.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText("Expected payers", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Paid, not on roster", { exact: true })).toHaveCount(0);
    if (test.info().project.name === "chromium") {
      const cells = page.locator("tr", { hasText: "BSIT · 3" }).locator("td");
      for (const column of [1, 4, 5]) await expect(cells.nth(column)).toHaveText("—");
    }
    await shots(page, "report-without-roster-numbers");
  });

  test("Scenario: Program and year filters carry into the page CSV", async ({ page }) => {
    await adminLogin(page);
    const p = await collection(page);
    const roster = ids(2);
    await post(page, "/api/admin/payments/upgrade", {
      action: "roster",
      payableId: p.id,
      version: 1,
      roster: `${roster[0]},Ana,BSIT,3,A,CCS\n${roster[1]},Ben,BSEd,1,B,CTE`,
    });
    await page.goto(`/admin/payments/${p.id}/report`);
    await expect(page.getByText("Programs & years (2)")).toBeVisible();
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await expect(page.getByRole("group", { name: "College", exact: true })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Section", exact: true })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Program", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Year level", exact: true })).toBeVisible();
    const ensureFilter = async () => {
      // Crossing the responsive breakpoint replaces the popover with a dialog.
      await expect(async () => {
        if (!(await page.getByRole("radio", { name: /^BSIT/ }).isVisible()))
          await page.getByRole("button", { name: /^Filter(?:,|$)/ }).click();
        await expect(page.getByRole("radio", { name: /^BSIT/ })).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 5000 });
    };
    await shots(page, "report-filter-menu", ensureFilter);
    await ensureFilter();
    await page.getByRole("radio", { name: /^BSIT/ }).check();
    await page
      .getByRole("group", { name: "Year level", exact: true })
      .getByRole("radio", { name: /^3/ })
      .check();
    const done = page.getByRole("button", { name: "Done", exact: true });
    if (await done.isVisible()) await done.click();
    else await page.keyboard.press("Escape");
    await expect(page.getByText("Programs & years (1)")).toBeVisible();
    await expect(page.getByRole("group", { name: "Active filters" })).toContainText(
      "Program: BSIT",
    );
    await shots(page, "report-filtered");
    if (test.info().project.name !== "chromium")
      await page.getByRole("button", { name: "More actions", exact: true }).click();
    const link = page
      .getByRole("link", { name: "Download report CSV", exact: true })
      .filter({ visible: true });
    const href = await link.getAttribute("href");
    for (const param of ["program=BSIT", "year=3"]) expect(href).toContain(param);
    expect(href).not.toContain("college=");
    const csv = await (await page.request.get(href!)).text();
    expect(csv.replace(/^\uFEFF/, "").split("\r\n")[0]).toBe(
      '"Program","Year","Paid","Pending","Not paid","Verified order value PHP","Student ID","Name","Status","PAY code"',
    );
    expect(csv).toContain(roster[0]);
    expect(csv).not.toContain(roster[1]);
    if (test.info().project.name !== "chromium") await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Clear all", exact: true }).click();
    await expect(page.getByText("Programs & years (2)")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search programs and years" }).fill("no-such-group");
    await expect(page.getByText("No groups match", { exact: true })).toBeVisible();
    await shots(page, "report-no-matches");
    await page.getByRole("button", { name: "Clear search and filters", exact: true }).click();
    await expect(page.getByText("Programs & years (2)")).toBeVisible();
    await page.getByRole("button", { name: "Replace roster", exact: true }).click();
    await page.getByText("Paste or upload a CSV instead", { exact: true }).click();
    await page.getByLabel("Paste the list").fill(`${roster[0]},Ana,BSIT,3,A,CCS`);
    await page.getByRole("button", { name: "Check list", exact: true }).click();
    await expect(
      page.getByText(
        "This replaces the current roster of 2 students. Payments already made are kept.",
      ),
    ).toBeVisible();
    await shots(page, "roster-preview-replace");
  });

  test("Scenario: Roster preview caps problems and reports limits and file errors", async ({
    page,
  }) => {
    await adminLogin(page);
    const p = await collection(page);
    await page.goto(`/admin/payments/${p.id}/report`);
    await page.getByRole("button", { name: "Import roster", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import expected payers", exact: true });
    await page.getByText("Paste or upload a CSV instead", { exact: true }).click();
    const upload = dialog.getByLabel("Or upload a CSV file");
    await upload.setInputFiles({
      name: "wrong.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("bad"),
    });
    await expect(upload).toHaveAttribute("aria-invalid", "true");
    await expect(upload).toHaveAccessibleDescription(/Choose a \.csv file\./);
    await expect(page.getByLabel("Paste the list")).not.toHaveAttribute("aria-invalid", "true");
    await shots(page, "roster-file-error");
    await upload.setInputFiles({
      name: "valid.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("S-1,Ana,BSIT,3,A"),
    });
    await expect(page.getByLabel("Paste the list")).toHaveValue("S-1,Ana,BSIT,3,A");
    await page.getByLabel("Paste the list").fill(Array(23).fill("S-1,Ana,BSIT,3,A").join("\n"));
    await page.getByRole("button", { name: "Check list" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Found 23 students." })).toContainText(
      "22 rows need fixing.",
    );
    await expect(
      page.getByRole("list", { name: "Rows that need fixing" }).getByRole("listitem"),
    ).toHaveCount(21);
    await expect(page.getByText("and 2 more", { exact: true })).toBeVisible();
    await shots(page, "roster-preview-many-errors");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page
      .getByLabel("Paste the list")
      .fill(Array.from({ length: 3412 }, (_, i) => `S-${i},Ana,BSIT,3,A`).join("\n"));
    await page.getByRole("button", { name: "Check list" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "This list has 3,412 students. The limit is 3,000 per collection.",
    );
    await expect(page.getByRole("button", { name: "Import 3,412 students" })).toBeDisabled();
    await shots(page, "roster-preview-limit");
  });

  test("Scenario: Remove roster confirms, announces and focuses Import roster", async ({
    page,
  }) => {
    await adminLogin(page);
    const p = await collection(page);
    await post(page, "/api/admin/payments/upgrade", {
      action: "roster",
      payableId: p.id,
      version: 1,
      roster: ids(2)
        .map((id) => `${id},Synthetic,BSIT,3,A`)
        .join("\n"),
    });
    await page.goto(`/admin/payments/${p.id}/report`);
    if ((page.viewportSize()?.width ?? 1280) <= 640) {
      const actions = page.locator(".pay-admin-roster-actions");
      await expect(actions).toBeVisible();
      const width = (await actions.boundingBox())!.width;
      for (const label of ["Replace roster", "Remove roster"])
        expect(
          Math.abs(
            (await actions.getByRole("button", { name: label, exact: true }).boundingBox())!.width -
              width,
          ),
        ).toBeLessThan(2);
    }
    await page.getByRole("button", { name: "Remove roster" }).click();
    const confirm = page.getByRole("dialog", { name: "Remove the roster?" });
    await expect(confirm).toContainText(
      "Not-yet-paid lists will disappear. Payments are not affected.",
    );
    await shots(page, "report-remove-roster");
    await confirm.getByRole("button", { name: "Remove roster" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Roster removed." })).toBeAttached();
    await expect(page.getByRole("button", { name: "Import roster", exact: true })).toBeFocused();
    await expect(page.getByRole("button", { name: "Remove roster" })).toHaveCount(0);
  });
});
