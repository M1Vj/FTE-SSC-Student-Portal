import { expect, test, type Page } from "@playwright/test";

type DocumentScope = "reports" | "executive-orders" | "financial-records";

async function openDocumentPreview(page: Page, scopeValue: DocumentScope, title: string) {
  await page.goto("/?term=ay-2026-2027-first-semester#documents");
  // Wait for the shell to mount (page loaded + client JS running)…
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  // …then for the documents filter itself to hydrate. The shell mounts
  // before deferred library content hydrates; interacting with the
  // controlled scope <select> while it is still SSR HTML gets clobbered by
  // the hydration commit (value snaps back to "all" and the dispatched
  // change commits scope "all" + rewrites the hash to #records).
  await page.waitForFunction(() => {
    const el = document.getElementById("public-documents-scope");
    return !!el && Object.keys(el).some((key) => key.startsWith("__reactFiber"));
  });
  const documents = page.locator("#documents");
  const scope = documents.getByRole("combobox", { name: "Filter documents" });
  // Re-assert the option until it sticks: a selectOption whose CDP steps
  // straddle the hydration commit can still lose the race, the next pass
  // self-heals once the control is live.
  await expect
    .poll(
      async () => {
        await scope.selectOption(scopeValue);
        return scope.evaluate((node: HTMLSelectElement) => node.value);
      },
      { timeout: 15_000 },
    )
    .toBe(scopeValue);

  const trigger = documents
    .getByRole("region", { name: "Document list" })
    .getByRole("button", { name: `View document for ${title}`, exact: true });
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(page.locator("dialog.public-document-viewer-dialog[open]")).toHaveAttribute(
    "data-morph-phase",
    "open",
  );
  return trigger;
}

test("report metadata preview opens, closes, and restores focus", async ({ page }) => {
  const trigger = await openDocumentPreview(
    page,
    "reports",
    "Annual Accomplishment Report AY 2026–2027",
  );
  const dialog = page.getByRole("dialog", { name: "Report metadata" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Annual Accomplishment Report AY 2026–2027");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("record metadata preview opens, closes, and restores focus", async ({ page }) => {
  const trigger = await openDocumentPreview(
    page,
    "executive-orders",
    "Executive Order 2026-08-01: Committee Assignments",
  );
  const dialog = page.getByRole("dialog", { name: "Record metadata" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Executive Order 2026-08-01: Committee Assignments");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("metadata viewer uses a spacious restrained shell without a secondary footer strip", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openDocumentPreview(page, "reports", "Annual Accomplishment Report AY 2026–2027");

  const dialog = page.getByRole("dialog", { name: "Report metadata" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".responsive-dialog-footer")).toHaveCount(0);
  await expect(dialog.locator(".document-viewer-footer-row")).toHaveCount(0);

  const geometry = await dialog.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const heading = element.querySelector("h2");
    const close = element.querySelector(".responsive-dialog-close");
    return {
      width: box.width,
      radius: getComputedStyle(element).borderRadius,
      headingSize: heading ? getComputedStyle(heading).fontSize : "",
      closeColor: close ? getComputedStyle(close).color : "",
    };
  });

  expect(geometry.width).toBeGreaterThanOrEqual(900);
  // Dialog shell follows the committed card-radius token (--ds-radius-card).
  expect(geometry.radius).toBe("22px");
  expect(Number.parseFloat(geometry.headingSize)).toBeLessThanOrEqual(20);
  // Close affordance inherits the light-theme brand token (reference-fidelity
  // remap moved --ds-brand-royal #03038a -> #061847); compare against the live
  // token instead of a hardcoded hex so theme remaps don't stale the test.
  const expectedClose = await page.evaluate(() => {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue("--ds-brand-royal")
      .trim();
    const probe = document.createElement("span");
    probe.style.color = raw;
    document.body.append(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    return rgb;
  });
  expect(geometry.closeColor).toBe(expectedClose);
});

test("public metadata dialogs expose native modal semantics", async ({ page }) => {
  await openDocumentPreview(page, "reports", "Annual Accomplishment Report AY 2026–2027");

  const dialog = page.getByRole("dialog", { name: "Report metadata" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
});

test("closing a document preview via Close button does not leave an empty metadata dialog", async ({
  page,
}) => {
  const trigger = await openDocumentPreview(
    page,
    "financial-records",
    "First Semester Financial Report",
  );

  const dialog = page.locator("dialog.public-document-viewer-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("First Semester Financial Report");

  const closeBtn = dialog.getByRole("button", { name: /Close/i });
  await closeBtn.click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
