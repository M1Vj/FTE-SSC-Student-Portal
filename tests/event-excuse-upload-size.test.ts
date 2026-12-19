import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { MAX_EXCUSE_FILE_BYTES } from "@/domain/event-excuses";
import { MAX_COMPRESSED_IMAGE_BYTES } from "@/lib/images/compress-image";
import { MAX_RAW_UPLOAD_BYTES } from "@/lib/files/compress-upload";
import { MAX_EXCUSE_BODY, parseExcuseFile } from "@/server/event-attendance/excuse-attachments";
import {
  excuseFileError,
  excuseSubmitBody,
  excuseSubmitError,
} from "@/components/event-attendance/student-excuse";

// Vercel Functions reject request bodies above 4.5 MB with a non-JSON 413.
const VERCEL_BODY_LIMIT = 4_500_000;
const pdf = (size: number) => {
  const bytes = Buffer.alloc(size, 0x20);
  bytes.write("%PDF-", 0);
  bytes.write("%%EOF", size - 5);
  return bytes;
};

describe("FSEC-02 excuse attachments fit the deployment body cap", () => {
  it("caps files at 3 MiB on the client and the server", () => {
    expect(MAX_EXCUSE_FILE_BYTES).toBe(3 * 1024 * 1024);
    expect(() =>
      parseExcuseFile({
        contentType: "application/pdf",
        base64: pdf(MAX_EXCUSE_FILE_BYTES).toString("base64"),
      }),
    ).not.toThrow();
    expect(() =>
      parseExcuseFile({
        contentType: "application/pdf",
        base64: pdf(MAX_EXCUSE_FILE_BYTES + 1).toString("base64"),
      }),
    ).toThrow(/3 MiB/);
    const bigPdf = new File([new Uint8Array(MAX_EXCUSE_FILE_BYTES + 1)], "big.pdf", {
      type: "application/pdf",
    });
    expect(excuseFileError(bigPdf, true)).toBe("");
    expect(excuseFileError(bigPdf)).toBe(
      "This file is over 3 MB. Choose a smaller PDF, JPG, PNG or WebP.",
    );
    const overRawCap = new File([new Uint8Array(MAX_RAW_UPLOAD_BYTES + 1)], "huge.pdf", {
      type: "application/pdf",
    });
    expect(excuseFileError(overRawCap, true)).toContain("over 25 MB");
    const svg = new File(["<svg/>"], "bad.svg", { type: "image/svg+xml" });
    expect(excuseFileError(svg, true)).toContain("SVG");
    const largeImage = new File([new Uint8Array(MAX_COMPRESSED_IMAGE_BYTES + 1)], "big.heic", {
      type: "image/heic",
    });
    expect(excuseFileError(largeImage, true)).toBe("");
    const overOneMbWebp = new File([new Uint8Array(MAX_COMPRESSED_IMAGE_BYTES + 1)], "big.webp", {
      type: "image/webp",
    });
    expect(excuseFileError(overOneMbWebp)).toContain("over 1 MB");
    const max = new File([new Uint8Array(MAX_EXCUSE_FILE_BYTES)], "max.pdf", {
      type: "application/pdf",
    });
    expect(excuseFileError(max)).toBe("");
  });

  it("Given the largest allowed file and longest fields, the serialized body stays under 4.5 MB and the server limit", () => {
    const body = excuseSubmitBody({
      noticeVersion: "v".repeat(200),
      attachmentRetentionDays: 3650,
      consent: true,
      website: "",
      studentId: "S".repeat(64),
      name: "N".repeat(120),
      sessionIds: Array.from({ length: 16 }, () => randomUUID()),
      reason: "R".repeat(4000),
      attachment: {
        base64: pdf(MAX_EXCUSE_FILE_BYTES).toString("base64"),
        contentType: "application/pdf",
      },
    });
    const size = Buffer.byteLength(body);
    expect(size).toBeLessThan(VERCEL_BODY_LIMIT);
    expect(size).toBeLessThanOrEqual(MAX_EXCUSE_BODY);
    expect(MAX_EXCUSE_BODY).toBeLessThan(VERCEL_BODY_LIMIT);
  });

  it("Given a platform 413 with a non-JSON body, the student sees a plain size message", () => {
    expect(excuseSubmitError(413, {})).toBe(
      "This file is too large to send. Choose a PDF, JPG, PNG or WebP under 3 MB, or submit without a file.",
    );
    expect(excuseSubmitError(400, { error: "Excuse reason is required." })).toBe(
      "Excuse reason is required.",
    );
    expect(excuseSubmitError(502, {})).toBe("We couldn't send your excuse. Try again.");
  });

  it("states the same maximum in the form copy, the API docs and the SQL size guard", () => {
    const form = readFileSync("src/components/event-attendance/student-excuse.tsx", "utf8");
    expect(form).toContain(
      "PDF (up to 3 MB, auto-compressed) or any image (auto-compressed under 1 MB WebP).",
    );
    expect(form).not.toMatch(/\b5 MB/);
    const sql = readFileSync(
      "supabase/migrations/20261025000101_event_excuse_review_fixes.sql",
      "utf8",
    );
    expect(sql).toContain("between 1 and 3145728");
    expect(sql).toMatch(/file_size_limit=3145728/);
    expect(readFileSync("docs/features/event-attendance-upgrade-api.md", "utf8")).toContain(
      "Decoded max 3 MiB",
    );
  });
});
