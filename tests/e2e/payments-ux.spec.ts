import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import qrcode from "qrcode-generator";
import { moneyShots } from "./helpers/payment-money-shots";
import { adminLogin } from "./helpers/admin-login.mjs";
import { afterPaymentRateLimit, paymentUiWrite } from "./helpers/payments-rate-limit";

const ORIGIN = "http://localhost:3002";
const shirtId = "54b8845d-dd8b-47f6-ae1c-3835c4855aec";
const proof = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6C4sAAAAASUVORK5CYII=",
  "base64",
);
const student = () => `UX-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

test("Scenario: an over-limit PDF is rejected before upload with the current proof limit", async ({
  page,
}) => {
  await page.goto("/pay/org-shirt");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await expect(page.getByLabel("Screenshot of your receipt", { exact: true })).toBeVisible();
  await page.getByLabel(/Screenshot of your receipt/).setInputFiles({
    name: "synthetic-large.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.alloc(25 * 1024 * 1024 + 1),
  });
  await expect(
    page.getByText("This file is over 25 MB. Choose a smaller screenshot or PDF.", { exact: true }),
  ).toBeVisible();
});

async function adminAction(page: Page, value: unknown) {
  const response = await afterPaymentRateLimit(page, () =>
    page.request.post("/api/admin/payments", {
      headers: { Origin: ORIGIN },
      data: value,
    }),
  );
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
async function newCollection(page: Page, patch: Record<string, unknown> = {}) {
  const data = await (await page.request.get("/api/admin/payments")).json();
  const base = data.payables.find((p: { id: string }) => p.id === shirtId);
  return (
    await adminAction(page, {
      action: "save_payable",
      payable: {
        ...base,
        id: "",
        version: 0,
        title: "UX synthetic collection",
        slug: `ux-${randomUUID()}`,
        ...patch,
      },
    })
  ).payable;
}
async function shots(page: Page, name: string) {
  await moneyShots(page, name);
}

test("Scenario: given published payment methods, when students review a payable, then transfer details follow their selection", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await adminLogin(page);
  const qr = "/api/sandbox/admin-media/payments/00000000-0000-4000-8000-000000000000.png";
  const bankQr = "/api/sandbox/admin-media/payments/00000000-0000-4000-8000-000000000001.png";
  const syntheticQr = qrcode(0, "M");
  syntheticQr.addData("FTE SSC synthetic payment QR");
  syntheticQr.make();
  await page.route(`**${qr}`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: syntheticQr.createSvgTag({ cellSize: 6, margin: 12 }),
    }),
  );
  const syntheticBankQr = qrcode(0, "M");
  syntheticBankQr.addData("FTE SSC synthetic bank QR");
  syntheticBankQr.make();
  await page.route(`**${bankQr}`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: syntheticBankQr.createSvgTag({ cellSize: 6, margin: 12 }),
    }),
  );
  const payable = await newCollection(page, {
    title: "Synthetic public payment",
    methods: [
      {
        id: "gcash",
        kind: "gcash",
        label: "GCash",
        accountName: "Synthetic Council Treasurer",
        accountNumber: "09000000000",
        instructions: "",
        qrUrl: qr,
      },
      {
        id: "bank",
        kind: "bank",
        label: "Synthetic Test Bank",
        accountName: "Synthetic Council Treasurer",
        accountNumber: "1234567890",
        instructions: "",
        qrUrl: bankQr,
      },
      {
        id: "maya",
        kind: "maya",
        label: "Maya",
        accountName: "Synthetic Council Treasurer",
        accountNumber: "09110000000",
        instructions: "",
        qrUrl: "",
      },
    ],
  });
  await page.route("**/api/pay/status", (route) =>
    route.fulfill({
      json: {
        submission: {
          reference: "PAY-AAAA-BBBB",
          payableTitle: "Synthetic public payment",
          name: "S***",
          studentId: "S***",
          paymentStatus: "Verified",
          fulfilmentStatus: null,
          totalCents: 45000,
          councilContact: "Synthetic council",
        },
      },
    }),
  );
  const screenshot = async (state: string, width: number, theme: string, fullPage = true) => {
    if (process.env.FTE_PAYMENT_UX_SHOTS)
      await page.screenshot({
        path: join(process.env.FTE_PAYMENT_UX_SHOTS, `${state}-${width}-${theme}.png`),
        fullPage,
        animations: "disabled",
      });
  };
  const themePage = async (theme: string) => {
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
      await page.getByRole("button", { name: `Switch to ${theme} theme`, exact: true }).click();
    }
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.evaluate(() => document.fonts.ready);
  };
  for (const width of [393, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const theme of ["light", "dark"]) {
      await page.goto("/pay");
      await themePage(theme);
      const card = page.locator(`a[href="/pay/${payable.slug}"]`);
      await expect(card).toHaveCount(1);
      await expect(card).toHaveAccessibleName(payable.title);
      expect(
        (await page.getByRole("link", { name: /Already submitted/ }).boundingBox())!.height,
      ).toBeGreaterThanOrEqual(44);
      await screenshot("pay-index", width, theme);
      await card.click();
      await page.waitForURL(`/pay/${payable.slug}`);
      await page.evaluate(
        (slug) => sessionStorage.removeItem(`fte-pay-draft:${slug}`),
        payable.slug,
      );
      await page.reload();
      await themePage(theme);
      await expect(page.getByLabel(/^Student ID/)).toBeVisible();
      const first = (await page.getByLabel(/^Student ID/).boundingBox())!;
      const header = (await page.locator(".pay-payable-header").boundingBox())!;
      expect(first.y).toBeGreaterThan(header.y + header.height);
      expect(first.y + first.height).toBeLessThanOrEqual(800);
      await expect(page.locator("#feedback")).toBeHidden();
      await expect(
        page.locator("footer").getByRole("button", { name: "Suggestions & feedback" }),
      ).toBeVisible();
      await expect(page.locator('input[name="paid"]:not([type="hidden"])')).toHaveCount(0);
      const amount = page.locator("#pay-paid-display");
      await expect(amount).toHaveText("₱450.00");
      await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("450.00");
      await expect(page.locator("#pay-paid-help")).toHaveCount(0);
      const disclosure = page.locator(".public-privacy__details");
      await expect(disclosure).toHaveJSProperty("open", false);
      const summary = disclosure.locator("summary");
      expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(summary.locator("svg")).toBeVisible();
      await expect(
        page.getByRole("checkbox", { name: "I agree to the privacy notice above." }),
      ).toHaveAttribute("aria-describedby", "pay-privacy-description");
      await screenshot("pay-empty", width, theme);
      const group = page.getByRole("radiogroup", { name: "Payment method" });
      await expect(group.getByRole("radio", { name: "GCash", exact: true })).toBeChecked();
      const payTo = page.locator(".pay-to");
      const reveal = page.getByRole("button", { name: "Check receiving account", exact: true });
      await expect(payTo).toHaveCount(0);
      await reveal.click();
      await expect(payTo.locator("dt")).toHaveText([
        "Amount to send",
        "Account name",
        "GCash number",
      ]);
      await expect(payTo.getByText("0900 000 0000", { exact: true })).toBeVisible();
      expect(
        Number.parseFloat(
          await payTo.locator(".pay-to-number").evaluate((el) => getComputedStyle(el).fontSize),
        ),
      ).toBeGreaterThanOrEqual(17);
      const qrDisclosure = page.locator(".pay-qr-disclosure");
      await expect(qrDisclosure.getByRole("button", { name: "Show QR code" })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      await expect(qrDisclosure.locator("img")).toHaveCount(0);
      await payTo.scrollIntoViewIfNeeded();
      await screenshot("pay-gcash-viewport", width, theme, false);
      const amountRow = payTo.locator(":scope > div").filter({ hasText: "Amount to send" });
      await amountRow.getByRole("button", { name: /Copy amount/ }).click();
      await expect(amountRow.getByRole("status")).toHaveText("Copied ✓");
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("450.00");
      if (width === 393 && theme === "light")
        await expect(amountRow.getByRole("status")).toHaveCount(0, { timeout: 2_500 });
      const numberRow = payTo.locator(":scope > div").filter({ hasText: "GCash number" });
      await numberRow.getByRole("button", { name: /Copy number/ }).click();
      await expect(numberRow.getByRole("status")).toHaveText("Copied ✓");
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe("09000000000");
      await group.getByRole("radio", { name: "Synthetic Test Bank" }).check();
      await expect(payTo).toHaveCount(0);
      await reveal.click();
      await expect(payTo).toBeVisible();
      await expect(payTo.getByRole("status")).toHaveCount(0);
      await expect(payTo.locator("dt")).toHaveText([
        "Amount to send",
        "Account name",
        "Account number",
        "Bank",
      ]);
      await expect(payTo.locator(".pay-to-number")).toHaveText("12 3456 7890");
      await expect(payTo.getByText("Synthetic Test Bank", { exact: true })).toBeVisible();
      const transfer = page.locator(".pay-transfer");
      await expect(transfer).not.toContainText("GCash");
      await expect(transfer).not.toContainText("0900 000 0000");
      await expect(qrDisclosure.getByRole("button", { name: "Show QR code" })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      await expect(qrDisclosure.locator("img")).toHaveCount(0);
      await qrDisclosure.getByRole("button", { name: "Show QR code" }).click();
      const bankQrImg = qrDisclosure.locator("img");
      await expect(bankQrImg).toBeVisible();
      await expect(bankQrImg).toHaveAttribute("src", bankQr);
      await expect(bankQrImg).toHaveAttribute(
        "alt",
        "Payment QR code for Synthetic Council Treasurer",
      );
      await expect(qrDisclosure.getByText("Scan with your bank app")).toBeVisible();
      const reference = page.getByLabel("Bank transaction / reference no.", { exact: true });
      await expect(reference).toBeVisible();
      if (width >= 768) {
        expect((await reference.boundingBox())!.y).toBe((await amount.boundingBox())!.y);
        expect((await reference.boundingBox())!.height).toBe((await amount.boundingBox())!.height);
      }
      await payTo.scrollIntoViewIfNeeded();
      await screenshot("pay-bank-viewport", width, theme, false);
      const bankNumberRow = payTo.locator(":scope > div").filter({ hasText: "Account number" });
      await bankNumberRow
        .getByRole("button", { name: "Copy number 1234567890", exact: true })
        .click();
      await expect(bankNumberRow.getByRole("status")).toHaveText("Copied ✓");
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe("1234567890");
      await group.getByRole("radio", { name: "Maya", exact: true }).check();
      await expect(payTo).toHaveCount(0);
      await reveal.click();
      await expect(payTo.locator("dt")).toHaveText([
        "Amount to send",
        "Account name",
        "Maya number",
      ]);
      await expect(payTo.locator(".pay-to-number")).toHaveText("0911 000 0000");
      const mayaNumberRow = payTo.locator(":scope > div").filter({ hasText: "Maya number" });
      await mayaNumberRow
        .getByRole("button", { name: "Copy number 09110000000", exact: true })
        .click();
      await expect(mayaNumberRow.getByRole("status")).toHaveText("Copied ✓");
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe("09110000000");
      await expect(qrDisclosure).toHaveCount(0);
      await expect(page.getByLabel("Maya reference no.", { exact: true })).toBeVisible();
      await expect(transfer).not.toContainText("GCash");
      await expect(transfer).not.toContainText("0900 000 0000");
      await expect(transfer).not.toContainText("12 3456 7890");
      await page.goto("/pay/receipt/PAY-AAAAAA-BBBBBB-CCCCCC-DDDDDD");
      await themePage(theme);
      await expect(page.getByLabel("Student ID", { exact: true })).toHaveValue("");
      await screenshot("pay-receipt-legacy-format", width, theme);
      await page.goto("/pay/status");
      await themePage(theme);
      await page.getByLabel("Council reference code", { exact: true }).fill("PAY-AAAA-BBBB");
      await page.getByLabel("Student ID", { exact: true }).fill("SYNTHETIC");
      await page.getByRole("button", { name: "Check status", exact: true }).click();
      await expect(page.getByRole("link", { name: "View receipt" })).toHaveAttribute(
        "href",
        "/pay/receipt/PAY-AAAA-BBBB",
      );
      await screenshot("pay-status-verified", width, theme);
    }
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/pay/${payable.slug}`);
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await expect(page.getByLabel(/^Student ID/)).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const feedback = page.locator("footer").getByRole("button", { name: "Suggestions & feedback" });
  await feedback.click();
  await expect(page.getByRole("dialog", { name: "Suggestions & feedback" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(feedback).toBeFocused();
});

test("Scenario: given an active reservation and an upcoming collection, then stock and opening times guide payment", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await adminLogin(page);
  const base = (await (await page.request.get("/api/admin/payments")).json()).payables.find(
    (p: { id: string }) => p.id === shirtId,
  );
  const p = await newCollection(page, {
    variants: base.variants.map((variant: { id: string }) => ({
      ...variant,
      stock: variant.id === "S-Polo" ? 2 : 100,
    })),
  });
  const response = await afterPaymentRateLimit(page, () =>
    page.request.post("/api/pay/submit", {
      headers: { Origin: ORIGIN },
      multipart: {
        details: JSON.stringify({
          payableId: p.id,
          payableVersion: p.version,
          identity: {
            studentId: student(),
            name: "Synthetic Reservation",
            program: "BSIT",
            year: "3",
            section: "A",
          },
          lines: [{ variantId: "S-Polo", quantity: 1 }],
          methodId: "gcash",
          paidCents: 45000,
          transactionReference: randomUUID(),
          consent: true,
        }),
        proof: { name: "proof.png", mimeType: "image/png", buffer: proof },
      },
    }),
  );
  expect(response.status()).toBe(201);
  await page.goto(`/pay/${p.slug}`);
  const quantity = page.getByLabel("Quantity", { exact: true });
  await expect(quantity).toHaveAttribute("max", "1");
  await expect(page.locator("#pay-stock")).toHaveText("1 left");
  await quantity.fill("2");
  const error = page.locator("#pay-quantity-error");
  await expect(error).toBeFocused();
  await expect(error).toContainText("Only 1 left");
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await expect(quantity).toHaveAttribute("aria-describedby", /pay-quantity-error/);
  expect(await quantity.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(
    await error.evaluate((el) => getComputedStyle(el).color),
  );
  await expect(page.locator(".pay-to, .pay-reveal")).toHaveCount(0);
  await quantity.fill("1");
  await expect(error).toHaveCount(0);
  await page.getByRole("button", { name: "Check receiving account", exact: true }).click();
  await expect(page.locator(".pay-to")).toBeVisible();
  const upcoming = await newCollection(page, { opensAt: "2099-01-01T00:00:00Z" });
  await page.goto(`/pay/${upcoming.slug}`);
  await expect(page.locator(".pay-status-chip")).toHaveText("Opens Jan 1, 2099, 8:00 AM PHT");
  await expect(page.getByRole("heading", { name: "Submissions are not open yet" })).toBeVisible();
  const closed = await newCollection(page, { status: "closed" });
  await page.goto(`/pay/${closed.slug}`);
  await expect(page.locator(".pay-status-chip")).toHaveText("Closed");
  await expect(page.getByRole("heading", { name: "Submissions are closed" })).toBeVisible();
});

for (const { reference, studentId, message } of [
  { reference: " ", studentId: "SYNTHETIC", message: "Enter your council PAY code." },
  { reference: "PAY-AAAA-BBBB", studentId: " ", message: "Enter your student ID." },
  { reference: "", studentId: "", message: "Enter your council PAY code and student ID." },
]) {
  test(`Payment lookup marks only missing fields: ${message}`, async ({ page }) => {
    await page.goto("/pay/status");
    let requests = 0;
    await page.route("**/api/pay/status", (route) => {
      requests++;
      return route.abort();
    });
    const code = page.getByLabel("Council reference code", { exact: true });
    const id = page.getByLabel("Student ID", { exact: true });
    await code.fill(reference);
    await id.fill(studentId);
    await page.getByRole("button", { name: "Check status", exact: true }).click();
    const error = page.getByRole("alert").filter({ hasText: message });
    await expect(error).toHaveCount(1);
    await expect(error).toBeFocused();
    if (reference.trim()) {
      await expect(code).not.toHaveAttribute("aria-invalid");
      await expect(code).toHaveAttribute("aria-describedby", "pay-lookup-help");
    } else {
      await expect(code).toHaveAttribute("aria-invalid", "true");
      await expect(code).toHaveAttribute("aria-describedby", "pay-lookup-help pay-lookup-error");
    }
    if (studentId.trim()) {
      await expect(id).not.toHaveAttribute("aria-invalid");
      await expect(id).not.toHaveAttribute("aria-describedby");
    } else {
      await expect(id).toHaveAttribute("aria-invalid", "true");
      await expect(id).toHaveAttribute("aria-describedby", "pay-lookup-error");
    }
    expect(requests).toBe(0);
  });
}

const lookupFailures = [
  { status: 0, message: "We couldn't reach the server. Check your connection and try again." },
  { status: 429, message: "Too many tries. Wait a minute, then try again." },
  { status: 503, message: "Payment status is unavailable right now. Try again in a moment." },
  { status: 200, message: "Payment status is unavailable right now. Try again in a moment." },
  {
    status: 404,
    message: "We couldn't find that payment. Check the PAY code and student ID and try again.",
  },
];

for (const { status, message } of lookupFailures) {
  test(`Payment lookup keeps both fields neutral and preserves input after response ${status}`, async ({
    page,
  }) => {
    await page.goto("/pay/status");
    await page.route("**/api/pay/status", (route) =>
      status ? route.fulfill({ status, json: { submission: null } }) : route.abort("failed"),
    );
    const code = page.getByLabel("Council reference code", { exact: true });
    const id = page.getByLabel("Student ID", { exact: true });
    const submit = page.getByRole("button", { name: "Check status", exact: true });
    await code.fill("PAY-AAAA-BBBB");
    await id.fill("SYNTHETIC");
    await submit.click();
    const error = page.getByRole("alert").filter({ hasText: message });
    await expect(error).toHaveCount(1);
    await expect(error).toBeFocused();
    await expect(code).toHaveValue("PAY-AAAA-BBBB");
    await expect(id).toHaveValue("SYNTHETIC");
    await expect(code).not.toHaveAttribute("aria-invalid");
    await expect(id).not.toHaveAttribute("aria-invalid");
    await expect(code).toHaveAttribute("aria-describedby", "pay-lookup-help");
    await expect(id).not.toHaveAttribute("aria-describedby");
    await expect(page.getByRole("link", { name: "View receipt" })).toHaveCount(0);
    await expect(submit).toBeEnabled();
    await page.keyboard.press("Tab");
    await expect(submit).toBeFocused();
  });
}

test("Payment lookup retries with the same details and clears the ID after success", async ({
  page,
}) => {
  const requests: unknown[] = [];
  await page.route("**/api/pay/status", async (route) => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.abort("failed");
    await route.fulfill({
      json: {
        submission: {
          reference: "PAY-AAAA-BBBB",
          payableTitle: "Synthetic public payment",
          name: "S***",
          studentId: "S***",
          paymentStatus: "Verified",
          fulfilmentStatus: null,
          totalCents: 45000,
          councilContact: "Synthetic council",
        },
      },
    });
  });
  await page.goto("/pay/status");
  const code = page.getByLabel("Council reference code", { exact: true });
  const id = page.getByLabel("Student ID", { exact: true });
  const submit = page.getByRole("button", { name: "Check status", exact: true });
  await code.fill("PAY-AAAA-BBBB");
  await id.fill("SYNTHETIC");
  await submit.focus();
  await page.keyboard.press("Enter");
  const form = page.locator("form").filter({ has: code });
  const alert = form.getByRole("alert");
  await expect(alert).toHaveCount(1);
  await expect(alert).toHaveText(
    "We couldn't reach the server. Check your connection and try again.",
  );
  await expect(alert).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(id).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Payment verified" })).toBeFocused();
  await expect(alert).toHaveCount(0);
  const result = page.getByRole("region", { name: "Payment status" });
  const clearance = result.getByText(/That does not confirm clearance\./);
  await expect(clearance).toBeVisible();
  const visibleResultText = await result.innerText();
  expect(visibleResultText.match(/That does not confirm clearance\./g)).toHaveLength(1);
  await expect(id).toHaveValue("");
  await expect(page.getByRole("link", { name: "View receipt" })).toHaveAttribute(
    "href",
    "/pay/receipt/PAY-AAAA-BBBB",
  );
  expect(requests).toEqual(
    Array.from({ length: 2 }, () => ({
      reference: "PAY-AAAA-BBBB",
      studentId: "SYNTHETIC",
      website: "",
    })),
  );
});

for (const scenario of [
  { status: "Verified", plan: "full", heading: "Payment verified" },
  { status: "Verified", plan: "half", heading: "Payment verified" },
  { status: "Pending verification", plan: "full", heading: "Waiting for an officer to check" },
  { status: "Rejected", plan: "full", heading: "Submission rejected" },
  { status: "Cancelled", plan: "full", heading: "Submission cancelled" },
  { status: "Refunded", plan: "full", heading: "Refund recorded" },
]) {
  test(`Payment clearance: ${scenario.status} (${scenario.plan}) contact guidance`, async ({
    page,
  }) => {
    await page.route("**/api/pay/status", (route) =>
      route.fulfill({
        json: {
          submission: {
            reference: "PAY-AAAA-BBBB",
            payableTitle: "Synthetic public payment",
            name: "S***",
            studentId: "S***",
            paymentStatus: scenario.status,
            paymentPlan: scenario.plan,
            fulfilmentStatus: null,
            totalCents: 45000,
            fullTotalCents: scenario.plan === "half" ? 90000 : 45000,
            councilContact: "Synthetic council",
          },
        },
      }),
    );
    await page.goto("/pay/status");
    await page.getByLabel("Council reference code", { exact: true }).fill("PAY-AAAA-BBBB");
    await page.getByLabel("Student ID", { exact: true }).fill("SYNTHETIC");
    await page.getByRole("button", { name: "Check status", exact: true }).press("Enter");
    const result = page.getByRole("region", { name: "Payment status" });
    await expect(result).toBeVisible();
    await expect(result.getByRole("heading", { name: scenario.heading })).toBeFocused();
    const contact = result.getByRole("link", {
      name:
        scenario.plan === "half"
          ? "Contact the council about your balance"
          : "Contact the council about clearance",
    });
    const receipt = result.getByRole("link", { name: "View receipt" });
    if (scenario.status !== "Verified") {
      await expect(contact).toHaveCount(0);
      await expect(receipt).toHaveCount(0);
      return;
    }
    await expect(result.getByText(/That does not confirm clearance\./)).toBeVisible();
    await expect(contact).toHaveAttribute("href", "/contact");
    await expect(receipt).toHaveAttribute("href", "/pay/receipt/PAY-AAAA-BBBB");
    await page.keyboard.press("Tab");
    await expect(contact).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(receipt).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(contact).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Contact", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "View the council" })).toHaveAttribute(
      "href",
      "/#officers",
    );
    expect(new URL(page.url()).search).toBe("");
  });
}

test("Scenario: given an unresponsive upload, a 60-second deadline keeps the draft and recovery key for retry", async ({
  page,
}) => {
  test.setTimeout(95_000);
  await page.goto("/pay/org-shirt");
  for (const [label, value] of [
    ["Student ID *", student()],
    ["Full name *", "Synthetic Timeout"],
    ["Program / course *", "BSIT"],
    ["Year level *", "3"],
    ["GCash reference no.", `TIMEOUT-${randomUUID()}`],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByLabel(/Screenshot of your receipt/).setInputFiles({
    name: "proof.png",
    mimeType: "image/png",
    buffer: proof,
  });
  await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
  const key = () =>
    page.evaluate(
      () => JSON.parse(sessionStorage.getItem("fte-pay-draft:org-shirt")!).clientKey as string,
    );
  let finishStall!: () => void;
  const stalled = new Promise<void>((resolve) => {
    finishStall = resolve;
  });
  await page.route(
    "**/api/pay/submit",
    async (route) => {
      await stalled;
      await route.abort().catch(() => {});
    },
    { times: 1 },
  );
  const submit = page.getByRole("button", { name: "Submit payment", exact: true });
  const first = page.waitForRequest("**/api/pay/submit");
  await submit.click();
  const initial = await first;
  try {
    const clientKey = await key();
    expect(initial.postData()).toContain(clientKey);
    const error = page.getByRole("alert").filter({ hasText: "Upload is taking too long." });
    await expect(error).toHaveText(
      /Upload is taking too long. Check your connection and try again; your details are kept./,
      { timeout: 66_000 },
    );
    await expect(error).toBeFocused();
    await expect(page.getByLabel(/^Full name/)).toHaveValue("Synthetic Timeout");
    const savedName = await page.evaluate(
      () => JSON.parse(sessionStorage.getItem("fte-pay-draft:org-shirt")!).fields["identity-name"],
    );
    expect(savedName).toBe("Synthetic Timeout");
    await expect(submit).toBeEnabled();
    await page.route("**/api/pay/submit", (route) =>
      route.fulfill({
        json: {
          submission: {
            reference: "PAY-AAAA-BBBB",
            payableTitle: "Org Shirt",
            paymentStatus: "Pending verification",
            totalCents: 45000,
          },
        },
      }),
    );
    const retry = page.waitForRequest("**/api/pay/submit");
    await submit.click();
    expect((await retry).postData()).toContain(clientKey);
    await expect(page.getByRole("heading", { name: "Save your council PAY code" })).toBeVisible();
  } finally {
    finishStall();
  }
});

test.describe("Payments UX round", () => {
  test.setTimeout(180_000);
  test("Scenario: payer sees steps, copies the account and keeps a draft", async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    await page.goto("/pay/org-shirt");
    await expect(page.getByText("Items", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Check receiving account", exact: true }).click();
    await expect(page.getByText("Send your payment", { exact: true })).toBeVisible();
    await expect(page.locator(".pay-to > div").filter({ hasText: "Amount to send" })).toContainText(
      "₱450.00",
    );
    const reference = page.getByLabel("GCash reference no.", { exact: true });
    const account = page.getByText("TEST-ACCOUNT", { exact: true });
    expect((await reference.boundingBox())!.y).toBeGreaterThan((await account.boundingBox())!.y);
    await page.getByRole("button", { name: "Copy number TEST-ACCOUNT", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /Copied ✓|Couldn’t copy/ }),
    ).toBeVisible();
    const id = student();
    await page.getByLabel(/^Student ID/).fill(id);
    await page.getByLabel(/^Full name/).fill("Draft Keeper");
    await reference.fill("1234567890123");
    await expect(page.locator("#pay-paid-display")).toHaveText("₱450.00");
    await page.waitForTimeout(700);
    await page.reload();
    await expect(
      page.getByText("We kept what you typed before you left this page. Check it, then continue."),
    ).toBeVisible();
    await expect(page.getByLabel(/^Student ID/)).toHaveValue(id);
    await expect(page.getByLabel("GCash reference no.", { exact: true })).toHaveValue(
      "1234567890123",
    );
    await expect(page.locator("#pay-paid-display")).toHaveText("₱450.00");
    const summary = page.locator(".public-privacy__details summary");
    await expect(summary).toHaveText("Read the full privacy notice");
    await expect(page.locator(".public-privacy__details")).not.toHaveAttribute("open", "");
    await expect(page.locator(".public-privacy__details")).toContainText("Data Privacy Act");
    if (testInfo.project.name === "chromium") await shots(page, "payable-steps");
    await page.getByRole("button", { name: "Start over", exact: true }).click();
    await expect(page.getByLabel(/^Student ID/)).toHaveValue("");
  });

  test("Scenario: controlled selections, quantity and method persist when each is the first edit", async ({
    page,
  }) => {
    await adminLogin(page);
    const p = await newCollection(page, {
      methods: [
        {
          id: "gcash",
          kind: "gcash",
          label: "GCash",
          accountName: "Synthetic",
          accountNumber: "TEST-GCASH",
          instructions: "Test only",
          qrUrl: "",
        },
        {
          id: "bank",
          kind: "bank",
          label: "Bank transfer",
          accountName: "Synthetic",
          accountNumber: "TEST-BANK",
          instructions: "Test only",
          qrUrl: "",
        },
      ],
    });
    for (const first of ["size", "quantity", "method"]) {
      await page.goto(`/pay/${p.slug}`);
      await page.evaluate((slug) => sessionStorage.removeItem(`fte-pay-draft:${slug}`), p.slug);
      await page.reload();
      const payer = page;
      const changes = {
        size: () => payer.getByRole("combobox", { name: "Size", exact: true }).selectOption("L"),
        quantity: () => payer.getByLabel("Quantity", { exact: true }).fill("2"),
        method: () => payer.getByRole("radio", { name: "Bank transfer", exact: true }).check(),
      };
      await changes[first as keyof typeof changes]();
      await payer.waitForTimeout(700);
      await payer.reload();
      await expect(payer.getByRole("combobox", { name: "Size", exact: true })).toHaveValue(
        first === "size" ? "L" : "S",
      );
      await expect(payer.getByLabel("Quantity", { exact: true })).toHaveValue(
        first === "quantity" ? "2" : "1",
      );
      await expect(
        payer.getByRole("radio", {
          name: first === "method" ? "Bank transfer" : "GCash",
          exact: true,
        }),
      ).toBeChecked();
      for (const [key, change] of Object.entries(changes)) if (key !== first) await change();
      await payer.waitForTimeout(700);
      await payer.reload();
      await expect(payer.getByRole("combobox", { name: "Size", exact: true })).toHaveValue("L");
      await expect(payer.getByLabel("Quantity", { exact: true })).toHaveValue("2");
      await expect(payer.getByRole("radio", { name: "Bank transfer", exact: true })).toBeChecked();
      await expect(payer.locator('input[type="file"]')).toHaveValue("");
      await expect(payer.locator('input[name="consent"]')).not.toBeChecked();
    }
  });

  test("Scenario: single-unit contribution hides quantity and keeps fixed amount across reload", async ({
    page,
  }) => {
    await page.goto("/pay/council-contribution");
    await expect(page.locator("output#pay-contribution")).toHaveText("₱50.00");
    await expect(page.locator("#pay-quantity")).toHaveCount(0);
    await expect(page.locator("#pay-paid-display")).toHaveText("₱50.00");
    await page.getByLabel("Student ID *", { exact: true }).fill("2026-RELOAD-1");
    await page.waitForTimeout(700);
    await page.reload();
    await expect(page.getByLabel("Student ID *", { exact: true })).toHaveValue("2026-RELOAD-1");
    await expect(page.locator("#pay-quantity")).toHaveCount(0);
    await expect(page.locator("#pay-paid-display")).toHaveText("₱50.00");
  });

  test("Scenario: a retry after a lost response returns the same PAY code", async ({ page }) => {
    await adminLogin(page);
    const current = await page.request.get("/api/admin/payments");
    expect(current.ok()).toBe(true);
    const payable = (await current.json()).payables.find(
      (item: { id: string }) => item.id === shirtId,
    );
    const clientKey = randomUUID();
    const details = {
      payableId: shirtId,
      payableVersion: payable.version,
      identity: {
        studentId: student(),
        name: "Retry Payer",
        program: "BSIT",
        year: "3",
        section: "A",
      },
      extras: {},
      lines: [{ variantId: "L-Polo", quantity: 1, unitCents: 1 }],
      methodId: "gcash",
      transactionReference: `UX-${randomUUID()}`,
      paidCents: 45000,
      consent: true,
      website: "",
      clientKey,
    };
    const send = () =>
      page.request.post("/api/pay/submit", {
        headers: { Origin: ORIGIN },
        multipart: {
          details: JSON.stringify(details),
          proof: { name: "proof.png", mimeType: "image/png", buffer: proof },
        },
      });
    const first = await afterPaymentRateLimit(page, send);
    expect(first.status()).toBe(201);
    const second = await afterPaymentRateLimit(page, send);
    expect(second.status()).toBe(200);
    const body = await second.json();
    expect(body.recovered).toBe(true);
    expect(body.submission.reference).toBe((await first.json()).submission.reference);
  });

  test("Scenario: verify-time promise shows only when set", async ({ page }, testInfo) => {
    await adminLogin(page);
    const p = await newCollection(page, {
      verifyWithinDays: 3,
      privacySummary: "Placeholder summary for council approval.",
    });
    await page.goto(`/pay/${p.slug}`);
    await expect(page.getByText("Placeholder summary for council approval.")).toBeVisible();
    const details = {
      payableId: p.id,
      payableVersion: p.version,
      identity: {
        studentId: student(),
        name: "Promise Payer",
        program: "BSIT",
        year: "3",
        section: "A",
      },
      extras: {},
      lines: [{ variantId: "L-Polo", quantity: 1, unitCents: 1 }],
      methodId: "gcash",
      transactionReference: `UX-${randomUUID()}`,
      paidCents: 45000,
      consent: true,
      website: "",
    };
    const response = await afterPaymentRateLimit(page, () =>
      page.request.post("/api/pay/submit", {
        headers: { Origin: ORIGIN },
        multipart: {
          details: JSON.stringify(details),
          proof: { name: "proof.png", mimeType: "image/png", buffer: proof },
        },
      }),
    );
    expect(response.status(), await response.text()).toBe(201);
    const { submission } = await response.json();
    expect(submission.verifyWithinDays).toBe(3);
    await page.goto("/pay/status");
    await page.getByLabel("Council reference code", { exact: true }).fill(submission.reference);
    await page.getByLabel("Student ID", { exact: true }).fill(details.identity.studentId);
    await page.getByRole("button", { name: "Check status", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Waiting for an officer to check" }),
    ).toBeFocused();
    await expect(page.getByText(/Officers usually check payments within 3 days\./)).toBeVisible();
    await expect(page.getByRole("list", { name: "Payment progress" })).toContainText(
      "Officer checks your payment (now)",
    );
    await expect(page.getByText(/^Submitted on/)).toBeVisible();
    if (testInfo.project.name === "chromium") await shots(page, "status-steps");
  });

  test("Scenario: treasurer reviews facts first, rejects with a reason, and uses the queue", async ({
    page,
  }, testInfo) => {
    await adminLogin(page);
    const p = await newCollection(page);
    const refs: string[] = [];
    for (let i = 0; i < 2; i++) {
      const response = await afterPaymentRateLimit(page, () =>
        page.request.post("/api/pay/submit", {
          headers: { Origin: ORIGIN },
          multipart: {
            details: JSON.stringify({
              payableId: p.id,
              payableVersion: p.version,
              identity: {
                studentId: student(),
                name: `Queue Payer ${i}`,
                program: "BSIT",
                year: "3",
                section: "A",
              },
              extras: {},
              lines: [{ variantId: "L-Polo", quantity: 1, unitCents: 1 }],
              methodId: "gcash",
              transactionReference: `UX-${randomUUID()}`,
              paidCents: 45000,
              consent: true,
              website: "",
            }),
            proof: { name: "proof.png", mimeType: "image/png", buffer: proof },
          },
        }),
      );
      expect(response.status()).toBe(201);
      refs.push((await response.json()).submission.reference);
    }
    await page.goto(`/admin/payments/${p.id}`);
    await expect(
      page.getByText("About totals, CSV and payment tools", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Review pending", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Review payment", exact: true });
    const verify = dialog.getByRole("button", { name: "Verify & next", exact: true });
    const history = dialog.getByRole("checkbox", {
      name: "I found this payment in the GCash / bank history",
    });
    await expect(dialog.getByRole("heading", { name: "Check this payment" })).toBeVisible();
    await expect(history).not.toBeChecked();
    await expect(verify).toBeDisabled();
    await expect(verify).toHaveAccessibleDescription(/Confirm the payment in the account history/);
    await expect(dialog.getByRole("button", { name: "Copy ref", exact: true })).toBeVisible();
    await expect(dialog.getByRole("img", { name: /Submitted payment proof/ })).toBeVisible();
    for (const name of ["Open full-size proof", "Download private proof"]) {
      const proofLink = dialog.getByRole("link", { name, exact: true });
      await expect(proofLink).toBeVisible();
      await expect(async () => {
        const target = (await proofLink.boundingBox())!;
        expect(target.height).toBeGreaterThanOrEqual(44);
        expect(target.width).toBeGreaterThanOrEqual(44);
      }).toPass({ timeout: 2500 });
    }
    await expect(dialog.getByRole("button", { name: "Cancel submission…" })).toHaveCount(0);
    if (testInfo.project.name === "chromium") await shots(page, "review-facts-first");
    await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
    await dialog.getByRole("button", { name: "Confirm rejection", exact: true }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await dialog
      .getByLabel(/^Reason \(at least 5 characters\)/)
      .fill("Reference not found in GCash history");
    if (testInfo.project.name === "chromium") await shots(page, "review-reject-step");
    await dialog.getByRole("button", { name: "Confirm rejection", exact: true }).click();
    await expect(dialog.locator(".pay-reference").first()).toHaveText(refs[1]);
    await expect(verify).toBeVisible();
    await expect(history).not.toBeChecked();
    await expect(verify).toBeDisabled();
    await history.check();
    await expect(verify).toBeEnabled();
    await history.uncheck();
    await expect(verify).toBeDisabled();
    await history.check();
    await dialog
      .getByRole("switch", { name: "Keyboard shortcuts" })
      .or(dialog.getByLabel("Keyboard shortcuts"))
      .first()
      .check();
    await dialog.getByRole("heading", { name: "Check this payment" }).click();
    await page.keyboard.press("v");
    await expect(dialog.getByRole("button", { name: "Verify & next", exact: true })).toBeFocused();
    const verified = await paymentUiWrite(page, "/api/admin/payments", async () => {
      if (await verify.isDisabled()) {
        await dialog.getByRole("button", { name: "More", exact: true }).click();
        await dialog.getByRole("menuitem", { name: "Reload submission", exact: true }).click();
        await history.check();
        await expect(verify).toBeEnabled();
        await verify.focus();
      }
      await page.keyboard.press("Enter");
    });
    expect(verified.ok(), await verified.text()).toBe(true);
    await expect(dialog.getByRole("status").first()).toContainText("No unvisited pending");
  });

  test("Scenario: class treasurer records a pasted class list in one go", async ({
    page,
  }, testInfo) => {
    await adminLogin(page);
    const p = await newCollection(page);
    await page.goto(`/admin/payments/${p.id}`);
    await page.getByRole("button", { name: "Class cash list", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Record cash for a class", exact: true });
    const a = student(),
      b = student();
    await dialog
      .getByLabel("Class list", { exact: true })
      .fill(
        `Student ID,Name,Program,Year\n${a},Ana Cruz,BSEd,2\n${b},Ben Reyes,BSEd,2\n${a},Dup Row,BSEd,2`,
      );
    await dialog.getByRole("button", { name: "Check list", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("appears twice");
    await dialog
      .getByLabel("Class list", { exact: true })
      .fill(`${a}\tAna Cruz\tBSEd\t2\n${b}\tBen Reyes\tBSEd\t2`);
    await dialog.getByRole("button", { name: "Check list", exact: true }).click();
    const list = page.getByRole("dialog", { name: /Class cash list/ });
    await list.getByLabel("Ana Cruz paid in cash").check();
    await list.getByLabel("Ben Reyes paid in cash").check();
    await list
      .getByLabel("OR / receipt number for Ana Cruz")
      .fill(`OR-${randomUUID().slice(0, 8)}`);
    await list.getByRole("button", { name: "Record 2 cash payments" }).click();
    await expect(list.getByRole("status").last()).toContainText("Confirm the privacy notice");
    await list.getByLabel(/^For every ticked student/).check();
    await list.getByRole("button", { name: "Record 2 cash payments" }).click();
    await expect(list.getByRole("status").last()).toContainText(
      "Add the OR / receipt number for Ben Reyes",
    );
    await list
      .getByLabel("OR / receipt number for Ben Reyes")
      .fill(`OR-${randomUUID().slice(0, 8)}`);
    // This action writes two rows. Let the shared real window expire before the batch.
    await page.waitForTimeout(60_000);
    await list.getByRole("button", { name: "Record 2 cash payments" }).click();
    await expect(list.getByRole("status").last()).toContainText("Recorded 2 cash payments.");
    await expect(list.getByText(/^PAY-/)).toHaveCount(2);
    if (testInfo.project.name === "chromium") await shots(page, "class-cash");
    const data = await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json();
    expect(
      data.submissions.filter((s: { paymentStatus: string }) => s.paymentStatus === "verified"),
    ).toHaveLength(2);
  });
});
