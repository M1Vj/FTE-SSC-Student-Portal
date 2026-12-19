import { expect, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export const syntheticPdfPath = "/documents/synthetic-preview-fixture.pdf";

export async function startPdfFixtureServer() {
  const server = createServer((request, response) => {
    if (request.url !== syntheticPdfPath) {
      response.writeHead(404).end();
      return;
    }
    const pdf = syntheticPdf();
    response.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Length": pdf.length,
      "Content-Disposition": 'inline; filename="synthetic-preview-fixture.pdf"',
      "Cache-Control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : pdf);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    server,
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  };
}

export async function stopPdfFixtureServer(server: Server) {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

// A new, benign one-page PDF generated only in test memory, with byte-correct xref offsets.
export function syntheticPdf() {
  const stream = "BT /F1 18 Tf 40 120 Td (Synthetic PDF preview fixture) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  pdf += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

export async function buildPdfPreviewBundle(): Promise<string> {
  const require = createRequire(import.meta.url);
  const viteRequire = createRequire(require.resolve("vitest/package.json"));
  const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href);
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production"), "process.env": "{}" },
    build: {
      write: false,
      lib: {
        entry: resolve("tests/e2e/helpers/pdf-preview-fixture.tsx"),
        name: "PdfPreviewFixture",
        formats: ["iife"],
      },
    },
    resolve: { alias: { "@": resolve("src") } },
  });
  const output = Array.isArray(result) ? result[0].output : result.output;
  const chunk = output.find((file: { type: string; code?: string }) => file.type === "chunk");
  if (!chunk?.code) throw new Error("Synthetic PDF fixture bundle was not generated.");
  return chunk.code;
}

export async function mountSyntheticPdf(page: Page, bundle: string, origin: string) {
  // Reuse real application CSS; the component and its PDF exist only in this routed test page.
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const styles = await page.locator('link[rel="stylesheet"], style').evaluateAll((nodes) =>
    nodes.map((node) => {
      if (!(node instanceof HTMLLinkElement)) return { markup: node.outerHTML };
      const clone = node.cloneNode(true) as HTMLLinkElement;
      clone.href = node.href;
      return {
        markup: clone.outerHTML,
        url: node.href,
        css: Array.from(node.sheet!.cssRules, (rule) => rule.cssText).join("\n"),
      };
    }),
  );
  // Replay the app's loaded rules so the fixture does not receive dev stylesheet stubs.
  for (const { url, css } of styles) {
    if (url)
      await page.route(url, (route) => route.fulfill({ contentType: "text/css", body: css }));
  }
  await page.route(`${origin}/__test/pdf-preview`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html data-theme="light"><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles.map((style) => style.markup).join("")}</head><body><main class="public-experience reference-shell"><div id="pdf-preview-fixture-root"></div></main></body></html>`,
    }),
  );
  await page.goto(`${origin}/__test/pdf-preview`);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => {
    (window as unknown as { PdfPreviewFixture: { mount: () => void } }).PdfPreviewFixture.mount();
  });
  const trigger = page.getByRole("button", { name: "View synthetic PDF", exact: true });
  const dialog = page.locator("dialog.public-document-viewer-dialog[open]");
  return { dialog, trigger };
}

export async function openSyntheticPdf(page: Page, bundle: string, origin: string) {
  const { dialog, trigger } = await mountSyntheticPdf(page, bundle, origin);
  await trigger.click();
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  return { dialog, trigger };
}
