import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { moneyShots } from "./helpers/payment-money-shots";
import { randomUUID } from "node:crypto";
import { afterPaymentRateLimit, paymentUiWrite } from "./helpers/payments-rate-limit";
import { syntheticPdf } from "./helpers/pdf-preview-harness";

test.setTimeout(120_000);

test("Scenario: required email sends a masked confirmation without an email checkbox and the PDF proof downloads intact", async ({
  page,
}, info) => {
  await adminLogin(page);
  const base = (await (await page.request.get("/api/admin/payments")).json()).payables.find(
    (p: { slug: string }) => p.slug === "org-shirt",
  );
  const created = await afterPaymentRateLimit(page, () =>
    page.request.post("/api/admin/payments", {
      headers: { Origin: "http://localhost:3002" },
      data: {
        action: "save_payable",
        payable: {
          ...base,
          id: "",
          version: 0,
          slug: `email-${randomUUID()}`,
          identityFields: [...base.identityFields, { key: "email", required: true }],
        },
      },
    }),
  );
  expect(created.ok(), await created.text()).toBe(true);
  const { payable } = await created.json();
  await page.goto(`/pay/${payable.slug}`);
  for (const [label, value] of [
    ["Student ID *", `MAIL-${randomUUID().slice(0, 8)}`],
    ["Full name *", "Synthetic Email Payer"],
    ["Program / course *", "BSIT"],
    ["Year level *", "3"],
    ["GCash reference no.", randomUUID()],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  const pdf = syntheticPdf();
  await page.getByLabel(/Screenshot of your receipt/).setInputFiles({
    name: "submitted.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
  await expect(page.locator('input[type="checkbox"][name="receiptEmailConsent"]')).toHaveCount(0);
  const email = page.getByRole("textbox", { name: /^Email \*/ });
  await page.getByRole("button", { name: "Submit payment", exact: true }).click();
  await expect(email).toBeFocused();
  await expect(page.locator("#pay-field-error")).toHaveRole("alert");
  await expect(email.locator("xpath=ancestor::label").locator("#pay-field-error")).toBeVisible();
  await expect(email).toHaveAttribute("aria-describedby", /pay-field-error/);
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAttribute("required", "");
  await email.fill("juan@example.invalid");
  await paymentUiWrite(page, "/api/pay/submit", () =>
    page.getByRole("button", { name: "Submit payment", exact: true }).click(),
  );
  await expect(page.getByText(/We'll email your receipt to j•••@example.invalid/)).toBeVisible();
  if (info.project.name === "chromium") await moneyShots(page, "required-email-confirmation");
  await page.goto(`/admin/payments/${payable.id}`);
  await page.getByRole("button", { name: "Review pending", exact: true }).click();
  const link = page.getByRole("link", { name: "Download private proof", exact: true });
  await expect(link).toBeVisible();
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toBe("application/pdf");
  expect(await response.body()).toEqual(pdf);
  const download = page.waitForEvent("download");
  await link.click();
  expect((await download).suggestedFilename()).toBe("payment-proof.pdf");
});

test("Scenario: remittances use pesos, append corrections and remain available after close", async ({
  page,
}, info) => {
  await adminLogin(page);
  const base = (await (await page.request.get("/api/admin/payments")).json()).payables[0];
  const saved = await afterPaymentRateLimit(page, () =>
    page.request.post("/api/admin/payments", {
      headers: { Origin: "http://localhost:3002" },
      data: {
        action: "save_payable",
        payable: {
          ...base,
          id: "",
          version: 0,
          slug: `money-${randomUUID()}`,
          title: "Money finish collection",
        },
      },
    }),
  );
  expect(saved.ok(), await saved.text()).toBe(true);
  const { payable } = await saved.json();
  await page.goto(`/admin/payments/${payable.id}?tab=closeout`);
  await page.getByRole("button", { name: "Close out collection…", exact: true }).click();
  const close = page.getByRole("dialog", {
    name: "Close out Money finish collection?",
    exact: true,
  });
  await expect(close).toContainText(
    "No remittance records yet. You can still close out, but add a reason.",
  );
  if (info.project.name === "chromium") await moneyShots(page, "zero-remittance-close");
  await close.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add remittance", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add remittance record", exact: true });
  await add.getByLabel("Turned over by", { exact: false }).fill("Synthetic treasurer");
  await add.getByLabel("Received by", { exact: false }).fill("Synthetic council");
  await add.getByLabel("Amount", { exact: false }).fill("450.50");
  await add.getByLabel("Date and time", { exact: false }).fill("2026-10-01T08:00");
  await expect(add.getByLabel("Reference or notes", { exact: false })).not.toHaveAttribute(
    "required",
    "",
  );
  if (info.project.name === "chromium") await moneyShots(page, "remittance-add-pesos");
  await add.getByRole("button", { name: "Cancel", exact: true }).click();
  const discard = page.getByRole("dialog", { name: "Discard unsaved changes?", exact: true });
  await expect(discard).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  if (info.project.name === "chromium") await moneyShots(page, "remittance-discard");
  await discard.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(add.getByLabel("Amount", { exact: false })).toHaveValue("450.50");
  await paymentUiWrite(page, "/api/admin/payments/upgrade", () =>
    add.getByRole("button", { name: "Save record", exact: true }).click(),
  );
  await expect(add).toHaveCount(0);
  const opener = page
    .getByRole("button", { name: /Open remittance of ₱450.50/ })
    .filter({ visible: true })
    .first();
  await expect(opener).toBeFocused();
  await opener.click();
  await page.getByRole("button", { name: "Correct record…", exact: true }).click();
  const correction = page.getByRole("dialog", { name: "Correct this record", exact: true });
  // Wait for the outgoing dialog's native close event before editing the correction.
  await expect(page.getByRole("dialog", { name: "Remittance record", exact: true })).toBeHidden();
  await expect(correction).toBeVisible();
  await correction.getByLabel("Corrected amount", { exact: false }).fill("45.50");
  await correction.getByLabel("Reason", { exact: false }).fill("Correct a decimal entry error");
  if (info.project.name === "chromium") await moneyShots(page, "remittance-correction");
  await paymentUiWrite(page, "/api/admin/payments/upgrade", () =>
    correction.getByRole("button", { name: "Save correction", exact: true }).click(),
  );
  await expect(correction).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Remittance record", exact: true })).toContainText(
    "Originally recorded",
  );
  await page
    .getByRole("dialog", { name: "Remittance record", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page.getByRole("button", { name: "Close out collection…", exact: true }).click();
  await close
    .getByLabel("Reason", { exact: false })
    .fill("Collection complete with variance explained");
  await expect(close).toContainText("Difference -₱45.50");
  if (info.project.name === "chromium") await moneyShots(page, "close-variance");
  await paymentUiWrite(page, "/api/admin/payments/upgrade", () =>
    close.getByRole("button", { name: "Close out collection", exact: true }).click(),
  );
  await expect(page.locator(".pay-admin-note--locked")).toContainText("by");
  await expect(page.locator(".pay-admin-note--locked")).toBeFocused();
  await expect(page.getByRole("button", { name: "Add remittance", exact: true })).toBeVisible();
  if (info.project.name === "chromium") await moneyShots(page, "closed-collection");
  const result = await (
    await page.request.get(`/api/admin/payments/upgrade?payableId=${payable.id}`)
  ).json();
  expect(result.remittances).toHaveLength(1);
  expect(result.remittances[0].amountCents).toBe(45050);
  expect(result.remittanceCorrections).toHaveLength(1);
  expect(result.remittanceCorrections[0].amountCents).toBe(4550);
  expect(result).toMatchObject({ remittedCents: 4550, verifiedCents: 0, varianceCents: -4550 });
});

test("Scenario: SMTP settings explain unavailable encryption and empty test settings", async ({
  page,
}, info) => {
  await adminLogin(page);
  let encryptionAvailable = false;
  await page.route("**/api/admin/settings/smtp", (route) =>
    route.fulfill({
      json: {
        source: "database",
        version: 1,
        passwordSaved: true,
        encryptionAvailable,
        config: {},
      },
    }),
  );
  await page.goto("/admin/settings?tab=email");
  await expect(page.getByRole("alert").filter({ hasText: "secure storage" })).toContainText(
    "enable secure storage for email settings",
  );
  await expect(
    page.getByRole("button", { name: "Save email settings", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send test email", exact: true })).toBeDisabled();
  await expect(
    page.getByText(
      "Testing is unavailable until the site administrator configures server encryption.",
    ),
  ).toBeVisible();
  if (info.project.name === "chromium") await moneyShots(page, "smtp-key-missing");
  encryptionAvailable = true;
  await page.unroute("**/api/admin/settings/smtp");
  await page.route("**/api/admin/settings/smtp", (route) =>
    route.fulfill({
      json: {
        source: "empty",
        version: 0,
        passwordSaved: false,
        encryptionAvailable,
        config: null,
      },
    }),
  );
  await page.reload();
  await expect(
    page.getByText("Save a mail server and password before sending a test email."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Send test email", exact: true })).toBeDisabled();
  if (info.project.name === "chromium") await moneyShots(page, "smtp-empty");
});

test("Scenario: payment toolbar actions align and have a visible gap", async ({ page }, info) => {
  await adminLogin(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/admin/payments/54b8845d-dd8b-47f6-ae1c-3835c4855aec");
  const actions = page.locator(".adm-page-toolbar__inline-actions");
  await expect(actions).toBeVisible();
  const boxes = await actions.locator(":scope > *").evaluateAll((elements) =>
    elements.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, right: r.right, left: r.left, height: r.height };
    }),
  );
  expect(boxes.length).toBeGreaterThan(1);
  for (let i = 1; i < boxes.length; i++) {
    expect(
      Math.abs(boxes[i].top + boxes[i].height / 2 - boxes[0].top - boxes[0].height / 2),
    ).toBeLessThanOrEqual(1);
    expect(boxes[i].left - boxes[i - 1].right).toBeGreaterThanOrEqual(7);
  }
  if (info.project.name === "chromium") await moneyShots(page, "submissions-toolbar");
});
