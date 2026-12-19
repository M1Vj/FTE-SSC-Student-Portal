import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { adminLogin } from "./helpers/admin-login.mjs";
import { afterPaymentRateLimit, paymentUiWrite } from "./helpers/payments-rate-limit";
import { moneyShots } from "./helpers/payment-money-shots";

test.setTimeout(180_000);
const origin = "http://localhost:3002";
async function post(page: Page, path: string, data: unknown) {
  const response = await afterPaymentRateLimit(page, () =>
    page.request.post(path, { headers: { Origin: origin }, data }),
  );
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
async function collection(page: Page) {
  const base = (await (await page.request.get("/api/admin/payments")).json()).payables.find(
    (payable: { slug: string }) => payable.slug === "org-shirt",
  );
  return (
    await post(page, "/api/admin/payments", {
      action: "save_payable",
      payable: {
        ...base,
        id: "",
        version: 0,
        slug: `r3-${randomUUID()}`,
        title: "Synthetic round 3 collection",
        pricing: "fixed",
        priceCents: 10000,
        goods: false,
        identityFields: [...base.identityFields, { key: "email", required: false }],
      },
    })
  ).payable;
}

for (const tab of ["closeout", "report"]) {
  test(`SVC2-FLOW-01: Given a saved ${tab} write, When refresh fails, Then Retry recovers without repeating the write`, async ({
    page,
  }, info) => {
    await adminLogin(page);
    const payable = await collection(page);
    if (tab === "report")
      await post(page, "/api/admin/payments/upgrade", {
        action: "roster",
        payableId: payable.id,
        version: 1,
        roster: "S-1,Synthetic Student,BSIT,3,A",
      });
    await page.goto(`/admin/payments/${payable.id}?tab=${tab}`);
    await expect(
      page.getByRole("button", {
        name: tab === "closeout" ? "Add remittance" : "Remove roster",
        exact: true,
      }),
    ).toBeVisible();
    let failRefresh = true;
    let failedReads = 0;
    let writes = 0;
    let throttled = 0;
    const unexpected: string[] = [];
    // Count applied writes from the response, not from the request: the shared
    // officer budget can reject a POST with 429 before the mutation runs, and
    // that rejection is retried after the window resets. A rejected attempt
    // never mutates, so it is tracked separately from writes.
    page.on("response", (response) => {
      const request = response.request();
      if (
        request.method() !== "POST" ||
        !new URL(request.url()).pathname.endsWith("/api/admin/payments/upgrade")
      )
        return;
      if (response.status() === 429) throttled++;
      else if (response.ok()) writes++;
      else unexpected.push(`${response.status()} ${request.url()}`);
    });
    await page.route("**/api/admin/payments/upgrade**", async (route) => {
      if (route.request().method() === "GET" && failRefresh) {
        failedReads++;
        await route.fulfill({ status: 503, json: { error: "Synthetic refresh failure" } });
      } else await route.continue();
    });
    if (tab === "closeout") {
      await page.getByRole("button", { name: "Add remittance", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Add remittance record", exact: true });
      await dialog.getByLabel("Turned over by", { exact: false }).fill("Synthetic treasurer");
      await dialog.getByLabel("Received by", { exact: false }).fill("Synthetic council");
      await dialog.getByLabel("Amount", { exact: false }).fill("100.00");
      await dialog.getByLabel("Date and time", { exact: false }).fill("2026-10-01T08:00");
      const saved = await paymentUiWrite(page, "/api/admin/payments/upgrade", () =>
        dialog.getByRole("button", { name: "Save record", exact: true }).click(),
      );
      expect(saved.ok()).toBe(true);
      await expect(dialog).toHaveCount(0);
    } else {
      await page.getByRole("button", { name: "Remove roster", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Remove the roster?", exact: true });
      const saved = await paymentUiWrite(page, "/api/admin/payments/upgrade", () =>
        dialog.getByRole("button", { name: "Remove roster", exact: true }).click(),
      );
      expect(saved.ok()).toBe(true);
      await expect(dialog).toHaveCount(0);
    }
    const warning = page
      .getByRole("alert")
      .filter({ hasText: "Totals and records may be out of date." });
    await expect(warning).toBeVisible();
    if (info.project.name === "chromium") await moneyShots(page, `r3-${tab}-refresh-failure`);
    const beforeRetry = failedReads;
    await warning.getByRole("button", { name: "Retry", exact: true }).click();
    await expect.poll(() => failedReads).toBe(beforeRetry + 1);
    await expect(warning).toBeVisible();
    failRefresh = false;
    await warning.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(warning).toHaveCount(0);
    if (tab === "closeout")
      await expect(
        page
          .getByRole("button", { name: /Open remittance of ₱100.00/ })
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
    else
      await expect(page.getByRole("button", { name: "Import roster", exact: true })).toBeVisible();
    // No unplanned POST failure may hide behind the throttle retry.
    expect(unexpected, "unexpected upgrade POST failures").toEqual([]);
    // Exactly one write was applied; at most one pre-write throttle rejection
    // may have preceded it and been retried. The rejected attempt never
    // mutates, and the final UI asserts the roster was removed.
    expect(throttled, "pre-write throttle rejections").toBeLessThanOrEqual(1);
    expect(writes, "applied writes").toBe(1);
  });
}

test("SVC2-FLOW-02: Given failed and unrequested receipt emails, When filtered CSV downloads, Then rows match the visible Failed list", async ({
  page,
}, info) => {
  await adminLogin(page);
  const payable = await collection(page);
  const cash = (consent: boolean) =>
    post(page, "/api/admin/payments", {
      action: "cash",
      payableId: payable.id,
      details: {
        identity: {
          studentId: `R3-${randomUUID().slice(0, 8)}`,
          name: "Synthetic CSV Payer",
          program: "BSIT",
          year: "3",
          email: consent ? "payer@example.invalid" : "",
        },
        extras: {},
        lines: [{ variantId: "base", quantity: 1 }],
        methodId: "cash",
        transactionReference: randomUUID(),
        paidCents: 10000,
        consent: true,
        receiptEmailConsent: consent,
      },
    });
  await post(page, "/api/admin/payments/upgrade", { action: "sandbox_mail", fail: true });
  let failed!: { id: string; reference: string };
  try {
    failed = (await cash(true)).submission;
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(`/api/admin/payments/upgrade?submissionId=${failed.id}`)
            ).json()
          ).delivery?.status,
      )
      .toBe("failed");
  } finally {
    await post(page, "/api/admin/payments/upgrade", { action: "sandbox_mail", fail: false });
  }
  const unrequested = (await cash(false)).submission;
  await page.goto(`/admin/payments/${payable.id}?email=failed`);
  await expect(
    page
      .getByRole("button", { name: `Review ${failed.reference}`, exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Review ${unrequested.reference}`, exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Remove filter Email: Failed", exact: true }),
  ).toBeVisible();
  const link = page
    .getByRole("link", { name: "Download CSV", exact: true })
    .filter({ visible: true });
  if (info.project.name === "chromium") {
    await moneyShots(page, "r3-filtered-csv", async () => {
      await page.keyboard.press("Escape");
      if (!(await link.count()))
        await page.getByRole("button", { name: "More actions", exact: true }).click();
      await expect(link).toBeVisible();
    });
    await page.keyboard.press("Escape");
  }
  if (!(await link.count()))
    await page.getByRole("button", { name: "More actions", exact: true }).click();
  await expect(link).toHaveAttribute("href", /email=failed/);
  const downloading = page.waitForEvent("download");
  await link.click();
  const download = await downloading;
  const csv = await readFile((await download.path())!, "utf8");
  expect(csv).toContain(failed.reference);
  expect(csv).not.toContain(unrequested.reference);
  expect(csv.trim().split(/\r?\n/)).toHaveLength(2);
});
