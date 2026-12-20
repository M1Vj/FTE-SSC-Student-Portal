import "server-only";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  MAX_PUBLIC_MEDIA_BYTES,
  MAX_PUBLIC_MEDIA_WIDTH,
  MAX_PUBLIC_MEDIA_PIXELS,
  PUBLIC_MEDIA_PATH,
  type PublicMediaSection,
} from "@/domain/admin-public-media";
import { getSupabaseEnv, hasAnySupabaseConfiguration } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import { photoType } from "@/domain/officer-portrait";
// Next.js's pinned package.json version uses this vendored image header parser in its optimizer.
// Keep the fixture tests when upgrading Next.js; this is an internal API, not a decoder.
import { getImageSize } from "next/dist/server/image-optimizer/get-image-size";

export const PUBLIC_MEDIA_BUCKET = "admin-public-media";
export class PublicMediaError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** Bounded stream reading, including requests without a truthful Content-Length. */
export async function readPublicMedia(request: Request): Promise<Uint8Array> {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_PUBLIC_MEDIA_BYTES))
    throw new PublicMediaError("Choose an image no larger than 200 KiB.", 413);
  if (!request.body) throw new PublicMediaError("Choose an image.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > MAX_PUBLIC_MEDIA_BYTES) {
        await reader.cancel();
        throw new PublicMediaError("Choose an image no larger than 200 KiB.", 413);
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new PublicMediaError("Choose a nonempty image.");
  return new Uint8Array(Buffer.concat(chunks));
}

/** Container/header checks, not a full image decoder or malware scan. */
export function publicMediaType(bytes: Uint8Array, declared: string | null) {
  const type = photoType(bytes);
  const bad = () => {
    throw new PublicMediaError(
      "Choose a valid JPG, PNG or WebP image whose contents match its type.",
    );
  };
  if (!type || declared !== type.mime || !bytes.length || bytes.length > MAX_PUBLIC_MEDIA_BYTES)
    return bad();
  if (
    type.ext === "jpg" &&
    (bytes.length < 4 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217)
  )
    return bad();
  if (type.ext === "png") {
    const b = Buffer.from(bytes);
    if (
      bytes.length < 45 ||
      b.toString("ascii", 12, 16) !== "IHDR" ||
      b.readUInt32BE(8) !== 13 ||
      !b.readUInt32BE(16) ||
      !b.readUInt32BE(20) ||
      b.toString("ascii", bytes.length - 8, bytes.length - 4) !== "IEND"
    )
      return bad();
  }
  if (type.ext === "webp" && Buffer.from(bytes).readUInt32LE(4) + 8 !== bytes.length) return bad();
  return type;
}
export async function validatePublicMediaDimensions(bytes: Uint8Array) {
  try {
    const { width, height } = await getImageSize(Buffer.from(bytes));
    if (
      !width ||
      !height ||
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width > MAX_PUBLIC_MEDIA_WIDTH ||
      height > 8192 ||
      width * height > MAX_PUBLIC_MEDIA_PIXELS
    )
      throw new Error("dimensions");
  } catch {
    throw new PublicMediaError(
      "Choose an image no wider than 1440 pixels and no taller than 8192 pixels (up to 12 megapixels).",
    );
  }
}
function sandboxRoot() {
  const scope = createHash("sha256").update(process.cwd()).digest("hex").slice(0, 16);
  return join(tmpdir(), "fte-admin-public-media", scope);
}
async function sandboxWrite(path: string, bytes: Uint8Array) {
  // Development fixture storage only; the public route and writer both refuse production.
  if (process.env.NODE_ENV === "production" || hasAnySupabaseConfiguration())
    throw new PublicMediaError("Public image storage is unavailable.", 503);
  const root = sandboxRoot();
  await mkdir(root, { recursive: true });
  let total = 0;
  for (const section of ["events", "payments"]) {
    const directory = join(root, section);
    for (const name of await readdir(directory).catch(() => [] as string[]))
      total += (await stat(join(directory, name))).size;
  }
  if (total + bytes.length > 64 * 1024 * 1024)
    throw new PublicMediaError("Development image storage is full.", 503);
  await mkdir(join(root, path.split("/")[0]!), { recursive: true });
  await writeFile(join(root, path), bytes, { flag: "wx", mode: 0o600 });
}
export async function savePublicMedia(
  section: PublicMediaSection,
  bytes: Uint8Array,
  declared: string | null,
): Promise<string> {
  if (section !== "events" && section !== "payments")
    throw new PublicMediaError("Unknown image section.");
  const type = publicMediaType(bytes, declared);
  await validatePublicMediaDimensions(bytes);
  const path = `${section}/${randomUUID()}.${type.ext}`;
  const env = getSupabaseEnv();
  const key = readServiceRoleKey();
  if (!env || !key) {
    await sandboxWrite(path, bytes);
    return `/api/sandbox/admin-media/${path}`;
  }
  const response = await fetch(
    `${env.url.replace(/\/+$/, "")}/storage/v1/object/${PUBLIC_MEDIA_BUCKET}/${path}`,
    {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": type.mime,
        "x-upsert": "false",
      },
      body: new Uint8Array(bytes),
    },
  );
  if (!response.ok)
    throw new PublicMediaError(
      "Public image storage is unavailable. Your existing image has not changed.",
      503,
    );
  return `${env.url.replace(/\/+$/, "")}/storage/v1/object/public/${PUBLIC_MEDIA_BUCKET}/${path}`;
}
export async function readSandboxPublicMedia(path: string): Promise<Uint8Array | null> {
  if (
    process.env.NODE_ENV === "production" ||
    hasAnySupabaseConfiguration() ||
    !PUBLIC_MEDIA_PATH.test(path)
  )
    return null;
  try {
    return new Uint8Array(await readFile(join(sandboxRoot(), path)));
  } catch {
    return null;
  }
}

export async function takeSandboxPublicMedia(path: string) {
  const bytes = await readSandboxPublicMedia(path);
  if (!bytes) return;
  await unlink(join(sandboxRoot(), path));
  return () => sandboxWrite(path, bytes);
}
