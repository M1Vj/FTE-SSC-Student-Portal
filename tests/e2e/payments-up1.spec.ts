import { expect, test, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { moneyShots } from "./helpers/payment-money-shots";
import { adminLogin } from "./helpers/admin-login.mjs";
import { paymentUiWrite } from "./helpers/payments-rate-limit";
const origin = "http://localhost:3002";
test.setTimeout(180_000);

const proof = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6C4sAAAAASUVORK5CYII=",
  "base64",
);
async function send(page: Page, path: string, body: unknown) {
  const request = () => page.request.post(path, { headers: { Origin: origin }, data: body });
  const response = await request();
  if (response.status() !== 429) return response;
  // Both viewport projects share the sandbox's real officer budget. A 429 is
  // explicitly rejected before writes; retry once after the actual window.
  await page.waitForTimeout(60_000);
  return request();
}
async function post(page: Page, path: string, body: unknown) {
  const r = await send(page, path, body);
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
async function reviewedClose(page: Page, payableId: string) {
  const response = await page.request.get(`/api/admin/payments/upgrade?payableId=${payableId}`);
  expect(response.ok()).toBe(true);
  const snapshot = await response.json();
  expect(snapshot.payable.id).toBe(payableId);
  return {
    action: "close_checked",
    payableId,
    version: snapshot.version,
    expectedPayableVersion: snapshot.payable.version,
    expectedVerifiedCents: snapshot.verifiedCents,
    expectedRemittedCents: snapshot.remittedCents,
    reason: "Collection completed",
  };
}
async function collection(page: Page, email = false, termId?: string) {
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
        slug: `up1-${randomUUID()}`,
        title: "Synthetic UP1 collection",
        pricing: "fixed",
        priceCents: 10000,
        goods: false,
        ...(termId ? { termId, councilId: "fte-ssc", clearanceTermMappingConfirmed: true } : {}),
        identityFields: [
          ...base.identityFields,
          ...(email ? [{ key: "email", required: true }] : []),
        ],
      },
    })
  ).payable;
}
function details(studentId: string, cash = false, email = false) {
  return {
    identity: {
      studentId,
      name: "Synthetic UP1 Payer",
      program: "BSIT",
      year: "3",
      email: email ? "payer@example.invalid" : "",
    },
    extras: {},
    lines: [{ variantId: "base", quantity: 1 }],
    methodId: cash ? "cash" : "gcash",
    transactionReference: randomUUID(),
    paidCents: 10000,
    consent: true,
    receiptEmailConsent: email,
  };
}
async function pending(page: Page, payableId: string, studentId: string, email = false) {
  const current = (await (await page.request.get("/api/admin/payments")).json()).payables.find(
    (p: { id: string }) => p.id === payableId,
  );
  const submit = () =>
    page.request.post("/api/pay/submit", {
      headers: { Origin: origin },
      multipart: {
        details: JSON.stringify({
          payableId,
          payableVersion: current.version,
          ...details(studentId, false, email),
        }),
        proof: { name: "synthetic.png", mimeType: "image/png", buffer: proof },
      },
    });
  let r = await submit();
  if (r.status() === 429) {
    // An explicit rate rejection performs no write. Respect the real shared window once.
    await page.waitForTimeout(60_000);
    r = await submit();
  }
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()).submission;
}
async function shots(page: Page, name: string) {
  await moneyShots(page, name);
}

async function reportDownload(page: Page, link: Locator, filename: string) {
  const reportUrl = page.url();
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe(filename);
  await page.clock.runFor(300);
  await expect(page).toHaveURL(reportUrl);
  await expect(page.getByRole("status", { name: "Loading page" })).toHaveCount(0);
  return readFile(await download.path(), "utf8");
}

test("Scenario: download aggregate metadata beside the program report CSV for empty and filtered reports", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await adminLogin(page);
  const termId = "TERM-2025-2026-SECOND";
  const payable = await collection(page, false, termId);
  const endpoint = `/api/admin/payments/upgrade?payableId=${payable.id}`;
  const metadataFile = "council-program-report-metadata.json";
  const csvFile = "council-program-report.csv";
  const blocked = await request.get(`${endpoint}&export=metadata`);
  expect(blocked.status()).toBe(401);
  expect(blocked.headers()["content-disposition"]).toBeUndefined();

  await page.goto(`/admin/payments/${payable.id}?tab=report`);
  const metadata = page.getByRole("link", { name: "Download report metadata (JSON)", exact: true });
  const csv = page.getByRole("link", { name: "Download report CSV", exact: true });
  await expect(page.getByText("No payments yet", { exact: true })).toBeVisible();
  await page.clock.install();
  const empty = {
    payableId: payable.id,
    termId,
    populationBasis: "observed-submitters-only",
    expectedPayerRosterCount: 0,
    includedSectionCount: 0,
    includedExpectedPayerCount: 0,
    includedObservedSubmittersOutsideRosterCount: 0,
  };
  expect(JSON.parse(await reportDownload(page, metadata, metadataFile))).toEqual(empty);
  expect(await reportDownload(page, csv, csvFile)).toBe(
    '\uFEFF"Program","Year","Paid","Pending","Not paid","Verified order value PHP","Student ID","Name","Status","PAY code"',
  );

  const offRosterId = `EXTRA-${randomUUID().slice(0, 8)}`;
  await post(page, "/api/admin/payments", {
    action: "cash",
    payableId: payable.id,
    details: details(offRosterId, true),
  });
  await page.reload();
  expect(JSON.parse(await reportDownload(page, metadata, metadataFile))).toEqual({
    ...empty,
    includedSectionCount: 1,
    includedObservedSubmittersOutsideRosterCount: 1,
  });

  await post(page, "/api/admin/payments/upgrade", {
    action: "roster",
    payableId: payable.id,
    version: (await (await page.request.get(endpoint)).json()).version,
    roster: "studentId,name,program,year\nMETA-A,Synthetic A,BSIT,3\nMETA-B,Synthetic B,BSEd,2",
  });
  await page.reload();
  const rostered = {
    ...empty,
    populationBasis: "expected-payer-roster-plus-additional-submitters",
    expectedPayerRosterCount: 2,
    includedSectionCount: 2,
    includedExpectedPayerCount: 2,
    includedObservedSubmittersOutsideRosterCount: 1,
  };
  expect(JSON.parse(await reportDownload(page, metadata, metadataFile))).toEqual(rostered);
  await page.getByRole("searchbox", { name: "Search programs and years" }).fill("bsed · 2");
  await expect(page.getByText("Programs & years (1)")).toBeVisible();
  const filtered = {
    ...rostered,
    includedSectionCount: 1,
    includedExpectedPayerCount: 1,
    includedObservedSubmittersOutsideRosterCount: 0,
  };
  expect(JSON.parse(await reportDownload(page, metadata, metadataFile))).toEqual(filtered);
  const filteredCsv = await reportDownload(page, csv, csvFile);
  expect(filteredCsv).toContain("META-B");
  expect(filteredCsv).not.toContain("META-A");
  expect(filteredCsv).not.toContain(offRosterId.toUpperCase());

  await page.getByRole("button", { name: "Open BSEd · 2 students" }).click();
  const dialog = page.getByRole("dialog", { name: "BSEd · 2" });
  const groupMetadata = dialog.getByRole("link", {
    name: "Download this group metadata (JSON)",
  });
  expect(JSON.parse(await reportDownload(page, groupMetadata, metadataFile))).toEqual(filtered);
  const groupCsv = dialog.getByRole("link", { name: "Download this group (CSV)" });
  expect(await reportDownload(page, groupCsv, csvFile)).toBe(filteredCsv);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("Scenario: download filtered report and group metadata at 390 × 844", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await adminLogin(page);
  const termId = "TERM-2025-2026-SECOND";
  const payable = await collection(page, false, termId);
  const endpoint = `/api/admin/payments/upgrade?payableId=${payable.id}`;
  await post(page, "/api/admin/payments/upgrade", {
    action: "roster",
    payableId: payable.id,
    version: (await (await page.request.get(endpoint)).json()).version,
    roster: "studentId,name,program,year\nMOBILE-A,Synthetic A,BSIT,3\nMOBILE-B,Synthetic B,BSEd,2",
  });

  await page.goto(`/admin/payments/${payable.id}?tab=report`);
  await page.getByRole("searchbox", { name: "Search programs and years" }).fill("bsed · 2");
  await expect(page.getByText("Programs & years (1)")).toBeVisible();
  await page.clock.install();
  const metadataFile = "council-program-report-metadata.json";
  const filtered = {
    payableId: payable.id,
    termId,
    populationBasis: "expected-payer-roster-plus-additional-submitters",
    expectedPayerRosterCount: 2,
    includedSectionCount: 1,
    includedExpectedPayerCount: 1,
    includedObservedSubmittersOutsideRosterCount: 0,
  };
  const metadataName = "Download report metadata (JSON)";
  await expect(page.getByRole("link", { name: metadataName, exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "More actions", exact: true });
  const reportMetadata = menu.getByRole("link", { name: metadataName, exact: true });
  expect(JSON.parse(await reportDownload(page, reportMetadata, metadataFile))).toEqual(filtered);
  await expect(menu).toBeHidden();

  await page.getByRole("button", { name: "Open BSEd · 2 students" }).click();
  const dialog = page.getByRole("dialog", { name: "BSEd · 2", exact: true });
  const groupMetadata = dialog.getByRole("link", {
    name: "Download this group metadata (JSON)",
  });
  expect(JSON.parse(await reportDownload(page, groupMetadata, metadataFile))).toEqual(filtered);
  await expect(dialog).toBeVisible();
});

test.describe("PAY UP1 API-level Gherkin", () => {
  test.setTimeout(120000);
  test("Scenario: a refund on a closed-out collection needs a correction reason of 10 characters", async ({
    page,
  }, info) => {
    const updateErrors: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Maximum update depth exceeded"))
        updateErrors.push(message.text());
    });
    await adminLogin(page);
    const p = await collection(page);
    const s = (
      await post(page, "/api/admin/payments", {
        action: "cash",
        payableId: p.id,
        details: details(`CORRECT-${randomUUID().slice(0, 8)}`, true),
      })
    ).submission;
    await page.goto(`/admin/payments/${p.id}`);
    await page.getByRole("button", { name: `Review ${s.reference}`, exact: true }).click();
    await expect(page.getByLabel("Why are you changing a closed collection?")).toHaveCount(0);
    await expect(page.locator(".adm-correction-banner")).toHaveCount(0);
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await post(page, "/api/admin/payments/upgrade", await reviewedClose(page, p.id));
    await page.reload();
    await page.getByRole("button", { name: `Review ${s.reference}`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Review payment", exact: true });
    await expect(dialog.locator(".adm-correction-banner")).toContainText(
      "Correcting a locked item",
    );
    await dialog.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Record refund (correction)…" }).click();
    const field = dialog.getByLabel("Why are you changing a closed collection?");
    await expect(dialog.locator(".adm-correction-banner")).toBeVisible();
    await expect(field).toHaveAttribute("required", "");
    await expect(dialog).toContainText("At least 10 characters. Saved in the audit history.");
    await dialog.getByLabel("Reason (at least 5 characters)").fill("Returned to payer");
    if (info.project.name === "chromium") await moneyShots(page, "closed-refund-correction");
    let writes = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/admin/payments")) writes++;
    });
    const confirm = dialog.getByRole("button", {
      name: "Confirm refund (correction)",
      exact: true,
    });
    for (const short of ["   ", "abcd", "Short fix"]) {
      await field.fill(short);
      await confirm.click();
      await expect(
        dialog.getByText(/Write at least 10 characters so auditors know why/),
      ).toBeVisible();
      await expect(field).toBeFocused();
      expect(writes).toBe(0);
    }
    const reason = "Treasurer approved this refund";
    await field.fill(reason);
    const sent = page.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/api/admin/payments"),
    );
    const result = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/admin/payments"),
    );
    await confirm.click();
    expect((await sent).postDataJSON().change).toMatchObject({
      version: 1,
      action: "refunded",
      reason: "Returned to payer",
      correctionReason: reason,
    });
    const response = await result;
    expect(response.ok(), await response.text()).toBe(true);
    expect((await response.json()).submission.audit.at(-1)).toMatchObject({
      action: "correction",
      reason,
    });
    expect(writes).toBe(1);
    await expect(dialog.getByText("Refunded", { exact: true }).first()).toBeVisible();
    // Wait for the server-refreshed list as well as the local dialog update.
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    const list = page.getByRole("region", { name: "Submissions", exact: true });
    await expect(list.getByRole("button", { name: `Review ${s.reference}` })).toBeVisible();
    await expect(
      list.getByText("Refunded", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(page.locator("#admin-page-title")).toContainText(p.title);
    expect(writes).toBe(1);
    expect(updateErrors).toEqual([]);
  });
  test("Scenario: section roster CSV matches 3 paid, 1 pending, 2 absent; close-out requires audited corrections", async ({
    page,
  }, info) => {
    await adminLogin(page);
    await page.goto("/finances");
    const finances = await page.locator("main").innerText();
    let p = await collection(page);
    const ids = Array.from({ length: 6 }, (_, i) => `UP1-${randomUUID().slice(0, 8)}-${i}`);
    p = (
      await post(page, "/api/admin/payments/upgrade", {
        action: "roster",
        payableId: p.id,
        version: p.version,
        roster:
          "studentId,name,program,year\n" + ids.map((id) => `${id},Synthetic,BSIT,3`).join("\n"),
      })
    ).payable;
    const paid = [];
    for (const id of ids.slice(0, 3))
      paid.push(
        (
          await post(page, "/api/admin/payments", {
            action: "cash",
            payableId: p.id,
            details: details(id, true),
          })
        ).submission,
      );
    await pending(page, p.id, ids[3]);
    const endpoint = `/api/admin/payments/upgrade?payableId=${p.id}`;
    const data = await (await page.request.get(endpoint)).json();
    expect(data.report.groups[0]).toMatchObject({
      paid: 3,
      pending: 1,
      notPaid: 2,
      verifiedCents: 30000,
    });
    expect(data.report.notPaid.map((s: { studentId: string }) => s.studentId)).toEqual(
      ids.slice(4).map((id) => id.toUpperCase()),
    );
    const csv = await (await page.request.get(`${endpoint}&export=csv`)).text();
    expect(csv).toContain('"3","1","2","300.00"');
    await page.goto(`/admin/payments/${p.id}/report`);
    await expect(page.getByRole("tab", { name: "Program & year report" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByText("Programs & years (1)")).toBeVisible();
    await expect(page.getByText("Payments are separate from Finances.")).toBeVisible();
    await expect(page.locator('.pay-admin-stack a[href^="/admin/finances"]')).toHaveCount(0);
    if (info.project.name === "chromium") await shots(page, "section-report");
    const refused = await send(
      page,
      "/api/admin/payments/upgrade",
      await reviewedClose(page, p.id),
    );
    expect(refused.status()).toBe(400);
    expect((await refused.json()).error).toBe(
      "Verify or reject the 1 pending submission before closing out.",
    );
    const [waiting] = (
      await (await page.request.get(`/api/admin/payments?payableId=${p.id}&status=pending`)).json()
    ).submissions;
    await post(page, "/api/admin/payments", {
      action: "update",
      id: waiting.id,
      change: { version: waiting.version, action: "rejected", reason: "No matching transfer" },
    });
    const transfer = await post(page, "/api/admin/payments/upgrade", {
      action: "remittance",
      payableId: p.id,
      version: (
        await (await page.request.get(`/api/admin/payments/upgrade?payableId=${p.id}`)).json()
      ).version,
      remittance: {
        from: "Synthetic treasurer",
        to: "Synthetic council",
        amountCents: 30000,
        at: "2026-10-01T08:00:00+08:00",
        notes: "Synthetic close-out count",
      },
    });
    const close = await reviewedClose(page, p.id);
    expect(close.version).toBe(transfer.records.version);
    expect(close.expectedRemittedCents).toBe(30000);
    p = (await post(page, "/api/admin/payments/upgrade", close)).payable;
    expect(p.closedOutAt).toBeTruthy();
    const blocked = await send(page, "/api/admin/payments", {
      action: "cash",
      payableId: p.id,
      details: details(`NEW-${randomUUID()}`, true),
    });
    expect(blocked.status()).toBe(400);
    const edit = {
      action: "update",
      id: paid[0].id,
      change: { version: 1, action: "refunded", reason: "Returned collection" },
    };
    expect((await send(page, "/api/admin/payments", edit)).status()).toBe(400);
    const corrected = await post(page, "/api/admin/payments", {
      ...edit,
      change: { ...edit.change, correctionReason: "Treasurer approved correction after close" },
    });
    expect(corrected.submission.audit.at(-1).action).toBe("correction");
    await page.goto("/finances");
    expect(await page.locator("main").innerText()).toBe(finances);
  });
  test("Scenario: receipt validity is current, masked, noindex and generic for a wrong student ID", async ({
    page,
  }, info) => {
    await adminLogin(page);
    const p = await collection(page);
    const studentId = `RECEIPT-${randomUUID()}`.slice(0, 40);
    const s = (
      await post(page, "/api/admin/payments", {
        action: "cash",
        payableId: p.id,
        details: details(studentId, true),
      })
    ).submission;
    const receiptPath = `/pay/receipt/${s.reference}`;
    const privateValues: string[] = [studentId, "Synthetic UP1 Payer", s.transactionReference];
    const assertMasked = (value: string) => {
      for (const hidden of privateValues) expect(value).not.toContain(hidden);
    };
    assertMasked(await (await page.request.get(receiptPath)).text());
    await page.goto("/pay/status");
    await page.getByLabel("Council reference code", { exact: true }).fill(s.reference);
    await page.getByLabel("Student ID", { exact: true }).fill(studentId);
    await page.getByRole("button", { name: "Check status", exact: true }).click();
    const receiptLink = page.getByRole("link", { name: "View receipt", exact: true });
    await expect(receiptLink).toHaveAttribute("href", receiptPath);
    await receiptLink.click();
    await page.waitForURL(receiptPath);
    const unlockPrompt = page.getByText(
      "Enter the student ID used for this payment to see its receipt.",
      { exact: true },
    );
    await expect(unlockPrompt).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.getByLabel("Student ID", { exact: true })).toHaveValue("");
    await page.getByLabel("Student ID", { exact: true }).fill(studentId);
    await page.getByRole("button", { name: "Show receipt", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Council payment receipt" })).toBeFocused();
    await expect(unlockPrompt).toHaveCount(0);
    await expect(page.locator(".pay-receipt__word")).toHaveText("VALID");
    await expect(page.locator("article")).toContainText("PHT");
    await expect(page.locator("tfoot")).toContainText("Verified order value");
    await expect(page.locator("tfoot")).toContainText("₱100.00");
    await expect(page.locator("article")).not.toContainText(studentId);
    await expect(page.getByLabel("Student ID", { exact: true })).toHaveCount(0);
    expect(page.url()).not.toContain(studentId);
    await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
    if (info.project.name === "chromium") await shots(page, "public-receipt");
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("button", { name: "Show receipt", exact: true })).toBeHidden();
    await expect(page.locator(".pay-header")).toBeHidden();
    await page.emulateMedia({ media: "screen" });
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.reload();
      assertMasked(await page.content());
      await page.getByLabel("Student ID", { exact: true }).fill(studentId);
      const received = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/pay/receipt",
      );
      await page.getByRole("button", { name: "Show receipt", exact: true }).click();
      const response = await received;
      expect(response.headers()["cache-control"]).toContain("no-store");
      assertMasked(await response.text());
      await expect(page.locator("article")).toContainText("S***");
      assertMasked(await page.content());
    }
    await post(page, "/api/admin/payments", {
      action: "update",
      id: s.id,
      change: { version: 1, action: "refunded", reason: "Returned synthetic payment" },
    });
    await page.getByRole("button", { name: "Check another student ID", exact: true }).click();
    await expect(unlockPrompt).toBeVisible();
    await expect(page.getByLabel("Student ID", { exact: true })).toHaveValue("");
    await page.getByLabel("Student ID", { exact: true }).fill(studentId);
    const receivedRefund = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/pay/receipt",
    );
    await page.getByRole("button", { name: "Show receipt", exact: true }).click();
    const refund = await receivedRefund;
    const refundBody = await refund.json();
    expect(refundBody.receipt.verifiedAt).toBeNull();
    assertMasked(JSON.stringify(refundBody));
    await expect(page.locator(".pay-receipt__word")).toHaveText("NOT VALID");
    await expect(page.locator("tfoot")).toContainText("· NOT VALID");
    if (info.project.name === "chromium") await moneyShots(page, "public-receipt-refunded");
    await expect(page.getByRole("button", { name: "Print or save as PDF" })).toHaveCount(0);
    await page.getByRole("button", { name: "Check another student ID", exact: true }).click();
    await page.getByLabel("Student ID", { exact: true }).fill("WRONG");
    await page.getByRole("button", { name: "Show receipt", exact: true }).click();
    await expect(page.locator('.pay-error[role="alert"]')).toHaveText(
      "We couldn't find a receipt for that code and student ID. Check both and try again.",
    );
    await expect(page.getByLabel("Student ID", { exact: true })).toBeFocused();
    await page.goto(`/admin/payments/receipts/${s.id}`);
    await expect(page.locator(".pay-receipt__word")).toHaveText("NOT VALID");
    if (info.project.name === "chromium") await shots(page, "officer-receipt");
    await page.goto("/pay/status");
    assertMasked(await (await page.request.get("/pay/status")).text());
    await page.getByLabel("Council reference code", { exact: true }).fill(s.reference);
    await page.getByLabel("Student ID", { exact: true }).fill(studentId);
    const receivedStatus = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/pay/status",
    );
    await page.getByRole("button", { name: "Check status", exact: true }).click();
    assertMasked(await (await receivedStatus).text());
    await expect(page.getByRole("heading", { name: "Refund recorded" })).toBeVisible();
    await expect(page.getByLabel("Student ID", { exact: true })).toHaveValue("");
    assertMasked(await page.content());
  });
  test("Scenario: write-only SMTP settings, required email receipt, transport failure and retry", async ({
    page,
  }, info) => {
    await adminLogin(page);
    const password = "synthetic-e2e-smtp-password";
    const saved = await post(page, "/api/admin/settings/smtp", {
      action: "save",
      version: (await (await page.request.get("/api/admin/settings/smtp")).json()).version,
      host: "smtp.example.invalid",
      port: 465,
      security: "tls",
      username: "synthetic",
      password,
      fromName: "Synthetic council",
      fromAddress: "council@example.invalid",
      replyTo: "",
    });
    expect(saved.passwordSaved).toBe(true);
    expect(JSON.stringify(saved)).not.toContain(password);
    await page.goto("/admin/settings?tab=email");
    await expect(
      page.getByText("The password is stored securely and stays hidden", { exact: false }),
    ).toBeVisible();
    expect(await page.content()).not.toContain(password);
    if (info.project.name === "chromium") await shots(page, "smtp-settings");
    const tested = await paymentUiWrite(page, "/api/admin/settings/smtp", () =>
      page.getByRole("button", { name: "Send test email", exact: true }).click(),
    );
    expect(tested.ok(), await tested.text()).toBe(true);
    await expect(
      page.getByText(`Test email sent to ${process.env.LOCAL_AUTH_TEST_EMAIL}.`, { exact: false }),
    ).toBeVisible();
    const testMessages = (
      await post(page, "/api/admin/payments/upgrade", { action: "sandbox_mail" })
    ).messages.filter((message: { subject: string }) => message.subject === "FTE-SSC SMTP test");
    expect(testMessages.at(-1).to).toBe(process.env.LOCAL_AUTH_TEST_EMAIL);
    const testToOtherRecipient = () =>
      page.request.post("/api/admin/settings/smtp", {
        headers: { Origin: origin },
        data: { action: "test", version: saved.version, to: "victim@example.invalid" },
      });
    let blockedTest = await testToOtherRecipient();
    if (
      blockedTest.status() === 429 &&
      (await blockedTest.json()).error === "Too many changes. Wait a moment and try again."
    ) {
      // The shared officer budget can preempt the dedicated SMTP guard after
      // earlier suites. Respect its no-write rejection, then establish a fresh
      // successful test send before asserting the dedicated one-minute guard.
      await page.waitForTimeout(60_000);
      const freshTest = await post(page, "/api/admin/settings/smtp", {
        action: "test",
        version: saved.version,
      });
      expect(freshTest).toMatchObject({
        status: "sent",
        recipient: process.env.LOCAL_AUTH_TEST_EMAIL,
      });
      blockedTest = await testToOtherRecipient();
    }
    expect(blockedTest.status()).toBe(429);
    expect(await blockedTest.json()).toEqual({
      error: "Wait a minute before sending another test.",
    });
    const p = await collection(page, true);
    await page.goto(`/pay/${p.slug}`);
    await expect(page.getByRole("checkbox", { name: /Email me my receipt/ })).toHaveCount(0);
    const s = await pending(page, p.id, `EMAIL-${randomUUID()}`.slice(0, 40), true);
    await post(page, "/api/admin/payments/upgrade", { action: "sandbox_mail", fail: true });
    try {
      const response = await post(page, "/api/admin/payments", {
        action: "update",
        id: (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
          .submissions[0].id,
        change: { version: 1, action: "verified", historyChecked: true },
      });
      expect(response.submission.paymentStatus).toBe("verified");
      const submissionId = response.submission.id;
      await expect
        .poll(
          async () =>
            (
              await (
                await page.request.get(`/api/admin/payments/upgrade?submissionId=${submissionId}`)
              ).json()
            ).delivery?.status,
        )
        .toBe("failed");
      await post(page, "/api/admin/payments/upgrade", { action: "sandbox_mail", fail: false });
      await page.goto(`/admin/payments/receipts/${submissionId}`);
      await expect(page.locator(".admin-kit-card", { hasText: "Receipt email" })).toContainText(
        "Not sent:",
      );
      if (info.project.name === "chromium") await moneyShots(page, "receipt-email-failed");
      // After a pre-write rate limit, confirm the existing failed receipt
      // with the read-only status check before the helper's one allowed retry.
      const receiptCard = page.locator(".admin-kit-card", { hasText: "Receipt email" });
      let firstAttempt = true;
      const retried = await paymentUiWrite(page, "/api/admin/payments/upgrade", async () => {
        if (!firstAttempt) {
          await receiptCard.getByRole("button", { name: "Check email status again" }).click();
          await expect(receiptCard).toContainText("Not sent:");
        }
        firstAttempt = false;
        await receiptCard.getByRole("button", { name: "Retry sending", exact: true }).click();
      });
      expect(retried.ok(), await retried.text()).toBe(true);
      await expect(page.locator(".admin-kit-card", { hasText: "Receipt email" })).toContainText(
        "Sent to",
      );
      if (info.project.name === "chromium") await moneyShots(page, "receipt-email-sent");
      const messages = (
        await post(page, "/api/admin/payments/upgrade", { action: "sandbox_mail" })
      ).messages.filter((m: { text: string }) => m.text.includes(s.reference));
      expect(messages).toHaveLength(1);
      expect(messages[0].text).toContain(`/pay/receipt/${s.reference}`);
      expect(messages[0].text).not.toContain("proof");

      // Recover a fictional status outage at both widths without sending a new receipt.
      const previousViewport = page.viewportSize();
      const receiptRoute = "**/api/admin/payments/upgrade**";
      for (const width of [1440, 390]) {
        await test.step(`Receipt status retry is read-only at ${width}px`, async () => {
          let statusReads = 0;
          let allowStatusRecovery = false;
          let attemptedSends = 0;
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.route(receiptRoute, async (route) => {
            const request = route.request();
            if (request.method() === "POST") {
              attemptedSends++;
              await route.abort();
              return;
            }
            const url = new URL(request.url());
            if (
              request.method() === "GET" &&
              url.searchParams.get("submissionId") === submissionId
            ) {
              statusReads++;
              if (!allowStatusRecovery) {
                await route.fulfill({ status: 503, json: { error: "Fictional status outage" } });
                return;
              }
            }
            await route.continue();
          });
          try {
            await page.reload();
            await expect(receiptCard).toContainText("Email status unavailable");
            const statusRetry = receiptCard.getByRole("button", {
              name: "Check email status again",
            });
            await expect(receiptCard.getByRole("button")).toHaveCount(1);
            // The receipt sheet and email card each read this endpoint on mount.
            await expect.poll(() => statusReads).toBeGreaterThanOrEqual(2);
            const readsBeforeRetry = statusReads;
            allowStatusRecovery = true;
            await statusRetry.focus();
            await page.keyboard.press("Enter");
            const status = receiptCard.getByRole("status");
            await expect(status).toContainText("Sent to");
            await expect(status).toBeFocused();
            expect(statusReads - readsBeforeRetry).toBe(1);
            expect(attemptedSends).toBe(0);
            const list = await page.request.get(`/api/admin/payments?payableId=${p.id}`);
            expect(list.ok()).toBe(true);
            expect((await list.json()).submissions).toEqual(
              expect.arrayContaining([
                expect.objectContaining({ id: submissionId, paymentStatus: "verified" }),
              ]),
            );
          } finally {
            await page.unroute(receiptRoute);
            if (previousViewport) await page.setViewportSize(previousViewport);
          }
        });
      }

      // Present otherwise transient setup/sending states without changing transport or credentials.
      for (const state of ["off", "key_missing", "sending"]) {
        const endpoint = `**/api/admin/payments/upgrade?submissionId=${submissionId}`;
        await page.route(endpoint, async (route) => {
          const response = await route.fetch();
          const data = await response.json();
          data.emailSetup = state === "sending" ? "ready" : state;
          data.delivery =
            state === "sending"
              ? { status: "sending", reason: "", at: new Date().toISOString(), attempt: "sample" }
              : null;
          await route.fulfill({ response, json: data });
        });
        await page.reload();
        const card = page.locator(".admin-kit-card", { hasText: "Receipt email" });
        await expect(card).toContainText(state === "sending" ? "Sending…" : "Email is off");
        if (state === "sending") {
          await expect(card).toContainText("Delivery is not confirmed yet.");
          await expect(card.getByRole("button")).toHaveCount(1);
          await expect(card.getByRole("button", { name: "Check email status" })).toBeEnabled();
        } else {
          await expect(card.getByRole("button")).toHaveCount(0);
          await expect(card.getByRole("link", { name: "Open email settings" })).toBeVisible();
        }
        if (info.project.name === "chromium") await moneyShots(page, `receipt-email-${state}`);
        await page.unroute(endpoint);
      }
    } finally {
      await post(page, "/api/admin/payments/upgrade", { action: "sandbox_mail", fail: false });
    }
  });
});
