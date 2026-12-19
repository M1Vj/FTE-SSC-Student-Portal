import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import inventory from "../src/domain/withheld-document-assets.json";

const repoRoot = path.resolve(import.meta.dirname, "..");
const documentsDir = path.join(repoRoot, "public", "documents");
const fixtureSources = [
  path.join(repoRoot, "src", "domain", "fixture.ts"),
  path.join(repoRoot, "src", "domain", "public-board-fixture.ts"),
];

const withheldPaths = new Set(inventory.files.map((file) => file.urlPath));
const pdfPaths = (existsSync(documentsDir) ? readdirSync(documentsDir) : [])
  .filter((fileName) => fileName.toLowerCase().endsWith(".pdf"))
  .sort()
  .map((fileName) => path.join(documentsDir, fileName));

function assertPdfStructure(pdfPath: string): void {
  const rawPdf = readFileSync(pdfPath);
  const text = rawPdf.toString("latin1");
  if (!text.startsWith("%PDF-")) throw new Error("missing PDF header");
  if (!/%%EOF\s*$/.test(text)) throw new Error("missing PDF EOF marker");
  if (!text.includes("/Type /Catalog")) throw new Error("missing PDF catalog");
  if (!text.includes("/Type /Pages")) throw new Error("missing PDF page tree");
  if (!text.includes("/Type /Page")) throw new Error("missing PDF page object");
}

describe("public document source inventory", () => {
  it("keeps fixture references as metadata without requiring withheld files to exist", () => {
    const referencedFiles = new Set<string>();

    for (const sourcePath of fixtureSources) {
      const source = readFileSync(sourcePath, "utf8");
      for (const match of source.matchAll(/\/documents\/([A-Za-z0-9._-]+\.pdf)/g)) {
        referencedFiles.add(match[1]);
      }
    }

    expect(referencedFiles.size).toBeGreaterThan(0);
    for (const fileName of referencedFiles) {
      const pdfPath = path.join(documentsDir, fileName);
      if (withheldPaths.has(`/documents/${fileName}`)) {
        expect(existsSync(pdfPath), `${fileName} must remain withheld`).toBe(false);
      } else {
        expect(existsSync(pdfPath), `${fileName} is not in the reviewed inventory`).toBe(true);
        expect(() => assertPdfStructure(pdfPath), `${fileName} should open as a PDF`).not.toThrow();
      }
    }
  }, 30_000);

  it("keeps all reviewed assets absent while preserving unrelated PDFs", () => {
    expect(inventory.files).toHaveLength(90);
    for (const file of inventory.files) {
      expect(existsSync(path.join(repoRoot, file.path)), file.path).toBe(false);
    }
    for (const pdfPath of pdfPaths)
      expect(() => assertPdfStructure(pdfPath), path.basename(pdfPath)).not.toThrow();
  }, 30_000);

  it("pins the generator to the fixture version manifest", () => {
    const script = readFileSync(
      path.join(repoRoot, "scripts", "generate-mock-documents.mjs"),
      "utf8",
    );
    const expected = script.match(/EXPECTED_FIXTURE_VERSION\s*=\s*"([^"]+)"/)?.[1];
    const manifest = readFileSync(fixtureSources[0], "utf8").match(
      /FIXTURE_VERSION\s*=\s*"([^"]+)"/,
    )?.[1];
    expect(expected).toBeTruthy();
    expect(manifest).toBeTruthy();
    expect(expected).toBe(manifest);
  });
});
