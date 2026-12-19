import { expect, test, type Page } from "@playwright/test";
import { photoDimensions } from "../../src/domain/officer-portrait";
import { adminLogin } from "./helpers/admin-login.mjs";
import { testPhotoJpeg } from "./helpers/officer-photo";

test.setTimeout(90_000);

async function officerPhoto(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/officers?id=A");
  const sheet = page.getByRole("dialog", { name: "Mara Calder" });
  const upload = sheet.getByRole("button", { name: "Upload photo" });
  const input = sheet.locator('input[type="file"]');
  const portrait = sheet.getByAltText("Portrait of Mara Calder");
  await expect(upload).toBeVisible();
  const cropper = page.getByRole("dialog", { name: "Crop photo" });
  const stage = cropper.getByRole("group", { name: "Photo crop area" });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/officers")
      requests.push(request.url());
  });
  return {
    sheet,
    upload,
    input,
    portrait,
    cropper,
    stage,
    canvas: stage.locator("canvas"),
    slider: cropper.getByRole("slider", { name: "Zoom" }),
    save: cropper.getByRole("button", { name: "Save photo" }),
    requests,
    async remove() {
      await sheet.getByRole("button", { name: "Remove photo" }).click();
      await expect(portrait).toHaveCount(0);
    },
  };
}

async function previewCenter(page: Page) {
  return page
    .getByRole("dialog", { name: "Crop photo" })
    .locator("canvas")
    .evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("2d")!;
      return [293, 307].map((x) => Array.from(context.getImageData(x, 200, 1, 1).data));
    });
}

test("a 393px sheet opens the cropper before upload and saves the pan and zoom as an 800px portrait", async ({
  page,
}) => {
  const ui = await officerPhoto(page, 393);
  const bytes = await testPhotoJpeg(page, 3000, 2000);
  await ui.input.setInputFiles({ name: "landscape.jpg", mimeType: "image/jpeg", buffer: bytes });
  await expect(ui.cropper).toBeVisible();
  expect(ui.requests).toHaveLength(0);

  const initial = await previewCenter(page);
  const box = (await ui.stage.boundingBox())!;
  expect(box.width).toBeLessThan(393);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(393);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 25, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => previewCenter(page)).not.toEqual(initial);

  await page.mouse.wheel(0, -240);
  await expect.poll(async () => Number(await ui.slider.inputValue())).toBeGreaterThan(1);
  await ui.cropper.getByRole("button", { name: "Reset" }).click();
  await expect(ui.slider).toHaveValue("1");

  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: x - 20, y, id: 1 },
        { x: x + 20, y, id: 2 },
      ],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x: x - 40, y, id: 1 },
        { x: x + 40, y, id: 2 },
      ],
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(async () => Number(await ui.slider.inputValue())).toBeCloseTo(2);
  } finally {
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await session.detach();
  }

  await ui.slider.press("End");
  await expect(ui.slider).toHaveValue("4");
  await ui.cropper.getByRole("button", { name: "Reset" }).click();
  await expect(ui.slider).toHaveValue("1");
  await expect.poll(() => previewCenter(page)).toEqual(initial);
  await ui.slider.press("End");
  await ui.stage.press("ArrowRight");

  await ui.save.click();
  await expect(ui.portrait).toBeVisible();
  await expect(ui.cropper).toBeHidden();
  expect(ui.requests).toHaveLength(1);
  const source = (await ui.portrait.getAttribute("src"))!;
  expect(source).toMatch(/^\/api\/sandbox\/officer-portraits\/A\/.*\.(?:webp|jpg)$/);
  const uploaded = await page.request.get(source);
  expect(uploaded.ok()).toBe(true);
  expect(uploaded.headers()["content-type"]).toMatch(/^image\/(?:webp|jpeg)$/);
  expect(photoDimensions(await uploaded.body())).toEqual({ width: 800, height: 800 });
  await expect(ui.sheet.getByRole("button", { name: "Replace photo" })).toBeFocused();
  await ui.remove();
});

test("keyboard crop is usable at 320px and preserves the upright EXIF preview in JPEG fallback", async ({
  page,
}) => {
  const ui = await officerPhoto(page, 320);
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, mime, quality) {
      return encode.call(this, callback, mime === "image/webp" ? "image/png" : mime, quality);
    };
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function () {
      document.body.dataset.cropBitmapClosed = "true";
      return close.call(this);
    };
  });
  const original = await testPhotoJpeg(page, 400, 300);
  const orientation6 = Buffer.from(
    "ffe1002245786966000049492a0008000000010012010300010000000600000000000000",
    "hex",
  );
  const rotated = Buffer.concat([original.subarray(0, 2), orientation6, original.subarray(2)]);
  await ui.input.setInputFiles({ name: "phone.jpg", mimeType: "image/jpeg", buffer: rotated });
  await expect(ui.cropper).toBeVisible();

  const bounds = (await ui.stage.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  await expect(ui.cropper.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(ui.stage).toBeFocused();
  await expect(ui.stage).toHaveCSS("outline-style", "solid");
  const initial = await previewCenter(page);
  await page.keyboard.press("Shift+Equal");
  await expect.poll(async () => Number(await ui.slider.inputValue())).toBeGreaterThan(1);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => previewCenter(page)).not.toEqual(initial);
  await page.keyboard.press("-");
  await expect(ui.slider).toHaveValue("1");

  const colors = await ui.canvas.evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext("2d")!;
    return [200, 400].map((x) => Array.from(context.getImageData(x, 200, 1, 1).data));
  });
  expect(colors[0][2]).toBeGreaterThan(colors[0][0] + 100);
  expect(colors[1][0]).toBeGreaterThan(colors[1][2] + 100);
  await ui.save.focus();
  await page.keyboard.press("Enter");
  await expect(ui.portrait).toBeVisible();
  const uploaded = await page.request.get((await ui.portrait.getAttribute("src"))!);
  expect(uploaded.headers()["content-type"]).toBe("image/jpeg");
  const body = await uploaded.body();
  expect(photoDimensions(body)).toEqual({ width: 800, height: 800 });
  expect(body.includes(Buffer.from("Exif\0\0"))).toBe(false);
  const outputColors = await ui.portrait.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 800;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [200, 600].map((x) => Array.from(context.getImageData(x, 200, 1, 1).data));
  });
  expect(outputColors[0][2]).toBeGreaterThan(outputColors[0][0] + 100);
  expect(outputColors[1][0]).toBeGreaterThan(outputColors[1][2] + 100);
  await expect(page.locator("body")).toHaveAttribute("data-crop-bitmap-closed", "true");
  await ui.remove();
});

test("cancel and Escape send no upload and release each decoded photo", async ({ page }) => {
  const ui = await officerPhoto(page, 393);
  await page.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      document.body.dataset.cropObjectUrlCreated = "true";
      return create(blob);
    };
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function () {
      document.body.dataset.cropBitmapClosed = "true";
      return close.call(this);
    };
    const remove = HTMLImageElement.prototype.removeAttribute;
    HTMLImageElement.prototype.removeAttribute = function (name) {
      if (name === "src" && this.src.startsWith("data:image/jpeg;"))
        document.body.dataset.cropDataUrlReleased = "true";
      return remove.call(this, name);
    };
  });
  const bytes = await testPhotoJpeg(page, 300, 600);
  for (const dismiss of ["Cancel", "Escape"]) {
    await ui.input.setInputFiles({
      name: "portrait.jpg",
      mimeType: dismiss === "Cancel" ? "image/jpeg" : "application/octet-stream",
      buffer: bytes,
    });
    await expect(ui.cropper).toBeVisible();
    if (dismiss === "Cancel") await ui.cropper.getByRole("button", { name: "Cancel" }).click();
    else await page.keyboard.press("Escape");
    await expect(ui.cropper).toBeHidden();
    await expect(ui.upload).toBeFocused();
    await expect(page.locator("body")).toHaveAttribute(
      dismiss === "Cancel" ? "data-crop-bitmap-closed" : "data-crop-data-url-released",
      "true",
    );
    expect(await page.locator("body").getAttribute("data-crop-object-url-created")).toBeNull();
    expect(ui.requests).toHaveLength(0);
    if (dismiss === "Cancel")
      await page.evaluate(() => {
        Object.defineProperty(window, "createImageBitmap", {
          configurable: true,
          value: undefined,
        });
      });
  }
});

test("invalid, undecodable, undersized, and oversized source photos show inline errors", async ({
  page,
}) => {
  const ui = await officerPhoto(page, 393);
  const inputs = [
    [Buffer.from("plain text"), "Choose a valid photo (SVG files are not allowed)."],
    [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "Choose a valid photo (SVG files are not allowed)."],
    [await testPhotoJpeg(page, 150), "Choose a photo at least 200 × 200 pixels."],
    [Buffer.alloc(26 * 1024 * 1024), "Choose a photo under 25 MB."],
  ] as const;
  for (const [buffer, message] of inputs) {
    await ui.input.setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer });
    await expect(ui.sheet.getByRole("alert")).toHaveText(message);
    await expect(ui.cropper).toBeHidden();
    expect(ui.requests).toHaveLength(0);
  }
});
