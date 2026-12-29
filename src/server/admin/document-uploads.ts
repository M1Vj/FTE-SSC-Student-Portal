import "server-only";

import { createHash, randomUUID } from "node:crypto";
import {
  DOCUMENT_ID,
  documentNeedsCorrection,
  isDocumentMime,
  type DocumentParent,
  type DocumentSection,
  type PublishedDocument,
  type UploadedDocument,
} from "@/domain/document-uploads";
import { resolveProjectDetailsPublic } from "@/domain/public-board";
import { normalizePublicProjectDetails } from "@/domain/project-public-details";
import { getDataMode } from "./data-mode";
import {
  DOCUMENT_BUCKET,
  DocumentError,
  compressDocumentBytes,
  documentBackend,
  documentObjectPath,
  validateDocumentBytes,
  removeDocumentBytes,
  safeDocumentName,
  storeDocumentBytes,
  signDocument,
} from "./document-storage";
import { getAdminStore } from "./get-store";
import { guardMutation } from "./guard";
import { sandboxDocumentParent, sandboxHasDocumentParent } from "./sandbox-store";
import {
  captureSandboxDocumentRows,
  sandboxDocumentRows as sandboxRows,
  type DocumentScope as Scope,
} from "./sandbox-documents";
import type { MutationCtx } from "./store";
import { parseId, parseReasonText } from "./validation";
import { logger } from "@/lib/logger";
import { captureSandboxTrashFiles } from "./hard-delete-storage";
import { addSandboxTrash, SandboxTrashCapture } from "./sandbox-trash";
import { moveDeletedStorage } from "./trash-storage";
import type { TrashDeleteResult } from "./trash-types";
import { PUBLIC_BOARD_TAG } from "@/server/public/cache-tags";

const namespaces = {
  projects: "admin-documents-projects",
  finances: "admin-documents-finances",
  meetings: "admin-documents-meetings",
} as const;

type Row = Record<string, unknown>;

export function parseDocumentParent(section: unknown, id: unknown): DocumentParent {
  if (section !== "projects" && section !== "finances" && section !== "meetings")
    throw new DocumentError("Choose a document section.", "invalid_input");
  const checked = parseId(id, 128);
  if (!checked.ok) throw new DocumentError("Choose a document parent.", "invalid_input");
  return { section, id: checked.value };
}

export function guardDocuments(section: DocumentSection) {
  return guardMutation(namespaces[section]);
}

export async function documentScope(parent: DocumentParent): Promise<Scope> {
  const store = getAdminStore();
  const term = await store.getCurrentTerm();
  if (parent.section === "finances" && parent.id === term.id)
    return { ...parent, termId: term.id, locked: false };
  // Project and meeting readers resolve the active term independently. Never pair
  // a parent from a new term (possibly reusing a slug) with the previous term.
  async function checkTerm() {
    if ((await store.getCurrentTerm()).id !== term.id)
      throw new DocumentError("The document term has changed. Reload and try again.", "conflict");
  }
  if (parent.section === "projects") {
    const project = await store.getAdminProject(parent.id);
    if (project) {
      if ((project.slug ?? project.id) !== parent.id)
        throw new DocumentError("The document parent has changed.", "conflict");
      await checkTerm();
      return {
        section: parent.section,
        id: project.id,
        termId: term.id,
        locked:
          project.published && resolveProjectDetailsPublic(project.status, project.detailsPublic),
      };
    }
  }
  if (parent.section === "meetings") {
    const meeting = (await store.listMeetings()).find(({ id }) => id === parent.id);
    if (meeting) {
      await checkTerm();
      return { ...parent, termId: term.id, locked: meeting.status === "Held" };
    }
  }
  throw new DocumentError("The document parent was not found.", "not_found");
}

export async function documentUploadScope(parent: DocumentParent, params: URLSearchParams) {
  const scope = await documentScope(parent);
  if (
    parent.section === "projects" &&
    (params.get("projectId") !== scope.id || params.get("termId") !== scope.termId)
  ) {
    throw new DocumentError("The project or term has changed. Reload the editor.", "conflict");
  }
  return scope;
}

function sameScope(left: Scope, right: Scope) {
  return left.section === right.section && left.id === right.id && left.termId === right.termId;
}

function query(scope: Scope, id?: string) {
  const finance = scope.section === "finances";
  const filter = new URLSearchParams({ term_id: `eq.${scope.termId}` });
  const table = finance ? "finance_documents" : "council_document_attachments";
  if (finance) filter.set("upload_bytes", "not.is.null");
  else filter.set(scope.section === "projects" ? "project_id" : "meeting_id", `eq.${scope.id}`);
  if (id) filter.set("id", `eq.${id}`);
  return { table, filter };
}

// Only a definite rejection allows us to discard bytes without reconciling
// the write. A timeout can leave a transaction running on the server.
class RejectedUpload extends DocumentError {}

export async function documentRest<T = Row[]>(
  path: string,
  method: string,
  body?: Row,
  ctx?: MutationCtx,
  reviewedTermId?: string,
) {
  const backend = documentBackend();
  const response = await fetch(`${backend.base}/rest/v1/${path}`, {
    method,
    headers: {
      ...backend.headers,
      ...(body && { "Content-Type": "application/json" }),
      ...(ctx && {
        Prefer: "return=representation",
        ...(reviewedTermId !== undefined && { "x-admin-current-term": reviewedTermId }),
        "x-admin-actor": encodeHeader(ctx.actor),
        "x-request-id": encodeHeader(ctx.requestId),
        ...(path === "rpc/admin_trash_uploaded_document" ||
        path === "rpc/admin_delete_legacy_document"
          ? { "x-admin-storage-origin": new URL(backend.base).origin }
          : {}),
        ...(ctx.reason && { "x-admin-reason-b64": Buffer.from(ctx.reason).toString("base64") }),
      }),
    },
    ...(body && { body: JSON.stringify(body) }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (reviewedTermId !== undefined && response.status === 409) {
    const failure = await response.json().catch(() => null);
    if (failure?.code === "PT409" && failure.message === "creation_term_changed")
      throw new RejectedUpload("The document term has changed. Reload and try again.", "conflict");
    // A uniqueness or parent constraint failure also proves rollback.
    if (failure?.code === "23505" || failure?.code === "23503")
      throw new RejectedUpload("The document change could not be saved.", "upstream_error");
  }
  if (!response.ok)
    throw new DocumentError("The document change could not be saved.", "upstream_error");
  return (await response.json()) as T;
}

function encodeHeader(value: string) {
  return value.replace(/[^\x20-\x7e]/g, "").slice(0, 254);
}

function parseRow(row: Row, section: DocumentSection): UploadedDocument {
  const finance = section === "finances";
  const type = finance ? row.format : row.mime;
  const name = finance ? row.title : row.name;
  const bytes = finance ? row.upload_bytes : row.bytes;
  const id = row.id;
  if (
    typeof id !== "string" ||
    !DOCUMENT_ID.test(id) ||
    typeof name !== "string" ||
    typeof type !== "string" ||
    !isDocumentMime(type) ||
    typeof bytes !== "number"
  )
    throw new DocumentError("Document metadata is unavailable.", "upstream_error");
  return {
    id,
    name,
    bytes,
    type,
    isPublic: finance ? row.status === "Published" : row.is_public === true,
    wasPublic: typeof row.first_published_at === "string",
    removing: finance ? row.upload_removing === true : row.removing === true,
  };
}

function sandboxDocument({
  id,
  name,
  type,
  bytes,
  isPublic,
  wasPublic,
  removing,
}: UploadedDocument): UploadedDocument {
  return { id, name, type, bytes, isPublic, wasPublic, removing };
}

export async function listDocuments(scope: Scope, id?: string): Promise<UploadedDocument[]> {
  if (getDataMode() === "sandbox")
    return [...sandboxRows.values()]
      .filter((row) => sameScope(row.scope, scope) && (id === undefined || id === row.id))
      .map(sandboxDocument);
  const { table, filter } = query(scope, id);
  filter.set("order", "created_at.asc,id.asc");
  const rows = await documentRest(`${table}?${filter}`, "GET");
  if (id && rows.length) {
    const [row] = rows;
    if (
      rows.length !== 1 ||
      row.id !== id ||
      row.term_id !== scope.termId ||
      (scope.section === "projects" && row.project_id !== scope.id) ||
      (scope.section === "meetings" && row.meeting_id !== scope.id)
    )
      throw new DocumentError("The document could not be verified.", "upstream_error");
  }
  return rows.map((row) => parseRow(row, scope.section));
}

export async function findDocument(scope: Scope, id: unknown) {
  if (typeof id === "string" && DOCUMENT_ID.test(id)) {
    const [document] = await listDocuments(scope, id);
    if (document) return document;
  }
  throw new DocumentError("Document was not found.", "not_found");
}

async function sandboxAudit(
  scope: Scope,
  verb: string,
  before: UploadedDocument | null,
  after: UploadedDocument | null,
  ctx: MutationCtx,
) {
  const entity =
    scope.section === "finances"
      ? "finance_documents"
      : scope.section === "projects"
        ? "project"
        : "meeting";
  await getAdminStore().appendAudit(
    `document.${verb}`,
    entity,
    scope.id,
    before && { ...before, term_id: scope.termId },
    after && { ...after, term_id: scope.termId },
    ctx,
  );
}

const sandboxIdentityState = globalThis as typeof globalThis & {
  fteReservedDocumentIds?: Set<string>;
};
const sandboxReservedIds = (sandboxIdentityState.fteReservedDocumentIds ??= new Set());

async function reserveDocumentId() {
  if (getDataMode() !== "sandbox") {
    const id = await documentRest<string>("rpc/admin_reserve_document_id", "POST", {});
    if (typeof id !== "string" || !DOCUMENT_ID.test(id))
      throw new DocumentError("The upload identifier could not be reserved.", "upstream_error");
    return id;
  }
  let id: string;
  do id = randomUUID();
  while (sandboxReservedIds.has(id) || sandboxRows.has(id));
  sandboxReservedIds.add(id);
  return id;
}

export async function saveDocument(
  scope: Scope,
  filename: string,
  upload: ReturnType<typeof validateDocumentBytes>,
  ctx: MutationCtx,
  uploadToken: string,
) {
  const { type } = upload;
  const bytes = await compressDocumentBytes(upload.bytes, type);
  const name = safeDocumentName(filename, type);
  const requestKey = createHash("sha256")
    .update(
      JSON.stringify([scope.section, scope.termId, scope.id, ctx.actor, uploadToken.toLowerCase()]),
    )
    .digest("hex");
  const sandbox = getDataMode() === "sandbox";
  const { table, filter } = query(scope);
  filter.set("upload_request_key", `eq.${requestKey}`);
  async function findRetry() {
    if (sandbox) {
      const row = [...sandboxRows.values()].find((row) => row.requestKey === requestKey);
      return row && sandboxDocument(row);
    }
    const [row] = await documentRest(`${table}?${filter}`, "GET");
    if (row) return parseRow(row, scope.section);
  }
  function verifyRetry(existing: UploadedDocument) {
    if (
      existing.name === name &&
      existing.type === type &&
      existing.bytes === bytes.byteLength &&
      !existing.removing
    )
      return existing;
    throw new DocumentError("This upload has already been used.", "conflict");
  }

  const existing = await findRetry();
  if (existing) return verifyRetry(existing);

  const id = await reserveDocumentId();
  const document: UploadedDocument = {
    id,
    name,
    type,
    bytes: bytes.byteLength,
    isPublic: false,
    wasPublic: false,
    removing: false,
  };
  await storeDocumentBytes(document, bytes);
  if (sandbox) {
    // No asynchronous work between the last retry check and inserting metadata.
    const saved = [...sandboxRows.values()].find((row) => row.requestKey === requestKey);
    if (saved || !sandboxHasDocumentParent(scope, true)) {
      await removeDocumentBytes(documentObjectPath(document));
      if (saved) return verifyRetry(sandboxDocument(saved));
      throw new DocumentError(
        "The document parent or term has changed. Reload and try again.",
        "conflict",
      );
    }
    sandboxRows.set(id, { ...document, scope, requestKey });
    await sandboxAudit(scope, "insert", null, document, ctx);
    return document;
  }
  const common = { id, term_id: scope.termId, upload_request_key: requestKey };
  const body =
    scope.section === "finances"
      ? {
          ...common,
          council_id: "fte-ssc",
          title: name,
          format: type,
          upload_bytes: document.bytes,
          status: "Draft",
        }
      : {
          ...common,
          [scope.section === "projects" ? "project_id" : "meeting_id"]: scope.id,
          name,
          mime: type,
          bytes: document.bytes,
        };
  try {
    await documentRest(table, "POST", body, ctx, scope.termId);
  } catch (error) {
    const warn = () =>
      logger.warn("admin_document_upload_reconciliation_failed", { requestId: ctx.requestId, id });
    const discard = () => removeDocumentBytes(documentObjectPath(document)).catch(warn);
    const rejected = error instanceof RejectedUpload;
    if (rejected) {
      // This path was freshly reserved. Cleanup must survive a failed retry lookup.
      await discard();
      if (error.code === "conflict") throw error;
    }
    let saved: UploadedDocument | undefined;
    try {
      if (!rejected) {
        const [own] = await listDocuments(scope, id);
        if (own) return own;
      }
      saved = await findRetry();
    } catch {
      warn();
      throw error;
    }
    if (saved) {
      // Our own insert may have committed between the two reads.
      if (!rejected && saved.id !== id) await discard();
      return verifyRetry(saved);
    }
    if (!rejected) warn();
    throw error;
  }
  return document;
}

async function requireDownloadReady(document: PublishedDocument) {
  if (
    getDataMode() !== "sandbox" &&
    (await documentRest<boolean>("rpc/admin_document_download_ready", "POST", {
      p_path: documentObjectPath(document),
    })) !== true
  )
    throw new DocumentError("The download is unavailable.", "not_found");
}

export async function signUploadedDocument(
  document: PublishedDocument,
  readEligible: () => Promise<PublishedDocument | undefined>,
) {
  await requireDownloadReady(document);
  const url = await signDocument(document);
  // Signing is a separate storage request. A hold, removal or withdrawal
  // can arrive while it is in flight. Keep the signature local until checked.
  await requireDownloadReady(document);
  const current = await readEligible();
  if (
    !current ||
    current.id !== document.id ||
    current.type !== document.type ||
    current.bytes !== document.bytes ||
    current.name !== document.name
  )
    throw new DocumentError("The download is unavailable.", "not_found");
  return url;
}

export async function setDocumentVisibility(
  scope: Scope,
  doc: UploadedDocument,
  isPublic: boolean,
  isSuperAdmin: boolean,
  reason: unknown,
  ctx: MutationCtx,
) {
  if (doc.removing) throw new DocumentError("Finish removing this document first.", "conflict");
  if (doc.isPublic === isPublic) return doc;
  if (!isPublic)
    ctx = await requireDocumentCorrection(scope, doc, isSuperAdmin, reason, ctx, "unpublish");
  if (getDataMode() === "sandbox") {
    const current = sandboxRows.get(doc.id);
    if (!matchesDocument(scope, current, doc) || current.removing)
      throw new DocumentError("This document changed. Reload and retry.", "conflict");
    const updated = { ...doc, isPublic, wasPublic: doc.wasPublic || doc.isPublic || isPublic };
    sandboxRows.set(doc.id, { ...current, ...updated });
    await sandboxAudit(scope, "update", doc, updated, ctx);
    return updated;
  }
  const { table, filter } = query(scope, doc.id);
  const finance = scope.section === "finances";
  filterDocumentVisibility(filter, finance, doc);
  filter.set(finance ? "upload_removing" : "removing", "eq.false");
  let updated: Row[];
  try {
    updated = await documentRest(
      `${table}?${filter}`,
      "PATCH",
      finance ? { status: isPublic ? "Published" : "Draft" } : { is_public: isPublic },
      ctx,
      isPublic ? scope.termId : undefined,
    );
  } catch (error) {
    if (error instanceof RejectedUpload && error.code === "conflict")
      throw new DocumentError(
        "The academic term changed. Nothing was saved. Reload and review the new term.",
        "conflict",
      );
    throw error;
  }
  if (!updated[0]) throw new DocumentError("This document changed. Reload and retry.", "conflict");
  return parseRow(updated[0], scope.section);
}

function matchesDocument(
  scope: Scope,
  current: (UploadedDocument & { scope: Scope }) | undefined,
  expected: UploadedDocument,
): current is UploadedDocument & { scope: Scope } {
  return (
    current !== undefined &&
    sameScope(current.scope, scope) &&
    current.isPublic === expected.isPublic &&
    current.wasPublic === expected.wasPublic
  );
}

function filterDocumentVisibility(
  filter: URLSearchParams,
  finance: boolean,
  doc: UploadedDocument,
) {
  filter.set(
    finance ? "status" : "is_public",
    `eq.${finance ? (doc.isPublic ? "Published" : "Draft") : doc.isPublic}`,
  );
  filter.set("first_published_at", doc.wasPublic ? "not.is.null" : "is.null");
}

async function requireDocumentCorrection(
  scope: Scope,
  doc: UploadedDocument,
  isSuperAdmin: boolean,
  reason: unknown,
  ctx: MutationCtx,
  verb: "unpublish" | "remove",
) {
  if (!documentNeedsCorrection(!isSuperAdmin && scope.locked, doc)) return ctx;
  if (!isSuperAdmin && !(await getAdminStore().getAdminSettings()).allowCorrections)
    throw new DocumentError(`Enable corrections to ${verb} this document.`, "forbidden");
  const checked = parseReasonText(reason);
  if (!checked.ok) throw new DocumentError(checked.fieldErrors.reason!, "forbidden");
  return { ...ctx, reason: checked.value };
}

export async function removeDocument(
  scope: Scope,
  doc: UploadedDocument,
  isSuperAdmin: boolean,
  reason: unknown,
  ctx: MutationCtx,
  approvalScoped = false,
): Promise<TrashDeleteResult> {
  ctx = await requireDocumentCorrection(scope, doc, isSuperAdmin, reason, ctx, "remove");
  const path = documentObjectPath(doc);
  if (getDataMode() === "sandbox") {
    if (approvalScoped && (await getAdminStore().getCurrentTerm()).id !== scope.termId)
      throw new DocumentError(
        "The document term has changed. Review the request again.",
        "conflict",
      );
    const current = sandboxRows.get(doc.id);
    if (
      !matchesDocument(scope, current, doc) ||
      current.name !== doc.name ||
      current.type !== doc.type ||
      current.bytes !== doc.bytes
    )
      throw new DocumentError("This document changed. Reload and retry.", "conflict");
    const capture = new SandboxTrashCapture();
    captureSandboxDocumentRows(capture);
    capture.media.add(`${DOCUMENT_BUCKET}/${path}`);
    capture.checks.push(() =>
      sandboxHasDocumentParent(scope) ? undefined : "Restore the document's parent first.",
    );
    sandboxRows.delete(doc.id);
    const changes = capture.finish();
    const { bytes, incomplete } = await captureSandboxTrashFiles(
      [`${DOCUMENT_BUCKET}/${path}`],
      "uploaded_document",
    );
    const trashId = addSandboxTrash(
      {
        kind: "uploaded_document",
        rootId: doc.id,
        label: doc.name,
        termId: scope.termId,
        actor: ctx.actor,
        reason: ctx.reason ?? "Removed uploaded document.",
      },
      capture,
      bytes,
      changes,
    );
    await sandboxAudit(scope, "delete", doc, null, ctx);
    return { trashId, ...(incomplete ? { storageCleanupIncomplete: true } : {}) };
  }
  const result = await documentRest<Row>(
    "rpc/admin_trash_uploaded_document",
    "POST",
    {
      p_section: scope.section,
      p_parent_id: scope.id,
      p_term_id: scope.termId,
      p_document_id: doc.id,
      p_name: doc.name,
      p_mime: doc.type,
      p_bytes: doc.bytes,
      p_is_public: doc.isPublic,
      p_was_public: doc.wasPublic,
      p_approval_scoped: approvalScoped,
    },
    ctx,
  );
  if (result?.status === "term_changed")
    throw new DocumentError("The document term has changed. Review the request again.", "conflict");
  if (result?.status === "document_changed")
    throw new DocumentError("This document changed. Reload and retry.", "conflict");
  if (
    result?.status !== "deleted" ||
    typeof result.trashId !== "string" ||
    !DOCUMENT_ID.test(result.trashId) ||
    !Array.isArray(result.storagePaths)
  )
    throw new DocumentError("The document deletion could not be verified.", "upstream_error");
  return result.storagePaths.length
    ? moveDeletedStorage(result.trashId, "uploaded_document", ctx.requestId)
    : { trashId: result.trashId };
}

const PUBLIC_UPLOADED_DOCUMENTS_TAGS = [
  PUBLIC_BOARD_TAG,
  "public-finances",
  "public-officers",
  "public-projects",
];

type LivePublicDocumentsReader = (
  section: DocumentSection,
  termId: string | null,
  parentId: string | null,
  id: string | null,
) => Promise<PublishedDocument[]>;

let cachedLivePublicDocumentsPromise: Promise<LivePublicDocumentsReader> | undefined;

function isMissingVitestIncrementalCache(error: unknown): boolean {
  return (
    Boolean(process.env.VITEST) &&
    error instanceof Error &&
    error.message.startsWith("Invariant: incrementalCache missing")
  );
}

async function readLivePublicUploadedDocuments(
  section: DocumentSection,
  termId: string | null,
  parentId: string | null,
  id: string | null,
): Promise<PublishedDocument[]> {
  const rows = await documentRest("rpc/public_uploaded_documents", "POST", {
    p_section: section,
    p_term_id: termId,
    p_parent_id: parentId,
    p_document_id: id,
  });
  if (id !== null && (rows.length !== 1 || rows[0]?.id !== id)) return [];
  return rows.flatMap((row) => {
    const { id: rowId, name, mime, bytes, parent_title } = row;
    if (section === "projects") {
      const details = normalizePublicProjectDetails(row.project_details);
      if (!details || details.publicSections?.documents === false) return [];
    }
    if (
      typeof rowId !== "string" ||
      !DOCUMENT_ID.test(rowId) ||
      typeof name !== "string" ||
      typeof mime !== "string" ||
      !isDocumentMime(mime) ||
      typeof bytes !== "number"
    )
      return [];
    return [
      {
        id: rowId,
        name,
        type: mime,
        bytes,
        ...(typeof parent_title === "string" && { parentTitle: parent_title }),
      },
    ];
  });
}

function getCachedLivePublicDocuments(): Promise<LivePublicDocumentsReader> {
  // Defer importing next/cache until a live read occurs so sandbox unit tests
  // with minimal next/cache mocks never fail on module evaluation.
  cachedLivePublicDocumentsPromise ??= import("@/server/public/cache").then(({ cachePublicRead }) =>
    cachePublicRead(
      "public-uploaded-documents-v1",
      PUBLIC_UPLOADED_DOCUMENTS_TAGS,
      readLivePublicUploadedDocuments,
    ),
  );
  return cachedLivePublicDocumentsPromise;
}

export async function publicUploadedDocuments(
  section: DocumentSection,
  options: { termId?: string; parentId?: string; id?: string } = {},
): Promise<PublishedDocument[]> {
  const mode = getDataMode();
  if (mode === "unavailable") {
    if (options.id !== undefined)
      throw new DocumentError("The download is temporarily unavailable.", "upstream_error");
    return [];
  }
  if (mode === "sandbox") {
    const store = getAdminStore();
    if (section !== "projects") {
      const settings = await store.getSiteSettings();
      if (!settings.sections.includes(section === "finances" ? "funds" : "documents")) return [];
    }
    const terms = await store.listTerms();
    const published = new Set(
      terms
        .filter((term) =>
          term.publicationStatus === undefined
            ? term.isPublished
            : term.publicationStatus === "published",
        )
        .map(({ id }) => id),
    );
    return [...sandboxRows.values()].flatMap(
      ({ id, name, type, bytes, isPublic, removing, scope }) => {
        if (
          !isPublic ||
          removing ||
          scope.section !== section ||
          !published.has(scope.termId) ||
          (options.termId && options.termId !== scope.termId) ||
          (options.parentId && options.parentId !== scope.id) ||
          (options.id && options.id !== id)
        )
          return [];
        if (section === "finances") return [{ id, name, type, bytes }];
        const title = sandboxDocumentParent(scope.termId, section, scope.id);
        return title === null
          ? []
          : [{ id, name, type, bytes, ...(section === "meetings" && { parentTitle: title }) }];
      },
    );
  }
  const termId = options.termId ?? null;
  const parentId = options.parentId ?? null;
  // Lists can be cached. A download needs the RPC's current publication,
  // term and parent checks even if the same ID was just downloaded.
  if (options.id !== undefined)
    return readLivePublicUploadedDocuments(section, termId, parentId, options.id);
  try {
    const cachedRead = await getCachedLivePublicDocuments();
    return await cachedRead(section, termId, parentId, null);
  } catch (error) {
    if (isMissingVitestIncrementalCache(error))
      return readLivePublicUploadedDocuments(section, termId, parentId, null);
    throw error;
  }
}
