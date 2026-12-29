import { createHash, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: vi.fn(async () => ({
    accountId: "primary:synthetic-admin",
    isSuperAdmin: true,
    sections: ["dashboard"],
    email: "admin@example.invalid",
    displayName: "Synthetic Admin",
  })),
}));

import AdminUIKitPage from "../app/(admin)/admin/ui-kit/page";
import { GET as getAdminMedia } from "../app/api/sandbox/admin-media/[section]/[filename]/route";
import { GET as getCouncilDocument } from "../app/api/sandbox/council-documents/[filename]/route";
import { GET as getOfficerPortrait } from "../app/api/sandbox/officer-portraits/[officerId]/[filename]/route";
import {
  documentObjectPath,
  removeDocumentBytes,
  signDocument,
  storeDocumentBytes,
} from "../src/server/admin/document-storage";
import { jpegPhoto } from "./fixtures/officer-photo-bytes";

const SYNTHETIC_PNG = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=",
    "base64",
  ),
);
const SYNTHETIC_PDF_MARKER = "FTE-SYNTHETIC-PRODUCTION-ISOLATION-PDF";
const SYNTHETIC_PDF = new TextEncoder().encode(
  `%PDF-1.4\n%${SYNTHETIC_PDF_MARKER}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`,
);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("production sandbox isolation", () => {
  it.each([
    ["plain UI kit", {}],
    ["roster harness", { rosterHarness: "1" }],
    ["clearance setup harness", { clearanceHarness: "setup" }],
  ])(
    "calls notFound() for authenticated dashboard admin on %s in production",
    async (_label, query) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("FTE_DATA_MODE", "sandbox");
      await expect(
        AdminUIKitPage({
          searchParams: Promise.resolve(query),
        }),
      ).rejects.toThrow("not-found");
    },
  );

  it("returns 404 with zero private bytes from all three /api/sandbox/* handlers in production even when FTE_DATA_MODE=sandbox", async () => {
    const scope = createHash("sha256").update(process.cwd()).digest("hex").slice(0, 16);
    const mediaFilename = `${randomUUID()}.png`;
    const portraitFilename = `${randomUUID()}.jpg`;
    const docId = randomUUID();
    const docRecord = {
      id: docId,
      name: "synthetic-isolation.pdf",
      type: "application/pdf" as const,
      sizeBytes: SYNTHETIC_PDF.byteLength,
      uploadedAt: "2026-12-29T00:00:00.000Z",
    };
    const docFilename = documentObjectPath(docRecord);
    const mediaFile = join(tmpdir(), "fte-admin-public-media", scope, "events", mediaFilename);
    const portraitFile = join(
      tmpdir(),
      "fte-officer-portraits",
      scope,
      "officer-portraits",
      "OFF-001",
      portraitFilename,
    );

    await mkdir(dirname(mediaFile), { recursive: true });
    await mkdir(dirname(portraitFile), { recursive: true });
    await writeFile(mediaFile, SYNTHETIC_PNG, { mode: 0o600 });
    await writeFile(portraitFile, jpegPhoto(), { mode: 0o600 });
    await storeDocumentBytes(docRecord, SYNTHETIC_PDF);
    const validSignedPath = await signDocument(docRecord);

    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("FTE_DATA_MODE", "sandbox");

      const mediaRes = await getAdminMedia(
        new Request(`https://portal.example.test/api/sandbox/admin-media/events/${mediaFilename}`),
        { params: Promise.resolve({ section: "events", filename: mediaFilename }) },
      );
      expect(mediaRes.status).toBe(404);
      expect((await mediaRes.arrayBuffer()).byteLength).toBe(0);

      const portraitRes = await getOfficerPortrait(
        new Request(
          `https://portal.example.test/api/sandbox/officer-portraits/OFF-001/${portraitFilename}`,
        ),
        { params: Promise.resolve({ officerId: "OFF-001", filename: portraitFilename }) },
      );
      expect(portraitRes.status).toBe(404);
      expect((await portraitRes.arrayBuffer()).byteLength).toBe(0);

      const parsedSigned = new URL(`https://portal.example.test${validSignedPath}`);
      const expiredUrl = new URL(parsedSigned.toString());
      expiredUrl.searchParams.set("expires", "1");
      const tamperedUrl = new URL(parsedSigned.toString());
      tamperedUrl.searchParams.set("signature", "0".repeat(64));

      for (const targetUrl of [
        `https://portal.example.test/api/sandbox/council-documents/${docFilename}`,
        parsedSigned.toString(),
        expiredUrl.toString(),
        tamperedUrl.toString(),
      ]) {
        const docRes = await getCouncilDocument(new Request(targetUrl), {
          params: Promise.resolve({ filename: docFilename }),
        });
        expect(docRes.status, targetUrl).toBe(404);
        const bodyText = await docRes.text();
        expect(bodyText).not.toContain("%PDF-");
        expect(bodyText).not.toContain(SYNTHETIC_PDF_MARKER);
      }
    } finally {
      vi.unstubAllEnvs();
      await removeDocumentBytes(docFilename, "sandbox");
      await Promise.all([
        rm(mediaFile, { force: true }).catch(() => {}),
        rm(portraitFile, { force: true }).catch(() => {}),
      ]);
    }
  });
});
