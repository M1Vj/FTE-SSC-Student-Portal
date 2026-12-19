"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  IconButton,
  Surface,
  useToast,
} from "@/components/admin/ui";
import { buildRecordsHref } from "@/components/admin/records/records-helpers";
import { useAdminIdentity } from "@/components/admin/ui/admin-identity";
import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";
import { ReasonDialog } from "@/components/admin/ui/reason-dialog";
import { RecordsIcon } from "@/components/ui/icons";
import {
  documentMetadata,
  documentNeedsCorrection,
  isDocumentMime,
  type DocumentParent,
  type UploadedDocument,
} from "@/domain/document-uploads";
import {
  documentDownloadAction,
  removeDocumentAction,
  setDocumentVisibilityAction,
} from "@/server/admin/actions/documents";
import { loadDocuments, UploadFailure, uploadDocument } from "./document-upload-client";
import styles from "./document-list.module.css";

type Pending = {
  id: string;
  file: File;
  progress: number;
  stage?: "compressing" | "uploading";
  error?: { message: string; retryable: boolean };
};
type RowState = { busy?: boolean; error?: string };
type LinkedRecord = { id: string; title: string; type: string; date: string };
const unknownError = "The document change did not go through. Try again.";
const hint =
  "PDF (up to 10 MB, auto-compressed) or any image (auto-compressed under 1 MB WebP). New files stay private until you turn on Show on public site.";

function FileLabel({
  name,
  image = false,
  meta,
}: {
  name: string;
  image?: boolean;
  meta?: string;
}) {
  return (
    <div className={styles.file}>
      {image ? (
        <svg
          className={styles.icon}
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m21 16-5-5L6 21" />
        </svg>
      ) : (
        <RecordsIcon className={styles.icon} aria-hidden="true" />
      )}
      <div className={styles.text}>
        <strong className={styles.name} title={name}>
          {name}
        </strong>
        {meta && <p className={styles.metadata}>{meta}</p>}
      </div>
    </div>
  );
}

function DocumentGroup({ name, children }: { name: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <div className={styles.group} role="group" aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.groupHeading}>
        {name}
      </h3>
      <ul className={styles.list}>{children}</ul>
    </div>
  );
}

function DocumentErrorMessage({ children }: { children: string }) {
  return (
    <p role="alert" className={`${styles.error} admin-kit-field__error`}>
      <svg
        className={styles.icon}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5m0 3v1" />
      </svg>
      <span>{children}</span>
    </p>
  );
}

export function DocumentList({
  parent,
  id,
  help,
  allowCorrections = false,
  removalLocked = false,
  linkedRecords = [],
  canonicalRecordIds = [],
}: {
  parent: DocumentParent;
  id?: string;
  help?: string;
  allowCorrections?: boolean;
  removalLocked?: boolean;
  linkedRecords?: readonly LinkedRecord[];
  canonicalRecordIds?: readonly string[];
}) {
  const { isSuperAdmin } = useAdminIdentity();
  const notify = useToast();
  const [documents, setDocuments] = useState<UploadedDocument[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pending, setPending] = useState<Pending[]>([]);
  const [rowStates, setRowStates] = useState<Record<string, RowState>>({});
  const [selection, setSelection] = useState<{
    document: UploadedDocument;
    action: "remove" | "unpublish";
  } | null>(null);
  const [removeError, setRemoveError] = useState("");
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const { section, id: parentId } = parent;

  useEffect(() => {
    const controller = new AbortController();
    loadDocuments({ section, id: parentId }, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setDocuments(rows);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setLoadError(
            error instanceof Error ? error.message : "Documents could not be loaded. Try again.",
          );
      });
    return () => controller.abort();
  }, [section, parentId, loadAttempt]);

  function updatePending(id: string, patch: Partial<Pending>) {
    setPending((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  async function upload(row: Pending) {
    updatePending(row.id, { progress: 0, stage: undefined, error: undefined });
    try {
      const document = await uploadDocument(
        parent,
        row.id,
        row.file,
        (progress) => updatePending(row.id, { progress, stage: "uploading" }),
        (stage) => updatePending(row.id, { stage }),
      );
      setDocuments((list) => [...(list ?? []).filter(({ id }) => id !== document.id), document]);
      setPending((rows) => rows.filter(({ id }) => id !== row.id));
    } catch (error) {
      updatePending(row.id, {
        stage: undefined,
        error: {
          message: error instanceof Error ? error.message : unknownError,
          retryable: error instanceof UploadFailure && error.retryable,
        },
      });
    }
  }

  function add(files: FileList) {
    if (documents === null) return;
    const rows = Array.from(files, (file) => ({ id: crypto.randomUUID(), file, progress: 0 }));
    setPending((previous) => [...previous, ...rows]);
    for (const row of rows) void upload(row);
  }

  function rowState(id: string, state: RowState) {
    setRowStates((previous) => ({ ...previous, [id]: state }));
  }

  function replaceDocument(document: UploadedDocument) {
    setDocuments((list) => list?.map((row) => (row.id === document.id ? document : row)) ?? null);
  }

  async function publish(document: UploadedDocument) {
    rowState(document.id, { busy: true });
    try {
      const result = await setDocumentVisibilityAction(parent, document.id, true);
      if (!result.ok) throw new Error(result.error.message);
      replaceDocument(result.data);
      rowState(document.id, {});
    } catch (error) {
      rowState(document.id, { error: error instanceof Error ? error.message : unknownError });
    }
  }

  async function download(document: UploadedDocument) {
    rowState(document.id, { busy: true });
    try {
      const result = await documentDownloadAction(parent, document.id);
      if (!result.ok) throw new Error(result.error.message);
      window.location.assign(result.data);
      rowState(document.id, {});
    } catch (error) {
      rowState(document.id, { error: error instanceof Error ? error.message : unknownError });
    }
  }

  const requiresReason =
    selection && documentNeedsCorrection(!isSuperAdmin && removalLocked, selection.document);
  const unpublishing = selection?.action === "unpublish";
  const title = unpublishing ? "Unpublish document?" : "Move document to Trash?";
  const confirmLabel = unpublishing ? "Unpublish" : "Move to Trash";
  const description = selection
    ? unpublishing
      ? `Hide ${selection.document.name} from the public site.`
      : `${selection.document.name} and its stored file move to Trash. You can restore them from Trash for 7 days.`
    : "";

  async function undo(trashId: string, name: string) {
    try {
      const { restoreTrashAction } = await import("@/server/admin/actions/trash");
      const result = await restoreTrashAction(trashId);
      notify(result.ok ? `${name} restored.` : result.error.message, {
        tone: result.ok ? "success" : "danger",
      });
    } catch {
      notify("The restore could not be verified. Open Trash to check.", { tone: "danger" });
    }
    setLoadAttempt((attempt) => attempt + 1);
  }

  async function confirmChange(reason?: string) {
    if (!selection) return;
    const { id } = selection.document;
    const result = unpublishing
      ? await setDocumentVisibilityAction(parent, id, false, reason)
      : await removeDocumentAction(parent, id, reason);
    if (!result.ok) return { ok: false as const, error: result.error.message };
    if ("isPublic" in result.data) replaceDocument(result.data);
    else {
      setDocuments((list) => list?.filter((row) => row.id !== id) ?? null);
      const name = `“${selection.document.name}”`;
      const trashId =
        "trashId" in result.data && typeof result.data.trashId === "string"
          ? result.data.trashId
          : null;
      notify(`${name} moved to Trash.`, {
        tone: "success",
        ...(trashId ? { action: { label: "Undo", onAction: () => void undo(trashId, name) } } : {}),
      });
    }
    setSelection(null);
  }

  return (
    <div
      id={id}
      tabIndex={id ? -1 : undefined}
      className={`${styles.surface} ${dragging ? styles.dragging : ""}`}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        add(event.dataTransfer.files);
      }}
    >
      <Surface
        header={{
          title: "Documents",
          help,
          end: (
            <Button
              className={styles.target}
              type="button"
              variant="secondary"
              disabled={documents === null}
              onClick={() => picker.current?.click()}
            >
              Add documents
            </Button>
          ),
        }}
      >
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept="application/pdf,image/*"
          onChange={({ currentTarget }) => {
            if (currentTarget.files) add(currentTarget.files);
            currentTarget.value = "";
          }}
        />
        <p className={styles.hint}>{hint}</p>
        {loadError ? (
          <div className={styles.feedback}>
            <span className="admin-kit-field__error" role="alert">
              {loadError}
            </span>
            <Button
              className={styles.target}
              type="button"
              variant="ghost"
              onClick={() => {
                setLoadError("");
                setLoadAttempt((attempt) => attempt + 1);
              }}
            >
              Retry
            </Button>
          </div>
        ) : documents === null ? (
          <p className={styles.empty} role="status">
            Loading documents…
          </p>
        ) : null}
        {documents?.length === 0 && !pending.length && !linkedRecords.length && (
          <p className={styles.empty}>No documents yet.</p>
        )}
        {(!!documents?.length || !!pending.length) && (
          <DocumentGroup name="Uploaded files">
            {documents?.map((document) => {
              const state = rowStates[document.id];
              const locked =
                !isSuperAdmin &&
                !allowCorrections &&
                documentNeedsCorrection(removalLocked, document);
              return (
                <li className={styles.row} key={document.id}>
                  <FileLabel
                    name={document.name}
                    image={document.type.startsWith("image/")}
                    meta={documentMetadata(document.type, document.bytes)}
                  />
                  <div
                    className={`${styles.actions}${isSuperAdmin ? "" : ` ${styles.requestActions}`}`}
                  >
                    <label className={`admin-kit-field__toggle-target ${styles.target}`}>
                      <input
                        className="admin-kit-field__switch"
                        type="checkbox"
                        role="switch"
                        aria-label={`Show ${document.name} on public site`}
                        checked={document.isPublic && !document.removing}
                        disabled={state?.busy || document.removing || (document.isPublic && locked)}
                        title={
                          document.isPublic && locked
                            ? "Enable corrections to unpublish this document"
                            : undefined
                        }
                        onChange={({ currentTarget }) => {
                          if (currentTarget.checked) void publish(document);
                          else setSelection({ document, action: "unpublish" });
                        }}
                      />
                      <span className={styles.publicLabel} aria-hidden="true">
                        Public
                      </span>
                    </label>
                    <Button
                      className={styles.target}
                      type="button"
                      variant="ghost"
                      disabled={state?.busy || document.removing}
                      onClick={() => void download(document)}
                    >
                      Download
                    </Button>
                    {isSuperAdmin ? (
                      <Button
                        className={styles.target}
                        type="button"
                        variant="danger-ghost"
                        icon={null}
                        aria-label={`Delete ${document.name}`}
                        disabled={state?.busy}
                        onClick={() => {
                          setRemoveError("");
                          setSelection({ document, action: "remove" });
                        }}
                      >
                        Delete
                      </Button>
                    ) : !document.removing ? (
                      <PermanentDeleteButton
                        className={styles.target}
                        disabled={state?.busy}
                        target={{
                          kind: "uploaded-document",
                          id: document.id,
                          label: document.name,
                          parent,
                        }}
                      />
                    ) : null}
                  </div>
                  {document.removing && (
                    <p className={styles.metadata}>
                      {isSuperAdmin ? "Deletion pending. Retry Delete." : "Deletion in progress."}
                    </p>
                  )}
                  {state?.error && <DocumentErrorMessage>{state.error}</DocumentErrorMessage>}
                </li>
              );
            })}
            {pending.map((row) => (
              <li className={styles.row} key={row.id}>
                <FileLabel
                  name={row.file.name}
                  image={row.file.type.startsWith("image/")}
                  meta={
                    isDocumentMime(row.file.type)
                      ? documentMetadata(row.file.type, row.file.size)
                      : `${row.file.size} B`
                  }
                />
                {row.error ? (
                  <div className={styles.feedback}>
                    <DocumentErrorMessage>{row.error.message}</DocumentErrorMessage>
                    <div className={styles.actions}>
                      {row.error.retryable && (
                        <Button
                          className={styles.target}
                          type="button"
                          variant="ghost"
                          onClick={() => void upload(row)}
                        >
                          Retry
                        </Button>
                      )}
                      <IconButton
                        className={styles.target}
                        variant="ghost"
                        label={`Dismiss ${row.file.name}`}
                        onClick={() => setPending((rows) => rows.filter(({ id }) => id !== row.id))}
                      >
                        ×
                      </IconButton>
                    </div>
                  </div>
                ) : (
                  <span className={styles.metadata} role="status">
                    {row.stage === "compressing" ? "Compressing…" : `Uploading ${row.progress}%…`}
                  </span>
                )}
              </li>
            ))}
          </DocumentGroup>
        )}
        {!!linkedRecords.length && (
          <DocumentGroup name="Linked records">
            {linkedRecords.map((record) => (
              <li className={styles.row} key={record.id}>
                <FileLabel
                  name={record.title}
                  meta={[record.type, record.date].filter(Boolean).join(" · ")}
                />
                {isSuperAdmin && canonicalRecordIds.includes(record.id) && (
                  <ButtonLink
                    className={styles.target}
                    variant="ghost"
                    href={buildRecordsHref({ id: record.id })}
                    aria-label={`Open ${record.title} in Records`}
                  >
                    Open in Records
                  </ButtonLink>
                )}
              </li>
            ))}
          </DocumentGroup>
        )}
      </Surface>
      {requiresReason ? (
        <ReasonDialog
          open
          onOpenChange={(open) => {
            if (!open) setSelection(null);
          }}
          title={title}
          summary={description}
          confirmLabel={confirmLabel}
          onConfirm={confirmChange}
          tone="danger"
        />
      ) : (
        <ConfirmDialog
          open={selection !== null}
          onOpenChange={(open) => {
            if (!open) setSelection(null);
          }}
          title={title}
          description={description}
          confirmLabel={confirmLabel}
          onConfirm={async () => {
            setRemoveError("");
            const result = await confirmChange();
            if (result) setRemoveError(result.error);
          }}
          danger
        >
          {removeError && <DocumentErrorMessage>{removeError}</DocumentErrorMessage>}
        </ConfirmDialog>
      )}
    </div>
  );
}
