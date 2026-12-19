import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_COMPRESSED_IMAGE_BYTES,
  MAX_RAW_IMAGE_BYTES,
  compressImage,
  isCompressibleImageFile,
  looksLikeSvg,
} from "@/lib/images/compress-image";
import { MAX_PUBLIC_MEDIA_BYTES, MAX_PUBLIC_MEDIA_WIDTH } from "@/domain/admin-public-media";

const close = vi.fn();
const context = { drawImage: vi.fn(), fillRect: vi.fn(), globalCompositeOperation: "source-over" };
const canvas = {
  width: 0,
  height: 0,
  getContext: () => context,
  toBlob: vi.fn<(done: BlobCallback, type: string, quality: number) => void>(),
};
const bitmap = vi.fn();
const input = (length: number, name = "screenshot.png", type = "image/png") =>
  new File([new Uint8Array(length)], name, { type });

beforeEach(() => {
  vi.clearAllMocks();
  context.globalCompositeOperation = "source-over";
  vi.stubGlobal("createImageBitmap", bitmap);
  vi.stubGlobal("document", { createElement: () => canvas });
  bitmap.mockResolvedValue({ width: 2400, height: 1200, close });
  canvas.toBlob.mockImplementation((done, type) => done(new Blob(["output"], { type })));
});

afterEach(() => vi.unstubAllGlobals());

describe("isCompressibleImageFile & SVG guard", () => {
  it("accepts broad raster formats by MIME or extension fallback", () => {
    for (const candidate of [
      { type: "image/jpeg", name: "photo.jpg" },
      { type: "image/png", name: "receipt.png" },
      { type: "image/webp", name: "proof.webp" },
      { type: "image/heic", name: "iphone.heic" },
      { type: "image/heif", name: "camera.heif" },
      { type: "image/avif", name: "modern.avif" },
      { type: "image/gif", name: "scan.gif" },
      { type: "image/bmp", name: "bitmap.bmp" },
      { type: "image/tiff", name: "doc.tiff" },
      { type: "", name: "iphone-empty-mime.HEIC" },
      { type: "application/octet-stream", name: "scan.avif" },
      { type: "", name: "photo.jfif" },
      { type: "", name: "scan.tif" },
    ]) {
      expect(isCompressibleImageFile(candidate)).toBe(true);
    }
  });

  it("strictly rejects SVG, PDF, and non-image files", () => {
    for (const rejected of [
      { type: "image/svg+xml", name: "vector.svg" },
      { type: "image/svg+xml", name: "spoofed.png" },
      { type: "image/png", name: "spoofed.svg" },
      { type: "", name: "vector.svg" },
      { type: "", name: "compressed.svgz" },
      { type: "application/pdf", name: "receipt.pdf" },
      { type: "application/pdf", name: "pretend.jpg" },
      { type: "text/plain", name: "notes.txt" },
      { type: "", name: "archive.zip" },
    ]) {
      expect(isCompressibleImageFile(rejected)).toBe(false);
    }
  });

  it("sniffs SVG markup in raw bytes", () => {
    const enc = new TextEncoder();
    expect(looksLikeSvg(enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(true);
    expect(looksLikeSvg(enc.encode('<?xml version="1.0"?><svg onload="alert(1)"/>'))).toBe(true);
    expect(looksLikeSvg(enc.encode("<!DOCTYPE svg><svg/>"))).toBe(true);
    expect(looksLikeSvg(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(false);
    expect(looksLikeSvg(enc.encode("plain text"))).toBe(false);
  });
});

describe("compressImage", () => {
  it("decodes with orientation, caps the long side, and encodes WebP at shared quality", async () => {
    const file = input(4096);
    const result = await compressImage(file);
    expect(MAX_COMPRESSED_IMAGE_BYTES).toBe(950 * 1024);
    expect(MAX_COMPRESSED_IMAGE_BYTES).toBeLessThan(1_000_000);
    expect(bitmap).toHaveBeenCalledWith(file, { imageOrientation: "from-image" });
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2048, 1024);
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/webp", 0.85);
    expect(result).toMatchObject({ name: "screenshot.webp", type: "image/webp" });
    expect(close).toHaveBeenCalledOnce();
  });

  it("always converts non-WebP images to WebP even when already small and in bounds", async () => {
    bitmap.mockResolvedValueOnce({ width: 4, height: 4, close });
    const smallPng = input(2, "tiny.png", "image/png");
    const result = await compressImage(smallPng);
    expect(result).not.toBe(smallPng);
    expect(result).toMatchObject({ name: "tiny.webp", type: "image/webp" });
  });

  it("keeps original WebP when already in bounds, under maxBytes, and smaller than re-encoded WebP", async () => {
    bitmap.mockResolvedValueOnce({ width: 4, height: 4, close });
    const smallWebp = input(2, "already.webp", "image/webp");
    const pdf = new File(["%PDF-1.7"], "evidence.pdf", { type: "application/pdf" });
    expect(await compressImage(smallWebp)).toBe(smallWebp);
    expect(await compressImage(pdf)).toBe(pdf);
    expect(bitmap).toHaveBeenCalledOnce();
  });

  it("rejects files over 25 MB raw before decoding", async () => {
    const huge = input(MAX_RAW_IMAGE_BYTES + 1, "huge.jpg", "image/jpeg");
    await expect(compressImage(huge)).rejects.toThrow(/25 MB/);
    expect(bitmap).not.toHaveBeenCalled();
  });

  it("rejects spoofed SVG payloads even with a PNG extension and MIME", async () => {
    const spoofed = new File(['<svg onload="alert(1)"/>'], "receipt.png", { type: "image/png" });
    await expect(compressImage(spoofed)).rejects.toThrow(/SVG/i);
    expect(bitmap).not.toHaveBeenCalled();
  });

  it("steps WebP quality down before shrinking dimensions so receipts stay crisp under 1 MB", async () => {
    const seen: Array<{ width: number; quality: number }> = [];
    canvas.toBlob.mockImplementation((done, type, quality) => {
      seen.push({ width: canvas.width, quality });
      // Stay over 950 KiB at 0.85 and 0.78, drop below 950 KiB at 0.70 while keeping full 2048px width.
      const size = quality > 0.75 ? MAX_COMPRESSED_IMAGE_BYTES + 50_000 : 820 * 1024;
      done(new Blob([new Uint8Array(size)], { type }));
    });
    const result = await compressImage(input(3 * 1024 * 1024, "receipt.heic", "image/heic"));
    expect(result.type).toBe("image/webp");
    expect(result.name).toBe("receipt.webp");
    expect(result.size).toBeLessThanOrEqual(MAX_COMPRESSED_IMAGE_BYTES);
    expect(seen).toEqual([
      { width: 2048, quality: 0.85 },
      { width: 2048, quality: 0.78 },
      { width: 2048, quality: 0.7 },
    ]);
  });

  it("falls back to dimension scaling and lower quality when quality stepping alone exceeds maxBytes", async () => {
    const widths = new Set<number>();
    canvas.toBlob.mockImplementation((done, type, quality) => {
      widths.add(canvas.width);
      // Only drops under 200 KiB once resized below 1200px wide and quality <= 0.62.
      const size =
        canvas.width <= 1200 && quality <= 0.62
          ? 180 * 1024
          : Math.round(canvas.width * 400 * quality);
      done(new Blob([new Uint8Array(size)], { type }));
    });
    const result = await compressImage(input(4 * 1024 * 1024, "cover.png", "image/png"), {
      maxBytes: MAX_PUBLIC_MEDIA_BYTES,
      maxWidth: MAX_PUBLIC_MEDIA_WIDTH,
    });
    expect(result.type).toBe("image/webp");
    expect(result.size).toBeLessThanOrEqual(MAX_PUBLIC_MEDIA_BYTES);
    expect(widths.size).toBeGreaterThan(1);
    expect(Math.max(...widths)).toBe(MAX_PUBLIC_MEDIA_WIDTH);
  });

  it("uses JPEG when WebP encoding is unavailable", async () => {
    canvas.toBlob.mockImplementationOnce((done) => done(new Blob(["png"], { type: "image/png" })));
    expect(await compressImage(input(4096))).toMatchObject({
      name: "screenshot.jpg",
      type: "image/jpeg",
    });
    expect(canvas.toBlob).toHaveBeenLastCalledWith(expect.any(Function), "image/jpeg", 0.85);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 2048, 1024);
    expect(close).toHaveBeenCalledOnce();
  });

  it("reports a clear error when the browser cannot decode the image format", async () => {
    bitmap.mockRejectedValueOnce(new Error("unsupported"));
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        decode = vi.fn().mockRejectedValue(new Error("decode error"));
        removeAttribute = vi.fn();
      },
    );
    vi.stubGlobal(
      "FileReader",
      class {
        result = "data:image/heic;base64,AAAA";
        onload: (() => void) | null = null;
        readAsDataURL() {
          this.onload?.();
        }
      },
    );
    await expect(compressImage(input(100, "photo.heic", "image/heic"))).rejects.toThrow(
      "This image format could not be opened in your browser. Try converting it to JPG, PNG, or WebP.",
    );
  });
});
