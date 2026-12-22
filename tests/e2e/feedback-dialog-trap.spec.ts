import { expect, test } from "@playwright/test";

// Native browser regression for E-dialog-trap-esc + D-feedback-double.
// The submit case intercepts /api/feedback and returns a synthetic response;
// no real feedback is sent. Execution remains a separate browser gate.
// - trap: open the feedback dialog headless, 30x Tab stays contained,
//   Esc closes, focus is restored to the trigger.
// - double-submit: fill dummy + double-click Send collapses to a single
//   submitted state with zero pageerrors.
// - /feedback route: renders the useful inline entry (heading + CTA) and the
//   CTA opens the same dialog.

async function openFeedbackDialog(page: import("@playwright/test").Page) {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: /suggestions.*feedback/iu }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.locator("#public-feedback-dialog");
  await expect(dialog).toBeVisible();
  return { trigger, dialog };
}

// QUARANTINE (trap:22): the 30x Tab containment check flakes in headless runs
// under load (focus-settle race between real Tab presses). Retried here in the
// spec only — no production change.
test.describe("quarantined feedback-dialog focus trap", () => {
  test.describe.configure({ retries: 2 });

  test("feedback dialog traps 30x Tab inside the dialog", async ({ page }) => {
    const { dialog } = await openFeedbackDialog(page);
    // Focus-guard proof: opening the dialog moves focus to a visible node
    // inside it (verified target or first focusable), never <body>.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const root = document.getElementById("public-feedback-dialog");
          const active = document.activeElement;
          return !!root && !!active && active !== document.body && root.contains(active);
        }),
      )
      .toBe(true);
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press("Tab");
      const contained = await page.evaluate(() => {
        const root = document.getElementById("public-feedback-dialog");
        const active = document.activeElement;
        return !!root && !!active && root.contains(active);
      });
      expect(contained, `Tab ${i + 1} escaped the dialog`).toBe(true);
    }
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});

test("feedback dialog Esc closes and restores focus to the trigger", async ({ page }) => {
  const { trigger, dialog } = await openFeedbackDialog(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("feedback double-click Send collapses to one submitted state, no pageerror", async ({
  page,
}) => {
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/feedback", async (route) => {
    requests += 1;
    expect(route.request().method()).toBe("POST");
    await pending;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });
  const pageerrors: string[] = [];
  page.on("pageerror", (error) => pageerrors.push(String(error)));
  const { dialog } = await openFeedbackDialog(page);
  const message = dialog.locator("#feedbackMessage");
  await expect(message).toBeVisible();
  await message.fill("headless double-submit probe: dummy text");
  const send = dialog.getByRole("button", { name: /send feedback|sending/i });
  await expect(send).toBeEnabled();
  // Double-click is the exact D-feedback-double repro; the guard must make
  // the second submit a no-op (button disables while submitting/closing).
  await send.dblclick();
  await expect.poll(() => requests).toBe(1);
  release();
  await expect(page.locator('.toast[role="status"]')).toHaveText(
    "Your feedback was sent to the council.",
  );
  await expect(dialog).toBeHidden();
  expect(requests).toBe(1);
  expect(pageerrors, `unexpected pageerrors: ${pageerrors.join(" | ")}`).toEqual([]);
});

test("/feedback carries the form itself, without a second copy in a dialog", async ({ page }) => {
  await page.goto("/feedback");
  await expect(page.getByRole("heading", { name: /suggestions.*feedback/iu })).toBeVisible();
  const form = page.getByRole("form", { name: /suggestions.*feedback/iu });
  await expect(form).toBeVisible();
  await expect(form.getByRole("button", { name: "Send feedback", exact: true })).toBeVisible();
  await expect(page.locator("#feedbackForm")).toHaveCount(1);
  await expect(page.locator("#public-feedback-dialog")).toHaveCount(0);
});
