import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  DOCUMENT_ID,
  DOCUMENT_CHUNK_BYTES,
  DOCUMENT_LINK_SECONDS,
  DOCUMENT_SIZE_ERROR,
  DOCUMENT_TYPE_ERROR,
  DOCUMENT_TYPES,
  isDocumentMime,
  MAX_DOCUMENT_BYTES,
  type DocumentMime,
  type PublishedDocument,
} from "@/domain/document-uploads";
import { isWebpFile, photoType } from "@/domain/officer-portrait";
import { compressPdfBytes } from "@/lib/files/compress-pdf";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import { getDataMode } from "./data-mode";

export const DOCUMENT_BUCKET = "council-documents";
export { DOCUMENT_LINK_SECONDS };
export const DOCUMENT_OBJECT_PATH =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/;

const shared = globalThis as typeof globalThis & {
  fteDocumentObjects?: Map<string, Uint8Array<ArrayBuffer>>;
  fteDocumentSigningKey?: Buffer;
  fteDocumentReturnHolds?: Set<string>;
};
const objects = (shared.fteDocumentObjects ??= new Map());
const returnHolds = (shared.fteDocumentReturnHolds ??= new Set());

export function hasSandboxDocumentBytes(path: string) {
  return objects.has(path);
}

export function takeSandboxDocumentBytes(path: string) {
  returnHolds.add(path);
  const bytes = objects.get(path);
  if (!bytes) return;
  objects.delete(path);
  return () => {
    if (objects.has(path)) throw new Error("A file already exists at this path.");
    objects.set(path, bytes);
    returnHolds.delete(path);
  };
}

export class DocumentError extends Error {
  constructor(
    message: string,
    readonly code: "invalid_input" | "not_found" | "forbidden" | "conflict" | "upstream_error",
  ) {
    super(message);
  }
}

export function documentBackend() {
  const env = getSupabaseEnv();
  const key = readServiceRoleKey();
  if (!env || !key) throw new DocumentError("Document storage is unavailable.", "upstream_error");
  return {
    base: env.url.replace(/\/+$/, ""),
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  };
}

export async function readDocumentChunk(request: Request) {
  const declared = request.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > DOCUMENT_CHUNK_BYTES))
    throw new DocumentError(DOCUMENT_SIZE_ERROR, "invalid_input");
  if (!isDocumentMime(declared) || !request.body)
    throw new DocumentError(DOCUMENT_TYPE_ERROR, "invalid_input");

  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > DOCUMENT_CHUNK_BYTES) {
        await reader.cancel();
        throw new DocumentError(DOCUMENT_SIZE_ERROR, "invalid_input");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return { bytes, type: declared };
}

export function validateDocumentBytes(
  bytes: Uint8Array<ArrayBuffer>,
  declared: DocumentMime,
  prefixOnly = false,
) {
  if (bytes.byteLength > MAX_DOCUMENT_BYTES)
    throw new DocumentError(DOCUMENT_SIZE_ERROR, "invalid_input");
  const pdf = [37, 80, 68, 70, 45].every((byte, index) => bytes[index] === byte);
  const actual = pdf ? "application/pdf" : photoType(bytes)?.mime;
  if (declared !== actual || (!prefixOnly && actual === "image/webp" && !isWebpFile(bytes)))
    throw new DocumentError(DOCUMENT_TYPE_ERROR, "invalid_input");
  return { bytes, type: declared };
}

export async function compressDocumentBytes(
  bytes: Uint8Array<ArrayBuffer>,
  type: DocumentMime,
): Promise<Uint8Array<ArrayBuffer>> {
  return type === "application/pdf" ? compressPdfBytes(bytes) : bytes;
}

export function safeDocumentName(raw: string, type: DocumentMime): string {
  const stem = raw
    .normalize("NFKC")
    .split(/[\\/]/u)
    .at(-1)!
    .replace(/\.[^.]*$/u, "")
    .replace(/[\p{C}<>:"|?*]/gu, "")
    .trim()
    .replace(/^\.+|\.+$/gu, "");
  return `${Array.from(stem).slice(0, 160).join("") || "Document"}.${DOCUMENT_TYPES[type].extension}`;
}

export function documentObjectPath({ id, type }: Pick<PublishedDocument, "id" | "type">): string {
  if (!DOCUMENT_ID.test(id)) throw new DocumentError("Document was not found.", "not_found");
  return `${id}.${DOCUMENT_TYPES[type].extension}`;
}

async function storage(path: string, init: RequestInit) {
  const backend = documentBackend();
  return fetch(`${backend.base}/storage/v1/object/${path}`, {
    ...init,
    headers: { ...backend.headers, ...init.headers },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
}

export async function storeDocumentBytes(
  document: PublishedDocument,
  bytes: Uint8Array<ArrayBuffer>,
) {
  const path = documentObjectPath(document);
  if (getDataMode() === "sandbox") {
    if (objects.has(path))
      throw new DocumentError("This upload has already been used.", "conflict");
    objects.set(path, bytes);
    return;
  }
  const response = await storage(`${DOCUMENT_BUCKET}/${path}`, {
    method: "POST",
    headers: { "Content-Type": document.type, "x-upsert": "false" },
    body: bytes,
  });
  if (!response.ok) throw new DocumentError("The file could not be stored.", "upstream_error");
}

export async function removeDocumentBytes(path: string, mode = getDataMode()) {
  if (!DOCUMENT_OBJECT_PATH.test(path)) return;
  if (mode === "sandbox") {
    objects.delete(path);
    return;
  }
  const response = await storage(DOCUMENT_BUCKET, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [path] }),
  });
  if (!response.ok && response.status !== 404)
    throw new DocumentError(
      "The file could not be removed from storage. Retry removal.",
      "upstream_error",
    );
}

function sandboxSignature(path: string, name: string, expires: string) {
  const key = (shared.fteDocumentSigningKey ??= randomBytes(32));
  return createHmac("sha256", key)
    .update(JSON.stringify([path, name, expires]))
    .digest("hex");
}

// A download is a full-page navigation, including when a copied link has
// expired. Keep this page independent of the application and its data sources.
export function documentDownloadFailure(status: 404 | 503) {
  const temporary = status === 503;
  const title = temporary ? "Download temporarily unavailable" : "Document unavailable";
  const message = temporary
    ? "We couldn’t start the download. Try again in a moment."
    : "This link may have expired or the file may no longer be public. Go back to the document list and refresh it to see the latest files.";
  return new Response(
    `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | FTE-SSC</title>
<style>
body{margin:0;color:#172b36;background:#f7faf9;font:1rem/1.6 system-ui,sans-serif}
main{max-width:34rem;margin:10vh auto;padding:1.5rem}
h1{font-size:1.6rem;line-height:1.25}
a{display:inline-block;color:#005b50;padding:.75rem 0;margin-right:1.25rem;font-weight:600}
</style></head>
<body><main><h1>${title}</h1><p>${message}</p>
${temporary ? '<a href="">Try again</a>' : ""}
<a href="/">Return to the public board</a></main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}

export function sandboxDocumentResponse(path: string, url: URL): Response {
  const notFound = () => documentDownloadFailure(404);
  if (getDataMode() !== "sandbox") return notFound();
  const name = url.searchParams.get("download");
  const expires = url.searchParams.get("expires");
  const signature = url.searchParams.get("signature");
  if (
    !name ||
    !expires ||
    !signature ||
    !/^\d+$/.test(expires) ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    return notFound();
  if (
    Number(expires) <= Math.floor(Date.now() / 1000) ||
    !timingSafeEqual(
      Buffer.from(signature, "hex"),
      Buffer.from(sandboxSignature(path, name, expires), "hex"),
    )
  )
    return notFound();
  const bytes = objects.get(path);
  const type = Object.entries(DOCUMENT_TYPES).find(([, value]) =>
    path.endsWith(`.${value.extension}`),
  )?.[0];
  if (!bytes || !type || returnHolds.has(path)) return notFound();
  return new Response(bytes, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16)}`)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function signDocument(document: PublishedDocument) {
  const path = documentObjectPath(document);
  if (getDataMode() === "sandbox") {
    if (!objects.has(path) || returnHolds.has(path))
      throw new DocumentError("Document was not found.", "not_found");
    const expires = String(Math.floor(Date.now() / 1000) + DOCUMENT_LINK_SECONDS);
    const query = new URLSearchParams({
      expires,
      download: document.name,
      signature: sandboxSignature(path, document.name, expires),
    });
    return `/api/sandbox/council-documents/${path}?${query}`;
  }
  const response = await storage(`sign/${DOCUMENT_BUCKET}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: DOCUMENT_LINK_SECONDS }),
  });
  if (!response.ok) throw new DocumentError("The download is unavailable.", "upstream_error");
  const { signedURL } = (await response.json()) as { signedURL?: string };
  const expected = `/object/sign/${DOCUMENT_BUCKET}/${path}?`;
  if (!signedURL?.startsWith(expected))
    throw new DocumentError("The download is unavailable.", "upstream_error");
  const url = new URL(`${documentBackend().base}/storage/v1${signedURL}`);
  url.searchParams.set("download", document.name);
  return url.toString();
}
