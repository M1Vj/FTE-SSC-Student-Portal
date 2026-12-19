import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

const proof = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQSGgAAAGkAQG5hcRHAAAAAElFTkSuQmCC",
  "base64",
);

async function saveSettings(page: Page) {
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator(".admin-kit-toast").getByText("Saved in test mode")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toHaveCount(0);
}

test("admin student detail placeholders appear on payment form and validate student inputs", async ({
  page,
}) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/settings?tab=lists");
  const card = page.locator("#student-detail-placeholders");
  await expect(card).toBeVisible();

  const studentIdInput = card.locator("#settings-studentDetailPlaceholders-studentId");
  const nameInput = card.locator("#settings-studentDetailPlaceholders-name");
  const programInput = card.locator("#settings-studentDetailPlaceholders-program");
  const yearInput = card.locator("#settings-studentDetailPlaceholders-year");

  try {
    await studentIdInput.fill("23-1-00241");
    await nameInput.fill("Dela Cruz, Juan");
    await programInput.fill("BSEd-English");
    await yearInput.fill("3");
    await expect(card).toContainText("Matches exact pattern 23-1-00241");
    await expect(card).toContainText("Last, First format, e.g. Dela Cruz, Juan");
    await saveSettings(page);

    await page.goto("/pay/org-shirt");
    const payStudentId = page.locator('input[name="identity-studentId"]');
    const payName = page.locator('input[name="identity-name"]');
    const payProgram = page.locator('input[name="identity-program"]');
    const payYear = page.locator('input[name="identity-year"]');

    await expect(payStudentId).toHaveAttribute("placeholder", "23-1-00241");
    await expect(payName).toHaveAttribute("placeholder", "Dela Cruz, Juan");
    await expect(payProgram).toHaveAttribute("placeholder", "BSEd-English");
    await expect(payYear).toHaveAttribute("placeholder", "3");

    // Non-matching Student ID is rejected client-side before submitting.
    let submittedRequests = 0;
    page.on("request", (req) => {
      if (req.method() === "POST" && new URL(req.url()).pathname === "/api/pay/submit") {
        submittedRequests += 1;
      }
    });

    await payStudentId.fill("2024-0001");
    await payName.fill("Santos, Maria");
    await payProgram.fill("BSEd-Math");
    await payYear.fill("2");
    await page.locator('input[name="transactionReference"]').fill(`PH-${randomUUID().slice(0, 8)}`);
    await page
      .getByLabel(/Screenshot of your receipt/)
      .setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: proof });
    await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();

    await page.getByRole("button", { name: "Submit payment", exact: true }).click();
    await expect(page.locator("#pay-field-error")).toContainText(
      "Student ID must follow the format: 23-1-00241.",
    );
    expect(submittedRequests).toBe(0);

    // Matching Student ID proceeds to submission.
    const uniqueSuffix = String(Math.floor(10000 + Math.random() * 89999));
    await payStudentId.fill(`24-2-${uniqueSuffix}`);
    await page.getByRole("button", { name: "Submit payment", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Save your council PAY code", exact: true }),
    ).toBeVisible();
    expect(submittedRequests).toBe(1);
  } finally {
    await page.goto("/admin/settings?tab=lists");
    await expect(card).toBeVisible();
    for (const field of ["studentId", "name", "program", "year", "email", "mobile"]) {
      await card.locator(`#settings-studentDetailPlaceholders-${field}`).fill("");
    }
    if (await page.getByRole("button", { name: "Save changes", exact: true }).count()) {
      await saveSettings(page);
    }
  }
});
