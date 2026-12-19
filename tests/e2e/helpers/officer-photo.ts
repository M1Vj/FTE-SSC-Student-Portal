import { expect, type Page } from "@playwright/test";
import { adminLogin } from "./admin-login.mjs";

export async function testPhotoJpeg(page: Page, width = 600, height = width) {
  return Buffer.from(
    await page.evaluate(
      ({ width, height }) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d")!;
        const colors = ["#d91625", "#14b43a", "#143aca", "#efd523"];
        colors.forEach((color, index) => {
          context.fillStyle = color;
          context.fillRect(
            (index % 2) * (width / 2),
            Math.floor(index / 2) * (height / 2),
            width / 2,
            height / 2,
          );
        });
        return canvas.toDataURL("image/jpeg", 0.93).split(",")[1]!;
      },
      { width, height },
    ),
    "base64",
  );
}

export async function installTestOfficerPhoto(page: Page) {
  await adminLogin(page);
  await page.goto("/admin/officers?id=A");
  const sheet = page.getByRole("dialog");
  const input = sheet.locator('input[type="file"]');
  const portrait = sheet.getByAltText("Portrait of Mara Calder");
  const previousSource = (await portrait.count()) ? await portrait.getAttribute("src") : null;
  const previous = previousSource ? await page.request.get(previousSource) : null;
  if (previous) expect(previous.ok()).toBe(true);
  const previousBytes = previous ? await previous.body() : null;
  const save = page
    .getByRole("dialog", { name: "Crop photo" })
    .getByRole("button", { name: "Save photo" });
  const bytes = await testPhotoJpeg(page);
  await input.setInputFiles({ name: "test-portrait.jpg", mimeType: "image/jpeg", buffer: bytes });
  await save.click();
  await expect(portrait).toBeVisible();
  await expect(portrait).not.toHaveAttribute("src", previousSource ?? "");
  const source = (await portrait.getAttribute("src"))!;
  return {
    source,
    async restore() {
      await page.goto("/admin/officers?id=A");
      if (previousBytes) {
        const mimeType = previous!.headers()["content-type"].split(";")[0];
        const extension =
          mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
        await input.setInputFiles({
          name: `restored-portrait.${extension}`,
          mimeType,
          buffer: previousBytes,
        });
        await save.click();
        await expect(portrait).not.toHaveAttribute("src", source);
      } else {
        await sheet.getByRole("button", { name: "Remove photo", exact: true }).click();
        await expect(portrait).toHaveCount(0);
      }
    },
  };
}
