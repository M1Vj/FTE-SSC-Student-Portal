import { describe, expect, it, vi } from "vitest";
import { photoDimensions } from "@/domain/officer-portrait";
import { saveOfficerPhoto } from "@/server/admin/officer-portraits";
import type { AdminStore } from "@/server/admin/store";
import { jpegPhoto, pngPhoto, webpPhoto } from "./fixtures/officer-photo-bytes";

const { mkdir, writeFile } = vi.hoisted(() => ({ mkdir: vi.fn(), writeFile: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("node:fs/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs/promises")>()),
  mkdir,
  writeFile,
}));

const headers = [
  ["JPEG SOF0", jpegPhoto(1234, 567, 0xc0)],
  ["JPEG SOF1", jpegPhoto(1234, 567, 0xc1)],
  ["JPEG SOF2", jpegPhoto(1234, 567, 0xc2)],
  ["PNG", pngPhoto(1234, 567)],
  ["WebP VP8", webpPhoto(1234, 567, "VP8 ")],
  ["WebP VP8L", webpPhoto(1234, 567, "VP8L")],
  ["WebP VP8X", webpPhoto(1234, 567, "VP8X")],
] as const;

describe("photoDimensions", () => {
  it.each(headers)("reads dimensions from %s without needing pixel data", (_, bytes) => {
    const subarray = new Uint8Array(bytes.length + 4).subarray(2, bytes.length + 2);
    subarray.set(bytes);
    expect(photoDimensions(subarray)).toEqual({ width: 1234, height: 567 });
  });

  it.each(headers)("rejects an incomplete %s header", (_, bytes) => {
    const headerLength = bytes[0] === 0xff ? bytes.length - 2 : bytes.length;
    for (let size = 0; size < headerLength; size++)
      expect(photoDimensions(bytes.subarray(0, size))).toBeNull();
  });

  it("skips repeated JPEG marker prefixes outside segment payloads", () => {
    const jpeg = jpegPhoto();
    const filledMarker = Uint8Array.from([...jpeg.subarray(0, 2), 255, 255, ...jpeg.subarray(2)]);
    expect(photoDimensions(filledMarker)).toEqual({ width: 800, height: 800 });
  });

  it("rejects malformed lengths, invalid signatures, and zero dimensions", () => {
    const jpeg = jpegPhoto();
    const png = pngPhoto(0, 800);
    const webp = webpPhoto(800, 800, "VP8 ");
    jpeg[4] = 0xff;
    webp[23] = 0;
    for (const bytes of [
      jpeg,
      png,
      webp,
      Uint8Array.of(255, 216, 255, 224, 0, 0),
      Buffer.from("x"),
    ])
      expect(photoDimensions(bytes)).toBeNull();
  });
});

describe("saveOfficerPhoto dimension boundary", () => {
  it.each([
    ["wrong ratio", jpegPhoto(1200, 600)],
    ["too small", pngPhoto(100, 100)],
    ["too large", webpPhoto(4000, 4000, "VP8X")],
    ["truncated", jpegPhoto().subarray(0, 9)],
    ["garbage", Buffer.from("not an image")],
  ] as const)("rejects %s before writing to storage", async (_, bytes) => {
    const setOfficerPortrait = vi.fn();
    const store = {
      mode: "sandbox",
      listOfficers: async () => [{ id: "A" }],
      setOfficerPortrait,
    } as unknown as AdminStore;
    expect(
      await saveOfficerPhoto(store, "A", bytes, { actor: "admin", requestId: "test" }),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { photo: expect.any(String) } },
    });
    expect(writeFile).not.toHaveBeenCalled();
    expect(mkdir).not.toHaveBeenCalled();
    expect(setOfficerPortrait).not.toHaveBeenCalled();
  });
});
