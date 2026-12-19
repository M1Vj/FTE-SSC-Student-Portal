import { expect, test } from "@playwright/test";
import { testPhotoJpeg } from "./helpers/officer-photo";

test.setTimeout(120_000);
test("upload, replace, reject files, and remove an officer photo", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const helper = await import(new URL("./helpers/admin-login.mjs", import.meta.url).href);
  expect(await helper.adminLogin(page)).toBe(true);
  await page.goto("/admin/officers?id=A");
  const sheet = page.getByRole("dialog");
  const photo = sheet.locator('input[type="file"]');
  const portrait = sheet.getByAltText("Portrait of Mara Calder");
  const bytes = await testPhotoJpeg(page);
  const cropper = page.getByRole("dialog", { name: "Crop photo" });
  const save = cropper.getByRole("button", { name: "Save photo" });
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/admin/officers*", async (route) => {
    if (route.request().method() === "POST") await gate;
    await route.continue();
  });
  try {
    await photo.setInputFiles({ name: "600x600.jpg", mimeType: "image/jpeg", buffer: bytes });
    await save.click();
    await expect(sheet.locator(".admin-officers-photo")).toHaveAttribute("aria-busy", "true");
    await expect(sheet.locator("button").filter({ hasText: "Upload photo" })).toBeDisabled();
    await expect(cropper.getByRole("button", { name: "Saving photo…" })).toBeDisabled();
    release!();
    await expect(portrait).toBeVisible();
    await expect
      .poll(() => portrait.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBe(800);
    expect((await portrait.boundingBox())?.width).toBe(96);
    await expect(sheet.getByRole("button", { name: "Replace photo" })).toBeFocused();
  } finally {
    release?.();
    await page.unroute("**/admin/officers*");
  }
  const first = await portrait.getAttribute("src");
  expect(first).toMatch(/^\/api\/sandbox\/officer-portraits\/A\//);
  await photo.setInputFiles({ name: "replacement.jpg", mimeType: "image/jpeg", buffer: bytes });
  await save.click();
  await expect.poll(() => portrait.getAttribute("src")).not.toBe(first);
  await expect.poll(async () => (await page.request.get(first!)).status()).toBe(404);
  const second = await portrait.getAttribute("src");
  await photo.setInputFiles({
    name: "large.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(26 * 1024 * 1024),
  });
  await expect(sheet.getByRole("alert")).toContainText("Choose a photo under 25 MB.");
  await photo.setInputFiles({
    name: "pretend.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("%PDF-1.7"),
  });
  await expect(sheet.getByRole("alert")).toContainText(
    "Choose a valid photo (SVG files are not allowed).",
  );
  await expect(portrait).toHaveAttribute("src", second!);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  if (page.viewportSize()!.width >= 768)
    await expect(
      page.locator(".adm-scroll-table").getByAltText("Portrait of Mara Calder"),
    ).toBeVisible();
  await page.goto("/#officers");
  const card = page.locator('[data-officer-id="A"]');
  await expect(card.getByAltText("Portrait of Mara Calder")).toHaveAttribute("src", second!);
  await card.locator(".officer-name-link").click();
  await expect(page.locator("#dialogImage")).toHaveJSProperty(
    "src",
    new URL(second!, page.url()).href,
  );
  await expect(page.locator("#dialogImage")).toHaveAttribute("alt", "Portrait of Mara Calder");
  await page.locator("#dialogImage").evaluate((img) => img.dispatchEvent(new Event("error")));
  await expect(page.locator("#dialogImageFallback")).toBeVisible();
  await page.goto("/admin/officers?id=A");
  await sheet.getByRole("button", { name: "Remove photo" }).click();
  await expect(sheet.getByRole("button", { name: "Upload photo" })).toBeFocused();
  await expect(portrait).toHaveCount(0);
  await expect.poll(async () => (await page.request.get(second!)).status()).toBe(404);
  await page.goto("/#officers");
  await expect(card.locator(".officer-initials")).toHaveText("MC");
});
