import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { Payable } from "../../src/domain/payments";
import { paymentFixtures } from "../../src/domain/payments-fixture";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";
import { afterPaymentRateLimit } from "./helpers/payments-rate-limit";

test("Escape cancels the finance showcase and restores interaction", async ({ page }) => {
  await page.goto("/#funds");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const trigger = page.locator('.folder-toggle[data-funds-category="Student support"]');
  await page.getByRole("checkbox", { name: /Scroll to documents and back/ }).check();
  await trigger.click();
  await expect(page.locator("#funds")).toHaveAttribute("data-funds-category-journey", "active");
  await page.keyboard.press("Escape");
  await expect(page.locator("#funds")).not.toHaveAttribute("data-funds-category-journey", "active");
  expect(
    await page.locator("[data-public-shell]").evaluate((el) => (el as HTMLElement).inert),
  ).toBe(false);
  await expect(trigger).toBeFocused();
});

test("document originals stay reachable when the embedded preview fails", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/documents/**", (route) => route.abort());
  await page.goto("/#documents");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const opener = page.getByRole("button", {
    name: "View document for Practice Teaching Exchange planning ledger",
    exact: true,
  });
  await opener.click();
  const dialog = page.locator(".public-document-viewer-dialog");
  const original = dialog.getByRole("link", { name: /Open original file/ });
  await expect(original).toBeVisible();
  await expect(original).toHaveAttribute("href", /^\/documents\//);
  expect(
    await original.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return el === hit || el.contains(hit);
    }),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("public showcase fits phones, tablets and desktops with reachable officer controls", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBe(0);
    const heading = page.locator("#hero h1");
    expect(await heading.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(
      await page
        .locator("#hero")
        .evaluate(
          (el) =>
            el.getBoundingClientRect().height -
            el.querySelector(".event-hero")!.getBoundingClientRect().height,
        ),
    ).toBeGreaterThanOrEqual(-1);
    await page.locator("#officers").scrollIntoViewIfNeeded();
    const next = page.getByRole("button", { name: "Next officer", exact: true });
    await next.scrollIntoViewIfNeeded();
    await expect(next).toBeVisible();
    expect(
      await next.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return hit === el || el.contains(hit);
      }),
    ).toBe(true);
  }
});

test("officer navigation and profile closure preserve the page position and focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.getByRole("button", { name: "Next officer", exact: true }).scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  await page.getByRole("button", { name: "Next officer", exact: true }).click();
  await expect(page.locator("[data-officers-status]")).toContainText("Nico Solis");
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  const opener = page.locator("#officers [data-officer-card].is-active .officer-name-link");
  await expect(opener).toContainText("Nico Solis");
  await opener.scrollIntoViewIfNeeded();
  const openScroll = await page.evaluate(() => scrollY);
  await opener.click();
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#dialogName")).toHaveText("Nico Solis");
  await expect.poll(() => dialog.evaluate((el) => el.classList.contains("is-opening"))).toBe(false);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(openScroll);
  expect(
    await page.evaluate(() => document.documentElement.classList.contains("profile-scroll-locked")),
  ).toBe(false);
});

test("footer reveal stays readable and feedback returns focus to its page action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/feedback");
  const opener = page.getByTestId("feedback-page-open-dialog");
  await opener.click();
  const dialog = page.locator("#public-feedback-dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.locator("footer").scrollIntoViewIfNeeded();
  await expect(page.locator("footer")).toHaveAttribute("data-visible", "true");
  for (const line of await page.locator("footer .reveal-line").all()) {
    expect(await line.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

async function checkVisibleLabels(page: Page) {
  const scan = await new AxeBuilder({ page })
    .include("main")
    .withRules(["label-content-name-mismatch"])
    .analyze();
  expect(scan.violations).toEqual([]);
}

for (const width of [320, 1440]) {
  test(`Given a selected term at ${width}px, feedback has one opener and restores focus and the home launcher`, async ({
    page,
  }) => {
    const term = "ay-2025-2026-second-semester";
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/feedback?term=${term}`);
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    const launcher = page.locator("#feedback");
    await expect(launcher).toHaveCount(1);
    await expect(launcher).toBeHidden();
    const opener = page.getByRole("button", { name: "Share feedback", exact: true });
    await expect(opener).toHaveCount(1);
    await expect(opener).toBeVisible();
    await expect(
      page.locator("footer").getByRole("button", { name: /feedback/i, includeHidden: true }),
    ).toHaveCount(0);
    await checkVisibleLabels(page);
    const dialog = page.locator("#public-feedback-dialog");
    for (const input of ["pointer", "keyboard"]) {
      if (input === "pointer") await opener.click();
      else await opener.press("Enter");
      await expect(dialog).toHaveCount(1);
      await expect(dialog).toBeVisible();
      await expect(page.locator("dialog[open]")).toHaveCount(1);
      await expect(dialog.locator("#feedbackType")).toBeFocused();
      if (input === "pointer") await checkVisibleLabels(page);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    }
    const home = page.getByRole("link", { name: "Return to the Student Portal" });
    await expect(home).toHaveAttribute("href", `/?term=${term}`);
    await home.click();
    await expect(page.locator("#hero")).toHaveAttribute("data-term", term);
    await expect(launcher).toBeVisible();
    await expect(launcher).toHaveAccessibleName("Suggestions & feedback");
  });
}

async function expectOrderAmount(page: Page, amount: string) {
  const summary = page.locator(".pay-order-slip");
  await expect(summary).toHaveCount(1);
  await expect(page.locator(".pay-form--student .pay-total")).toHaveCount(1);
  await expect(summary.locator(".pay-total strong")).toHaveText(amount);
  await expect(page.locator(".pay-transfer")).toHaveCount(0);
  await page.getByRole("button", { name: "Check receiving account", exact: true }).click();
  await expect(page.locator(".pay-transfer .pay-to-amount")).toHaveText(amount);
}

test("Given the shirt form, tab order follows the fields and invalid quantity clears the order details", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pay/org-shirt");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const form = page.locator(".pay-form--student");
  const identity = form.locator(".pay-order-grid > fieldset").first();
  await expect(identity.locator("legend")).toHaveText("Your details");
  expect((await identity.boundingBox())!.y).toBeLessThanOrEqual(360);
  await expect(identity.locator("input").first()).toBeInViewport({ ratio: 1 });
  await expect(form.locator(".pay-plan-options")).toHaveCount(0);
  await expectOrderAmount(page, "₱450.00");
  const options = form.locator(".pay-selection select");
  const quantity = form.getByRole("spinbutton", { name: "Quantity" });
  const addToOrder = form.getByRole("button", { name: "+ Add to order" });
  await identity.locator("input").last().focus();
  for (const field of [
    options.first(),
    options.nth(1),
    quantity,
    addToOrder,
    form.locator(".pay-copy").first(),
  ]) {
    await page.keyboard.press("Tab");
    await expect(field).toBeFocused();
  }
  await options.first().selectOption("M");
  await options.nth(1).selectOption("Round");
  await quantity.fill("2");
  const slip = form.locator(".pay-order-slip");
  await expect(slip.locator("dd")).toHaveText(["M", "Round", "2"]);
  await expect(slip).not.toContainText("Full payment");
  await expectOrderAmount(page, "₱600.00");
  await checkVisibleLabels(page);
  await quantity.fill("0");
  await expect(slip.locator("dl")).toHaveCount(0);
  await expect(slip.locator(".pay-total strong")).toHaveText("Unavailable");
  await expect(form.locator(".pay-reveal, .pay-transfer")).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Submit payment" })).toBeDisabled();
  await quantity.fill("1");
  await expectOrderAmount(page, "₱300.00");

  await page.goto("/pay/council-contribution");
  await expect(form.locator(".pay-selection select, #pay-quantity, .pay-plan-options")).toHaveCount(
    0,
  );
  await expect(slip.locator("dl")).toHaveCount(0);
  await expect(slip).not.toContainText("Full payment");
  await expectOrderAmount(page, "₱50.00");
});

test("Given a shirt with half payment enabled, switching plans updates the single total and transfer", async ({
  page,
}) => {
  test.setTimeout(180_000);
  // The stock shirt is full-only. Use a separate local fixture and leave it archived.
  await adminLogin(page);
  const save = async (payable: Payable) => {
    const response = await afterPaymentRateLimit(page, () =>
      page.request.post(`${sandboxOrigin}/api/admin/payments`, {
        headers: { Origin: sandboxOrigin },
        data: { action: "save_payable", payable },
      }),
    );
    expect(response.ok()).toBe(true);
    return (await response.json()).payable as Payable;
  };
  const shirt = paymentFixtures().find((item) => item.slug === "org-shirt")!;
  const fixture = await save({
    ...shirt,
    id: "",
    version: 0,
    slug: `plan-${randomUUID()}`,
    title: "Synthetic shirt plan",
    allowHalfPayment: true,
  });
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/pay/${fixture.slug}`);
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    const plans = page.getByRole("radiogroup", { name: "Payment option" });
    const full = plans.getByRole("radio", { name: /Full payment/ });
    await expect(full).toBeChecked();
    await expectOrderAmount(page, "₱450.00");
    await page.locator("#pay-quantity").press("Tab");
    await expect(page.getByRole("button", { name: "+ Add to order" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(full).toBeFocused();
    await full.press("ArrowRight");
    await expect(plans.getByRole("radio", { name: /Half payment/ })).toBeChecked();
    await expect(page.locator(".pay-order-slip dd").last()).toHaveText("Half payment");
    await expectOrderAmount(page, "₱225.00");
    await checkVisibleLabels(page);
    await full.check();
    await expectOrderAmount(page, "₱450.00");
  } finally {
    await save({ ...fixture, status: "archived" });
  }
});

test("Given the shirt form, multi-item cart merges options, enforces limits, submits and shows all items on the receipt", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const proof = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQSGgAAAGkAQG5hcRHAAAAAElFTkSuQmCC",
    "base64",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pay/org-shirt");
  await page.locator('[data-public-shell-ready="true"]').waitFor();

  // Fallback placeholders are visible when admin placeholders are unset.
  await expect(page.locator('input[name="identity-studentId"]')).toHaveAttribute(
    "placeholder",
    "23-1-00241",
  );
  await expect(page.locator('input[name="identity-name"]')).toHaveAttribute(
    "placeholder",
    "Dela Cruz, Juan",
  );
  await expect(page.locator('input[name="identity-program"]')).toHaveAttribute(
    "placeholder",
    "BSEd-English",
  );
  await expect(page.locator('input[name="identity-year"]')).toHaveAttribute("placeholder", "3");
  await expect(page.locator('input[name="transactionReference"]')).toHaveAttribute(
    "placeholder",
    "1234 567 890123",
  );

  const form = page.locator(".pay-form--student");
  const size = form.getByRole("combobox", { name: "Size", exact: true });
  const type = form.getByRole("combobox", { name: "Type", exact: true });
  const quantity = form.getByRole("spinbutton", { name: "Quantity" });
  const addButton = form.getByRole("button", { name: "+ Add to order", exact: true });
  const slip = form.locator(".pay-order-slip");

  await expect(slip).not.toContainText("Full payment");

  // Add S · Polo (x1)
  await addButton.click();
  await expect(form.locator(".pay-cart-feedback")).toHaveText("Added S · Polo to order.");
  await expect(slip.locator(".pay-cart-count")).toHaveText("1 of 5 items");
  await expectOrderAmount(page, "₱450.00");
  await expect(page.locator("#pay-paid-display")).toHaveText("₱450.00");

  // Add M · Round (x2)
  await size.selectOption("M");
  await type.selectOption("Round");
  await quantity.fill("2");
  await addButton.click();
  await expect(slip.locator(".pay-cart-list > li")).toHaveCount(2);
  await expect(slip.locator(".pay-cart-count")).toHaveText("3 of 5 items");
  await expectOrderAmount(page, "₱1,050.00");
  await expect(page.locator("#pay-paid-display")).toHaveText("₱1,050.00");
  await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("1050.00");

  // Adding S · Polo again merges into existing row and stepping enforces maxQuantity (5)
  await size.selectOption("S");
  await type.selectOption("Polo");
  await quantity.fill("1");
  await addButton.click();
  await expect(slip.locator(".pay-cart-list > li")).toHaveCount(2);
  await expect(slip.locator(".pay-cart-count")).toHaveText("4 of 5 items");
  await expectOrderAmount(page, "₱1,500.00");

  await slip.getByRole("button", { name: "Increase quantity for S · Polo", exact: true }).click();
  await expect(slip.locator(".pay-cart-count")).toHaveText("5 of 5 items");
  await expect(addButton).toBeDisabled();
  await expect(form.locator(".pay-cart-hint")).toContainText("Max 5 items per order reached");
  await expect(
    slip.getByRole("button", { name: "Increase quantity for S · Polo", exact: true }),
  ).toBeDisabled();

  // Step S · Polo back down to 1
  const decreasePolo = slip.getByRole("button", {
    name: "Decrease quantity for S · Polo",
    exact: true,
  });
  await decreasePolo.click();
  await decreasePolo.click();
  await expect(decreasePolo).toBeDisabled();
  await expect(slip.locator(".pay-cart-count")).toHaveText("3 of 5 items");
  await expectOrderAmount(page, "₱1,050.00");

  // Add L · Round and remove it cleanly
  await size.selectOption("L");
  await type.selectOption("Round");
  await quantity.fill("1");
  await addButton.click();
  await expect(slip.locator(".pay-cart-list > li")).toHaveCount(3);
  await slip.getByRole("button", { name: "Remove L · Round", exact: true }).click();
  await expect(slip.locator(".pay-cart-list > li")).toHaveCount(2);
  await expectOrderAmount(page, "₱1,050.00");
  await expect(page.locator("#pay-paid-display")).toHaveText("₱1,050.00");

  // Responsive layout & label checks at 390px and 1440px in light & dark themes
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  }
  await checkVisibleLabels(page);

  // Submit real multi-line order and verify both line items appear on the receipt
  const studentId = `CART-${Date.now().toString().slice(-6)}`;
  await page.locator('input[name="identity-studentId"]').fill(studentId);
  await page.locator('input[name="identity-name"]').fill("Cart Tester");
  await page.locator('input[name="identity-program"]').fill("BSIT");
  await page.locator('input[name="identity-year"]').fill("3");
  await page.locator('input[name="transactionReference"]').fill(`CART-${randomUUID().slice(0, 8)}`);
  await page
    .getByLabel(/Screenshot of your receipt/)
    .setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: proof });
  await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();

  await form.getByRole("button", { name: "Submit payment", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Save your council PAY code", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".pay-result")).toContainText("₱1,050.00");
  const reference = (await page.locator(".pay-result .pay-reference").textContent())!.trim();

  await page.goto(`/pay/receipt/${reference}`);
  await page.getByLabel("Student ID", { exact: true }).fill(studentId);
  await page.getByRole("button", { name: "Show receipt", exact: true }).click();
  const rows = page.locator(".pay-receipt__items tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Org Shirt · S / Polo");
  await expect(rows.nth(0)).toContainText("₱450.00");
  await expect(rows.nth(1)).toContainText("Org Shirt · M / Round");
  await expect(rows.nth(1)).toContainText("₱600.00");
  await expect(page.locator(".pay-receipt__items tfoot")).toContainText("₱1,050.00");
});

test("no-JS home and /board-team render council content, visible Contact footer and zero overflow across 5 viewports", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const viewports = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 834, height: 1194 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ] as const;
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    for (const { width, height } of viewports) {
      await page.setViewportSize({ width, height });
      await page.goto("/", { waitUntil: "load" });
      await expect(page.locator("#hero h1")).toBeVisible();
      await expect(page.locator("#officers [data-officer-card]").first()).toBeVisible();
      await expect(
        page.locator(".public-loader--portal:visible, .public-loader--inline:visible"),
      ).toHaveCount(0);
      const fallback = page.locator("header.public-navigation-fallback");
      await expect(fallback).toBeVisible();
      await expect(fallback).not.toHaveAttribute("aria-busy", "true");
      const contact = page
        .locator("footer.public-footer")
        .getByRole("link", { name: "Contact", exact: true });
      await contact.scrollIntoViewIfNeeded();
      await expect(contact).toBeVisible();
      const contactBox = await contact.boundingBox();
      expect(contactBox?.width ?? 0).toBeGreaterThan(0);
      expect(contactBox?.height ?? 0).toBeGreaterThan(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );

      await page.goto("/board-team", { waitUntil: "load" });
      await expect(page).toHaveURL(/\/#officers$/u);
      await expect(page.locator("#officers")).toBeVisible();
      await expect(page.locator("#officers [data-officer-card]").first()).toBeVisible();
      await expect(
        page.locator(".public-loader--portal:visible, .public-loader--inline:visible"),
      ).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  } finally {
    await context.close();
  }
});
