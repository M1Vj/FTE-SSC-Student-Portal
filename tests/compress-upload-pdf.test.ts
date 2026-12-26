import { inflateRawSync, inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compressPdfBytes } from "@/lib/files/compress-pdf";
import {
  MAX_RAW_UPLOAD_BYTES,
  compressUploadFile,
  compressZipBytes,
} from "@/lib/files/compress-upload";
import { MAX_COMPRESSED_IMAGE_BYTES } from "@/lib/images/compress-image";
import { exportCrop } from "@/components/admin/officers/photo-crop-image";
import { uploadDocument } from "@/components/admin/shared/document-upload-client";

const encoder = new TextEncoder();
const decoder = new TextDecoder("latin1");

function buildClassicPdf(
  objects: Array<{ num: number; body: Uint8Array }>,
  extraTrailer = "",
): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  const header = encoder.encode("%PDF-1.4\n");
  chunks.push(header);
  let cursor = header.byteLength;

  const offsets = new Map<number, number>();
  let maxNum = 0;
  for (const obj of objects) {
    offsets.set(obj.num, cursor);
    if (obj.num > maxNum) maxNum = obj.num;
    const prefix = encoder.encode(`${obj.num} 0 obj\n`);
    const suffix = encoder.encode("\nendobj\n");
    chunks.push(prefix, obj.body, suffix);
    cursor += prefix.byteLength + obj.body.byteLength + suffix.byteLength;
  }

  const xrefOffset = cursor;
  let xref = `xref\n0 ${maxNum + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= maxNum; i++) {
    const off = offsets.get(i);
    xref +=
      off !== undefined ? `${String(off).padStart(10, "0")} 00000 n \n` : "0000000000 65535 f \n";
  }
  const trailer = `${xref}trailer\n<< /Size ${maxNum + 1} /Root 1 0 R ${extraTrailer}>>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(encoder.encode(trailer));

  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

function streamObject(dictInner: string, data: Uint8Array): Uint8Array {
  const prefix = encoder.encode(`<< ${dictInner} /Length ${data.byteLength} >>\nstream\n`);
  const suffix = encoder.encode("\nendstream");
  const out = new Uint8Array(prefix.byteLength + data.byteLength + suffix.byteLength);
  out.set(prefix, 0);
  out.set(data, prefix.byteLength);
  out.set(suffix, prefix.byteLength + data.byteLength);
  return out;
}

function buildZip(
  entries: Array<{ name: string; data: Uint8Array; method?: number; flags?: number }>,
): Uint8Array<ArrayBuffer> {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const method = entry.method ?? 0;
    const flags = entry.flags ?? 0;

    const lh = new Uint8Array(30 + nameBytes.byteLength);
    const lhView = new DataView(lh.buffer);
    lhView.setUint32(0, 0x04034b50, true);
    lhView.setUint16(4, 20, true);
    lhView.setUint16(6, flags, true);
    lhView.setUint16(8, method, true);
    lhView.setUint32(18, entry.data.byteLength, true);
    lhView.setUint32(22, entry.data.byteLength, true);
    lhView.setUint16(26, nameBytes.byteLength, true);
    lh.set(nameBytes, 30);

    const cd = new Uint8Array(46 + nameBytes.byteLength);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, flags, true);
    cdView.setUint16(10, method, true);
    cdView.setUint32(20, entry.data.byteLength, true);
    cdView.setUint32(24, entry.data.byteLength, true);
    cdView.setUint16(28, nameBytes.byteLength, true);
    cdView.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    localParts.push(lh, entry.data);
    cdParts.push(cd);
    offset += lh.byteLength + entry.data.byteLength;
  }

  const cdOffset = offset;
  const cdSize = cdParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, cdOffset, true);

  const all = [...localParts, ...cdParts, eocd];
  const out = new Uint8Array(all.reduce((s, p) => s + p.byteLength, 0));
  let pos = 0;
  for (const part of all) {
    out.set(part, pos);
    pos += part.byteLength;
  }
  return out;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("compressPdfBytes", () => {
  it("losslessly FlateDecodes uncompressed PDF streams with exact xref offsets and round-trip integrity", async () => {
    const content = encoder.encode(
      "BT /F1 12 Tf 72 720 Td (Receipt item line) Tj ET\n".repeat(120),
    );
    const pdf = buildClassicPdf([
      { num: 1, body: encoder.encode("<< /Type /Catalog /Pages 2 0 R >>") },
      { num: 2, body: encoder.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>") },
      { num: 3, body: encoder.encode("<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>") },
      { num: 4, body: streamObject("", content) },
    ]);

    const compressed = await compressPdfBytes(pdf);
    expect(compressed.byteLength).toBeLessThan(pdf.byteLength);

    const text = decoder.decode(compressed);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);

    // Verify startxref points directly to xref\n
    const startXrefMatch = /startxref\n(\d+)\n%%EOF/.exec(text);
    expect(startXrefMatch).not.toBeNull();
    const xrefOffset = Number(startXrefMatch![1]);
    expect(text.slice(xrefOffset, xrefOffset + 5)).toBe("xref\n");

    // Verify every xref offset points to exact "N 0 obj"
    const xrefBody = text.slice(xrefOffset + 5, text.indexOf("trailer\n", xrefOffset));
    const lines = xrefBody.trim().split("\n").slice(1); // skip "0 5"
    expect(lines[0]).toBe("0000000000 65535 f ");
    for (let objNum = 1; objNum <= 4; objNum++) {
      const off = Number(lines[objNum]!.slice(0, 10));
      expect(text.slice(off, off + 7)).toBe(`${objNum} 0 obj`);
    }

    // Extract object 4 stream and verify zlib.inflateSync recovers original bytes identically
    const obj4Offset = Number(lines[4]!.slice(0, 10));
    const obj4Text = text.slice(obj4Offset, xrefOffset);
    expect(obj4Text).toContain("/Filter /FlateDecode");
    const lengthMatch = /\/Length (\d+)/.exec(obj4Text);
    expect(lengthMatch).not.toBeNull();
    const compressedLen = Number(lengthMatch![1]);
    const streamMarker = text.indexOf("stream\n", obj4Offset) + 7;
    const rawCompressedStream = compressed.subarray(streamMarker, streamMarker + compressedLen);
    expect(new Uint8Array(inflateSync(rawCompressedStream))).toEqual(content);
  });

  it("recompresses eligible embedded /DCTDecode JPEG images via callback and updates dimensions and xref", async () => {
    const fakeLargeJpeg = new Uint8Array(80 * 1024);
    fakeLargeJpeg.set([0xff, 0xd8, 0xff, 0xe0], 0);
    const smallerJpeg = new Uint8Array(20 * 1024);
    smallerJpeg.set([0xff, 0xd8, 0xff, 0xe0], 0);

    const pdf = buildClassicPdf([
      { num: 1, body: encoder.encode("<< /Type /Catalog /Pages 2 0 R >>") },
      {
        num: 2,
        body: streamObject(
          "/Type /XObject /Subtype /Image /Width 3200 /Height 2400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",
          fakeLargeJpeg,
        ),
      },
      {
        // Masked image MUST be skipped by JPEG recompression!
        num: 3,
        body: streamObject(
          "/Type /XObject /Subtype /Image /Width 3200 /Height 2400 /ColorSpace /DeviceRGB /SMask 4 0 R /Filter /DCTDecode",
          fakeLargeJpeg,
        ),
      },
    ]);

    const callback = vi.fn(async () => ({ bytes: smallerJpeg, width: 1600, height: 1200 }));
    const compressed = await compressPdfBytes(pdf, { recompressJpeg: callback });
    expect(callback).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledWith(expect.any(Uint8Array), 3200, 2400);
    expect(compressed.byteLength).toBeLessThan(pdf.byteLength);

    const text = decoder.decode(compressed);
    expect(text).toContain("/Width 1600");
    expect(text).toContain("/Height 1200");
    expect(text).toContain(`/Length ${smallerJpeg.byteLength}`);
  });

  it("skips rewriting encrypted, digitally signed, xref-stream, and incremental PDFs", async () => {
    const repeatable = encoder.encode("A".repeat(4000));
    const encrypted = buildClassicPdf(
      [
        { num: 1, body: encoder.encode("<< /Type /Catalog >>") },
        { num: 2, body: streamObject("", repeatable) },
      ],
      "/Encrypt 9 0 R ",
    );
    const signed = buildClassicPdf([
      { num: 1, body: encoder.encode("<< /Type /Sig /ByteRange [0 10 20 30] >>") },
      { num: 2, body: streamObject("", repeatable) },
    ]);
    const xrefStream = buildClassicPdf([
      { num: 1, body: encoder.encode("<< /Type /XRef /W [1 2 1] >>") },
      { num: 2, body: streamObject("", repeatable) },
    ]);
    const basePdf = buildClassicPdf([
      { num: 1, body: encoder.encode("<< /Type /Catalog >>") },
      { num: 2, body: streamObject("", repeatable) },
    ]);
    const incremental = new Uint8Array([...basePdf, ...encoder.encode("\nstartxref\n12\n%%EOF\n")]);

    expect(await compressPdfBytes(encrypted)).toEqual(encrypted);
    expect(await compressPdfBytes(signed)).toEqual(signed);
    expect(await compressPdfBytes(xrefStream)).toEqual(xrefStream);
    expect(await compressPdfBytes(incremental)).toEqual(incremental);
  });

  it("never inflates an already-compressed or tiny PDF", async () => {
    const alreadyFiltered = buildClassicPdf([
      { num: 1, body: encoder.encode("<< /Type /Catalog >>") },
      { num: 2, body: streamObject("/Filter /FlateDecode", new Uint8Array([1, 2, 3, 4])) },
    ]);
    const result = await compressPdfBytes(alreadyFiltered);
    expect(result).toEqual(alreadyFiltered);
  });
});

describe("compressZipBytes & compressUploadFile", () => {
  it("deflates stored ZIP entries cleanly with exact offsets and round-trip integrity", async () => {
    const payload = encoder.encode("Row,Student,Amount\n".repeat(400));
    const zip = buildZip([
      { name: "data.csv", data: payload, method: 0 },
      { name: "small.txt", data: encoder.encode("hi"), method: 0 },
    ]);

    const compressed = await compressZipBytes(zip);
    expect(compressed.byteLength).toBeLessThan(zip.byteLength);

    const view = new DataView(compressed.buffer, compressed.byteOffset, compressed.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(8); // deflated
    const compSize = view.getUint32(18, true);
    const nameLen = view.getUint16(26, true);
    const extraLen = view.getUint16(28, true);
    const deflatedSlice = compressed.subarray(
      30 + nameLen + extraLen,
      30 + nameLen + extraLen + compSize,
    );
    expect(new Uint8Array(inflateRawSync(deflatedSlice))).toEqual(payload);

    // Verify EOCD points to valid Central Directory with updated local header offsets
    const eocdOffset = compressed.byteLength - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    expect(view.getUint32(cdOffset, true)).toBe(0x02014b50);
  });

  it("skips encrypted or data-descriptor ZIP entries safely", async () => {
    const payload = encoder.encode("secret ".repeat(300));
    const encryptedZip = buildZip([{ name: "locked.txt", data: payload, flags: 0x0001 }]);
    const descriptorZip = buildZip([{ name: "streamed.txt", data: payload, flags: 0x0008 }]);
    expect(await compressZipBytes(encryptedZip)).toEqual(encryptedZip);
    expect(await compressZipBytes(descriptorZip)).toEqual(descriptorZip);
  });

  it("routes PDF, archive, text, and unknown files appropriately and rejects > 25 MB raw", async () => {
    const content = encoder.encode("BT (Annual Council Report) Tj ET\n".repeat(150));
    const pdfBytes = buildClassicPdf([
      { num: 1, body: encoder.encode("<< /Type /Catalog >>") },
      { num: 2, body: streamObject("", content) },
    ]);
    const pdfResult = await compressUploadFile(
      new File([pdfBytes], "report.pdf", { type: "application/pdf" }),
    );
    expect(pdfResult.kind).toBe("pdf");
    expect(pdfResult.compressed).toBe(true);
    expect(pdfResult.file.size).toBeLessThan(pdfBytes.byteLength);

    const zipBytes = buildZip([{ name: "sheet.xml", data: encoder.encode("<row/>".repeat(500)) }]);
    const xlsxResult = await compressUploadFile(
      new File([zipBytes], "budget.xlsx", {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    expect(xlsxResult.kind).toBe("archive");
    expect(xlsxResult.compressed).toBe(true);
    expect(xlsxResult.file.size).toBeLessThan(zipBytes.byteLength);

    const csvFile = new File(["id,name   \r\n1,Alice   \r\n2,Bob   \r\n"], "roster.csv", {
      type: "text/csv",
    });
    const csvResult = await compressUploadFile(csvFile);
    expect(csvResult.kind).toBe("text");
    expect(csvResult.compressed).toBe(true);
    expect(await csvResult.file.text()).toBe("id,name\n1,Alice\n2,Bob\n");

    const binary = new File([new Uint8Array([1, 2, 3, 4])], "blob.bin", {
      type: "application/octet-stream",
    });
    const otherResult = await compressUploadFile(binary);
    expect(otherResult.kind).toBe("other");
    expect(otherResult.compressed).toBe(false);
    expect(otherResult.file).toBe(binary);

    const oversized = new File([new Uint8Array(MAX_RAW_UPLOAD_BYTES + 1)], "huge.pdf", {
      type: "application/pdf",
    });
    await expect(compressUploadFile(oversized)).rejects.toThrow(/25 MB/);
  });
});

describe("uploadDocument & exportCrop compression integration", () => {
  it("compresses an over-10-MB HEIC image to < 1 MB WebP BEFORE validating and uploading chunks", async () => {
    const close = vi.fn();
    const ctx = { drawImage: vi.fn(), fillRect: vi.fn(), globalCompositeOperation: "source-over" };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: vi.fn((done: BlobCallback, type: string) =>
        done(new Blob([new Uint8Array(120 * 1024)], { type })),
      ),
    };
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 3000, height: 2000, close }),
    );
    vi.stubGlobal("document", { createElement: () => canvas });

    const sentHeaders: Record<string, string> = {};
    const sentUrls: string[] = [];
    class MockXhr {
      upload: { onprogress?: (e: ProgressEvent) => void } = {};
      status = 201;
      response = {
        ok: true,
        data: {
          id: "doc-1",
          name: "receipt.webp",
          type: "image/webp",
          bytes: 120 * 1024,
          isPublic: false,
          wasPublic: false,
          removing: false,
        },
      };
      responseType = "";
      timeout = 0;
      onload?: () => void;
      open(_method: string, url: string) {
        sentUrls.push(url);
      }
      setRequestHeader(k: string, v: string) {
        sentHeaders[k] = v;
      }
      send() {
        this.onload?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", MockXhr);

    const stages: string[] = [];
    const largeHeic = new File([new Uint8Array(12 * 1024 * 1024)], "receipt.heic", {
      type: "image/heic",
    });
    const uploaded = await uploadDocument(
      { section: "projects", id: "p1", projectId: "P1", termId: "A" },
      "upload-1",
      largeHeic,
      vi.fn(),
      (stage) => stages.push(stage),
    );
    expect(stages).toEqual(["compressing", "uploading"]);
    expect(sentHeaders["Content-Type"]).toBe("image/webp");
    expect(sentUrls[0]).toContain("name=receipt.webp");
    expect(uploaded.type).toBe("image/webp");
  });

  it("steps WebP quality in exportCrop so officer portraits stay strictly under 1 MB", async () => {
    const qualities: number[] = [];
    const ctx = { drawImage: vi.fn(), fillRect: vi.fn(), globalCompositeOperation: "source-over" };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: vi.fn((done: BlobCallback, type: string, quality: number) => {
        qualities.push(quality);
        const bytes = quality > 0.72 ? MAX_COMPRESSED_IMAGE_BYTES + 100_000 : 400 * 1024;
        done(new Blob([new Uint8Array(bytes)], { type }));
      }),
    };
    vi.stubGlobal("document", { createElement: () => canvas });

    const cropped = await exportCrop(
      { image: {} as ImageBitmap, width: 1200, height: 1200, release: vi.fn() },
      { x: 0, y: 0, width: 1200, height: 1200 },
    );
    expect(cropped.type).toBe("image/webp");
    expect(cropped.size).toBeLessThanOrEqual(MAX_COMPRESSED_IMAGE_BYTES);
    expect(qualities).toEqual([0.85, 0.78, 0.7]);
  });
});
