import "server-only";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import { object } from "@/domain/event-attendance";
import { MAX_EXCUSE_FILE_BYTES, type ExcuseAttachment } from "@/domain/event-excuses";
import { isWebpFile } from "@/domain/officer-portrait";
import { compressPdfBytes } from "@/lib/files/compress-pdf";
import { database } from "./store";

export const MAX_EXCUSE_FILE = MAX_EXCUSE_FILE_BYTES;
export const MAX_EXCUSE_BODY = Math.ceil(MAX_EXCUSE_FILE / 3) * 4 + 32_768;
const globalState = globalThis as typeof globalThis & { __fteExcuseFiles?: Map<string, Buffer> };
const files = (globalState.__fteExcuseFiles ??= new Map());
export function parseExcuseFile(
  value: unknown,
): { contentType: ExcuseAttachment["contentType"]; bytes: Buffer } | undefined {
  if (value === undefined || value === null) return;
  const input = object(value);
  if (
    typeof input.base64 !== "string" ||
    input.base64.length > Math.ceil(MAX_EXCUSE_FILE / 3) * 4 ||
    /[^A-Za-z0-9+/=]/.test(input.base64)
  )
    throw new Error("Attach a PDF, PNG, JPEG or WebP up to 3 MiB.");
  const bytes = Buffer.from(input.base64, "base64");
  if (bytes.toString("base64") !== input.base64) throw new Error("Invalid attachment encoding.");
  const type = input.contentType;
  const valid =
    type === "application/pdf"
      ? bytes.subarray(0, 5).toString() === "%PDF-" &&
        bytes.subarray(-1024).includes(Buffer.from("%%EOF"))
      : type === "image/png"
        ? bytes.length >= 24 &&
          bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : type === "image/jpeg"
          ? bytes.length >= 4 &&
            bytes[0] === 255 &&
            bytes[1] === 216 &&
            bytes[2] === 255 &&
            bytes[bytes.length - 2] === 255 &&
            bytes[bytes.length - 1] === 217
          : type === "image/webp" && isWebpFile(bytes);
  if (!valid || !bytes.length || bytes.length > MAX_EXCUSE_FILE)
    throw new Error(
      "Attach a PDF, PNG, JPEG or WebP up to 3 MiB. File contents must match its type.",
    );
  return { bytes, contentType: type as ExcuseAttachment["contentType"] };
}
export async function compressExcuseFile(file: {
  contentType: ExcuseAttachment["contentType"];
  bytes: Buffer;
}): Promise<{ contentType: ExcuseAttachment["contentType"]; bytes: Buffer }> {
  if (file.contentType !== "application/pdf") return file;
  const compressed = await compressPdfBytes(file.bytes);
  return compressed.byteLength < file.bytes.byteLength
    ? { contentType: file.contentType, bytes: Buffer.from(compressed) }
    : file;
}
async function storage(key: string, method: string, bytes?: Buffer, contentType?: string) {
  if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(key)) throw new Error("Attachment is unavailable.");
  const env = getSupabaseEnv();
  const serviceKey = readServiceRoleKey();
  if (!env || !serviceKey) throw new Error("Attendance storage is unavailable.");
  const response = await fetch(
    `${env.url.replace(/\/+$/, "")}/storage/v1/object/event-attendance-excuses/${key}`,
    {
      method,
      cache: "no-store",
      redirect: "error",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        ...(contentType ? { "Content-Type": contentType } : {}),
      },
      ...(bytes ? { body: new Uint8Array(bytes) } : {}),
    },
  );
  if (!response.ok && !(method === "DELETE" && response.status === 404))
    throw new Error("Attendance storage is unavailable.");
  return response;
}
export async function putExcuseFile(attachment: ExcuseAttachment, bytes: Buffer) {
  if (database()) {
    await storage(attachment.key, "POST", bytes, attachment.contentType);
    return;
  }
  if ([...files.values()].reduce((size, b) => size + b.length, 0) + bytes.length > 64 * 1024 * 1024)
    throw new Error("Attachment storage is full. Ask an officer at the desk.");
  files.set(attachment.key, Buffer.from(bytes));
}
export async function getExcuseFile(attachment: ExcuseAttachment) {
  if (database()) return new Uint8Array(await (await storage(attachment.key, "GET")).arrayBuffer());
  const bytes = files.get(attachment.key);
  if (!bytes) throw new Error("Attachment is unavailable.");
  return new Uint8Array(bytes);
}
export async function deleteExcuseFile(attachment: ExcuseAttachment) {
  if (database()) await storage(attachment.key, "DELETE");
  else removeSandboxExcuseFile(attachment.key);
}

export function removeSandboxExcuseFile(key: string) {
  files.delete(key);
}

export function hasSandboxExcuseFile(key: string) {
  return files.has(key);
}

export function takeSandboxExcuseFile(key: string) {
  const bytes = files.get(key);
  if (!bytes) return;
  files.delete(key);
  return () => {
    if (files.has(key)) throw new Error("A file already exists at this path.");
    files.set(key, bytes);
  };
}
