import "server-only";

import { PUBLIC_MEDIA_PATH } from "@/domain/admin-public-media";
import { isOfficerPortraitPath } from "@/domain/officer-portrait";
import {
  hasSandboxExcuseFile,
  takeSandboxExcuseFile,
} from "@/server/event-attendance/excuse-attachments";
import { paymentSandbox } from "@/server/payments/store";
import {
  DOCUMENT_BUCKET,
  DOCUMENT_OBJECT_PATH,
  hasSandboxDocumentBytes,
  takeSandboxDocumentBytes,
} from "./document-storage";
import { readSandboxPortrait, takeSandboxOfficerPortrait } from "./officer-portraits";
import {
  PUBLIC_MEDIA_BUCKET,
  readSandboxPublicMedia,
  takeSandboxPublicMedia,
} from "./public-media";
import type { SandboxTrashBytes } from "./sandbox-trash";
import type { TrashKind } from "./trash-types";

const UUID_SEGMENT = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const PATH_PAIR = `${UUID_SEGMENT}/${UUID_SEGMENT}`;
const PROOF_PATH = new RegExp(`^${PATH_PAIR}\\.(png|jpg|webp|pdf)$`);
const EXCUSE_PATH = new RegExp(`^${PATH_PAIR}$`);
const PROOF_BUCKET = "council-payment-proofs";
const EXCUSE_BUCKET = "event-attendance-excuses";

export function isTrashObjectPath(bucket: string, path: string, kind?: TrashKind) {
  const foundation =
    !kind ||
    kind === "term" ||
    ["event", "project", "expense", "record", "meeting", "officer", "message"].includes(kind);
  if (bucket === "officer-portraits")
    return foundation && isOfficerPortraitPath(`${bucket}/${path}`, path.split("/")[0] ?? "");
  if (bucket === PUBLIC_MEDIA_BUCKET)
    return (
      PUBLIC_MEDIA_PATH.test(path) &&
      ((foundation && path.startsWith("events/")) ||
        ((!kind || kind === "term" || kind === "payable") && path.startsWith("payments/")))
    );
  if (bucket === PROOF_BUCKET)
    return (
      (!kind || kind === "term" || kind === "payable" || kind === "payment_submission") &&
      PROOF_PATH.test(path)
    );
  if (bucket === EXCUSE_BUCKET)
    return (
      (!kind || kind === "term" || kind === "attendance_event" || kind === "attendance_excuse") &&
      EXCUSE_PATH.test(path)
    );
  return (
    bucket === DOCUMENT_BUCKET &&
    (foundation || kind === "uploaded_document") &&
    DOCUMENT_OBJECT_PATH.test(path)
  );
}

export async function hasSandboxTrashFile(
  reference: string,
  kind?: TrashKind,
): Promise<boolean | null> {
  const mediaPrefix = "/api/sandbox/admin-media/";
  const [bucket, path] = reference.startsWith(mediaPrefix)
    ? [PUBLIC_MEDIA_BUCKET, reference.slice(mediaPrefix.length)]
    : [reference.split("/")[0] ?? "", reference.slice(reference.indexOf("/") + 1)];
  if (!bucket || !path || !isTrashObjectPath(bucket, path, kind)) return null;
  if (bucket === DOCUMENT_BUCKET) return hasSandboxDocumentBytes(path);
  if (bucket === PUBLIC_MEDIA_BUCKET) return (await readSandboxPublicMedia(path)) !== null;
  if (bucket === "officer-portraits")
    return (await readSandboxPortrait(`officer-portraits/${path}`)) !== null;
  if (bucket === EXCUSE_BUCKET) return hasSandboxExcuseFile(path);
  if (bucket === PROOF_BUCKET) return paymentSandbox().proofs.has(path);
  return null;
}

export async function captureSandboxTrashFiles(references: readonly string[], kind: TrashKind) {
  const bytes: SandboxTrashBytes[] = [];
  let incomplete = false;
  const mediaPrefix = "/api/sandbox/admin-media/";
  for (const reference of references) {
    const [bucket, path] = reference.startsWith(mediaPrefix)
      ? [PUBLIC_MEDIA_BUCKET, reference.slice(mediaPrefix.length)]
      : [reference.split("/")[0]!, reference.slice(reference.indexOf("/") + 1)];
    if (!isTrashObjectPath(bucket, path, kind)) continue;
    try {
      let restore: SandboxTrashBytes["restore"] | undefined;
      if (bucket === DOCUMENT_BUCKET) restore = takeSandboxDocumentBytes(path);
      else if (bucket === PUBLIC_MEDIA_BUCKET) restore = await takeSandboxPublicMedia(path);
      else if (bucket === "officer-portraits") restore = await takeSandboxOfficerPortrait(path);
      else if (bucket === EXCUSE_BUCKET) restore = takeSandboxExcuseFile(path);
      else if (bucket === PROOF_BUCKET) {
        const proofs = paymentSandbox().proofs;
        const proof = proofs.get(path);
        if (proof) {
          proofs.delete(path);
          restore = () => {
            if (!proofs.has(path)) proofs.set(path, proof);
          };
        }
      }
      if (restore) bytes.push({ reference, restore });
      else {
        incomplete = true;
        bytes.push({ reference });
      }
    } catch {
      incomplete = true;
      bytes.push({ reference });
    }
  }
  return { bytes, incomplete };
}
