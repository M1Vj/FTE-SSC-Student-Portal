import "server-only";

import { createHash } from "node:crypto";
import {
  DOCUMENT_CHUNK_BYTES,
  DOCUMENT_ID,
  DOCUMENT_SIZE_ERROR,
  MAX_DOCUMENT_BYTES,
  type DocumentParent,
} from "@/domain/document-uploads";
import { getDataMode } from "./data-mode";
import { DocumentError, validateDocumentBytes, type readDocumentChunk } from "./document-storage";
import { documentRest } from "./document-uploads";

type Stage = {
  key: string;
  size: number;
  bytes: Uint8Array<ArrayBuffer>;
  offset: number;
  expires: number;
};
const globalState = globalThis as typeof globalThis & { fteDocumentStaging?: Map<string, Stage> };
const staged = (globalState.fteDocumentStaging ??= new Map());

export async function acceptDocumentPart(
  params: URLSearchParams,
  scope: DocumentParent & { termId: string },
  name: string,
  actor: string,
  part: Awaited<ReturnType<typeof readDocumentChunk>>,
) {
  const id = params.get("upload");
  const size = Number(params.get("size"));
  const index = Number(params.get("index"));
  if (!id || !DOCUMENT_ID.test(id))
    throw new DocumentError("The upload identifier is invalid.", "invalid_input");
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_DOCUMENT_BYTES)
    throw new DocumentError(DOCUMENT_SIZE_ERROR, "invalid_input");
  const offset = index * DOCUMENT_CHUNK_BYTES;
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    offset >= size ||
    part.bytes.length !== Math.min(DOCUMENT_CHUNK_BYTES, size - offset)
  )
    throw new DocumentError("The upload is incomplete. Try again.", "invalid_input");
  if (size <= DOCUMENT_CHUNK_BYTES)
    return { token: id, upload: validateDocumentBytes(part.bytes, part.type) };
  if (index === 0) validateDocumentBytes(part.bytes, part.type, true);

  const key = createHash("sha256")
    .update(JSON.stringify([scope.section, scope.termId, scope.id, actor, name, part.type]))
    .digest("hex");
  let bytes: Uint8Array<ArrayBuffer> | null;
  if (getDataMode() === "sandbox") {
    const now = Date.now();
    for (const [prior, entry] of staged) if (entry.expires <= now) staged.delete(prior);
    let entry = staged.get(id);
    if (index === 0 && (!entry || (entry.key === key && entry.size === size))) {
      entry = { key, size, bytes: new Uint8Array(size), offset: 0, expires: now + 600_000 };
      staged.set(id, entry);
    }
    if (!entry || entry.key !== key || entry.size !== size || entry.offset !== offset)
      throw new DocumentError("The upload is incomplete. Try again.", "conflict");
    entry.bytes.set(part.bytes, offset);
    entry.offset += part.bytes.length;
    bytes = entry.offset === size ? entry.bytes : null;
    if (bytes) staged.delete(id);
  } else {
    const complete = await documentRest<string | null>("rpc/stage_document_chunk", "POST", {
      p_id: id,
      p_scope: key,
      p_size: size,
      p_index: index,
      p_base64: Buffer.from(
        part.bytes.buffer,
        part.bytes.byteOffset,
        part.bytes.byteLength,
      ).toString("base64"),
    });
    bytes = complete === null ? null : Uint8Array.from(Buffer.from(complete, "base64"));
  }
  return { token: id, upload: bytes ? validateDocumentBytes(bytes, part.type) : null };
}
