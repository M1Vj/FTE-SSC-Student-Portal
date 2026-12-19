import { describe, expect, it, vi } from "vitest";
import {
  isOfficerPortraitPath,
  photoType,
  MAX_OFFICER_PHOTO_BYTES,
} from "@/domain/officer-portrait";

vi.mock("server-only", () => ({}));

describe("officer photo boundaries", () => {
  const path = "officer-portraits/A/12345678-1234-4234-9234-123456789abc.jpg";
  it("accepts legacy portraits and same-officer storage paths only", () => {
    expect(isOfficerPortraitPath("/images/officers/mara.jpg", "A")).toBe(true);
    expect(isOfficerPortraitPath(path, "A")).toBe(true);
    for (const invalid of [
      path + "\n",
      path.replace("/A/", "/B/"),
      "https://example.test/a.jpg",
      "../a.jpg",
      path.replace("officer-portraits", "other"),
      path.replace("/A/", "/../"),
      "//images/a.jpg",
    ])
      expect(isOfficerPortraitPath(invalid, "A")).toBe(false);
  });
  it("identifies bytes independently of MIME and filename", () => {
    expect(photoType(new Uint8Array([255, 216, 255, 224]))).toEqual({
      mime: "image/jpeg",
      ext: "jpg",
    });
    expect(photoType(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))).toEqual({
      mime: "image/png",
      ext: "png",
    });
    expect(photoType(Buffer.from("RIFF0000WEBPVP8 "))).toEqual({ mime: "image/webp", ext: "webp" });
    expect(photoType(Buffer.from("%PDF-1.7"))).toBeNull();
    expect(MAX_OFFICER_PHOTO_BYTES).toBe(2 * 1024 * 1024);
  });
});
