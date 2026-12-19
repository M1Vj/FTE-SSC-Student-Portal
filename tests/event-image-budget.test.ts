import { describe, expect, it } from "vitest";
import { parseEventImages, parseFormData } from "@/server/admin/validation";

describe("event image serialization budget (#78)", () => {
  const images = (length: number) =>
    Array.from({ length: 12 }, (_, i) => ({
      src: `https://example.invalid/${"a".repeat(length)}`,
      alt: "A photo",
      caption: "",
      isCover: i === 0,
    }));
  it("refuses a list that passes per-image limits but exceeds the form budget", () => {
    expect(parseEventImages(images(1440))).toMatchObject({
      ok: false,
      fieldErrors: { images: expect.stringMatching(/shorten/i) },
    });
    expect(parseEventImages(images(100))).toMatchObject({ ok: true });
  });
  it.each(["a", '"', "😀"])(
    "uses the serialized UTF-16 length, including %s escaping",
    (character) => {
      const rows = images(1100);
      const base = JSON.stringify(rows).length;
      // Captions stay below their individual limit while crossing the aggregate boundary.
      for (const row of rows) row.caption = character.repeat(250);
      expect(base).toBeLessThan(16384);
      const serialized = JSON.stringify(rows);
      const data = new FormData();
      data.set("images", serialized);
      expect(parseEventImages(rows).ok).toBe(serialized.length <= 16384);
      expect(parseFormData(data, ["images"]).ok).toBe(serialized.length <= 16384);
    },
  );
});
