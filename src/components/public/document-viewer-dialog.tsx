"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { PublicResponsiveDialog as ResponsiveDialog } from "./morph-dialog";
import { normalizeDocumentOriginalUrl, normalizeDocumentPreviewPath } from "@/domain/document-url";
import type { PublicAmount } from "@/domain/amount-masking";
import { PublicMoney } from "./public-money";
import { ActionArrow } from "./action-arrow";
import { formatPublicDate } from "@/lib/public-format";
import { isWithheldDocumentUrl, WITHHELD_DOCUMENT_MESSAGE } from "@/domain/withheld-documents";
import { useDocumentOrigin } from "./use-document-origin";

export type DocumentViewerItem = {
  id: string;
  title: string;
  type?: string;
  date?: string;
  status?: string;
  format?: string;
  filePath?: string;
  fileSize?: string;
  amountCents?: number | PublicAmount | null;
  receipt?: string;
  category?: string;
  transacted?: string;
  posted?: string;
  description?: string;
  extraMetadata?: readonly { label: string; value: ReactNode }[];
  secondaryContent?: ReactNode;
};

export type DocumentViewerDialogProps = {
  document: DocumentViewerItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  closeLabel?: string;
  className?: string;
  /** Copies this document's deep link (P9: sharing lives in the viewer). */
  onCopyLink?: () => boolean | void | Promise<boolean | void>;
  /** Stable sharing identity when IDs can repeat across document kinds or terms. */
  copyLinkKey?: string;
};

type AdditionalMetadataEntry = {
  label: string;
  value: ReactNode;
};

const CORE_METADATA_LABELS = new Set([
  "record id",
  "report id",
  "id",
  "type",
  "format",
  "date",
  "record date",
  "published date",
  "date published",
  "status",
  "publication status",
]);

function formatMoney(cents: number | PublicAmount | null | undefined) {
  return <PublicMoney amount={cents} />;
}

function DocumentFrame({ pdfUrl, title }: { pdfUrl: string; title: string }) {
  const [previewReady, setPreviewReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [verified, setVerified] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const canMountPreview = previewReady && verified && !failed;
  useEffect(() => {
    let active = true;
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => {
        const animations = previewRef.current?.closest("dialog")?.getAnimations() ?? [];
        void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
          if (active) setPreviewReady(true);
        });
      });
    });
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
    };
  }, []);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!canMountPreview || loaded) return;
    const timeout = window.setTimeout(() => setFailed(true), 8000);
    return () => window.clearTimeout(timeout);
  }, [canMountPreview, loaded]);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setFailed(true);
      controller.abort();
    }, 8000);
    void fetch(pdfUrl, {
      method: "HEAD",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (
          response.ok &&
          response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
            "application/pdf"
        ) {
          setVerified(true);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [pdfUrl, attempt]);

  return (
    <div className={`document-viewer-frame-container${failed ? " is-failed" : ""}`}>
      <div className="document-viewer-file-actions">
        <strong role="status" tabIndex={-1}>
          {failed ? "Preview unavailable" : loaded ? "File preview" : "Loading PDF preview…"}
        </strong>
        {failed ? (
          <button
            type="button"
            className="ds-button ds-button--quiet"
            onClick={(event) => {
              event.currentTarget.parentElement
                ?.querySelector("strong")
                ?.focus({ preventScroll: true });
              setVerified(false);
              setLoaded(false);
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            Retry preview
          </button>
        ) : (
          <span>Published PDF</span>
        )}
      </div>
      <div ref={previewRef} className="document-viewer-preview">
        {!loaded && !failed ? (
          <div className="document-viewer-skeleton" aria-hidden="true">
            <div className="document-viewer-skeleton-pulse" />
            <span className="document-viewer-skeleton-label">Loading document preview…</span>
          </div>
        ) : null}
        {canMountPreview ? (
          <iframe
            src={pdfUrl}
            title={`Document file preview for ${title}`}
            className="document-viewer-iframe"
            // Unsandboxed so Chrome's PDF viewer can load; only allowlisted same-origin PDFs reach here.
            referrerPolicy="no-referrer"
            onLoad={() => {
              setLoaded(true);
              setFailed(false);
            }}
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="document-viewer-iframe" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}

function DocumentCopyLink({
  onCopyLink,
}: {
  onCopyLink: NonNullable<DocumentViewerDialogProps["onCopyLink"]>;
}) {
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const [copyError, setCopyError] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const original = buttonRef.current?.parentElement?.querySelector<HTMLAnchorElement>(
      "a.document-viewer-fallback-link",
    );
    if (!original) return;
    // At 320px the original action wraps. Match that height without resizing it.
    const measure = () => setHeight(original.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(original);
    measure();
    return () => observer.disconnect();
  }, []);
  const copy = async () => {
    if (pending || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setCopyError(false);
    setCopied(false);
    try {
      const succeeded = (await onCopyLink()) !== false;
      setCopied(succeeded);
      setCopyError(!succeeded);
    } catch {
      setCopied(false);
      setCopyError(true);
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };
  return (
    <>
      <button
        ref={buttonRef}
        style={{ minHeight: height }}
        type="button"
        className="document-viewer-fallback-link document-viewer-copy-link"
        onClick={copy}
        disabled={pending}
      >
        <span className="document-viewer-action-icon" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            focusable="false"
          >
            <path d="m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" />
          </svg>
        </span>
        <span className="document-viewer-copy-label" aria-live="polite">
          <span aria-hidden={copied}>Copy link</span>
          <span aria-hidden={!copied}>Copied</span>
        </span>
      </button>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={copyError ? "document-viewer-copy-error" : "sr-only"}
      >
        {copyError ? "Could not copy the link. Please try again." : ""}
      </p>
    </>
  );
}

export function DocumentViewerDialog({
  document,
  open,
  onOpenChange,
  title,
  description,
  closeLabel = "Close document viewer",
  className,
  onCopyLink,
  copyLinkKey,
}: DocumentViewerDialogProps) {
  const currentOrigin = useDocumentOrigin();
  if (!open || !document) {
    return null;
  }

  const rawPdfUrl = document.filePath ?? "";
  const pdfUrl = normalizeDocumentPreviewPath(rawPdfUrl);
  const withheld = isWithheldDocumentUrl(rawPdfUrl, currentOrigin);
  const originalUrl = normalizeDocumentOriginalUrl(rawPdfUrl, currentOrigin);
  const dialogTitle = title ?? document.title;
  const dialogDescription = title ? document.title : description;
  const hasCustomSecondaryContent =
    document?.secondaryContent !== undefined && document?.secondaryContent !== null;
  const additionalMetadata: AdditionalMetadataEntry[] = document
    ? [
        document.receipt
          ? {
              label: "Receipt Reference",
              value: <code>{document.receipt}</code>,
            }
          : null,
        document.category ? { label: "Category", value: document.category } : null,
        document.transacted
          ? { label: "Date Transacted", value: formatPublicDate(document.transacted) }
          : null,
        document.posted ? { label: "Date Posted", value: formatPublicDate(document.posted) } : null,
        document.amountCents !== undefined && document.amountCents !== null
          ? { label: "Amount", value: formatMoney(document.amountCents) }
          : null,
        ...(document.extraMetadata ?? [])
          .filter((item) => !CORE_METADATA_LABELS.has(item.label.trim().toLocaleLowerCase()))
          .map((item) => ({ label: item.label, value: item.value })),
      ].filter((entry): entry is AdditionalMetadataEntry => entry !== null)
    : [];
  const coreMetadata: AdditionalMetadataEntry[] = [
    { label: "Reference", value: <code>{document.id}</code> },
    document.type ? { label: "Type", value: document.type } : null,
    document.date
      ? {
          label: withheld ? "Record published" : "Published",
          value: formatPublicDate(document.date),
        }
      : null,
    document.format ? { label: withheld ? "File format" : "Format", value: document.format } : null,
    document.fileSize ? { label: "File size", value: document.fileSize } : null,
    document.status
      ? { label: withheld ? "Record status" : "Status", value: document.status }
      : null,
    ...additionalMetadata,
  ].filter((entry): entry is AdditionalMetadataEntry => entry !== null);

  return (
    <ResponsiveDialog
      open={open && document !== null}
      onOpenChange={onOpenChange}
      title={dialogTitle}
      description={dialogDescription}
      closeLabel={closeLabel}
      className={["public-document-viewer-dialog", title && "has-context-title", className]
        .filter(Boolean)
        .join(" ")}
    >
      {open && document ? (
        <div className="document-viewer-content">
          <div className="document-viewer-summary" aria-label="Document summary">
            {document.type ? <span>{document.type}</span> : null}
            {document.date ? <time>{formatPublicDate(document.date)}</time> : null}
            {document.amountCents !== undefined && document.amountCents !== null ? (
              <strong>{formatMoney(document.amountCents)}</strong>
            ) : null}
          </div>

          {originalUrl || onCopyLink ? (
            <div className="document-viewer-primary-actions">
              {originalUrl ? (
                <a
                  href={originalUrl}
                  download
                  referrerPolicy="no-referrer"
                  className="document-viewer-download"
                >
                  Download file <span aria-hidden="true">↓</span>
                </a>
              ) : null}
              {originalUrl ? (
                <a
                  href={originalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  className="document-viewer-fallback-link"
                >
                  Open original file <ActionArrow />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : null}
              {onCopyLink ? (
                <DocumentCopyLink key={copyLinkKey ?? document.id} onCopyLink={onCopyLink} />
              ) : null}
            </div>
          ) : null}

          {pdfUrl ? (
            <DocumentFrame
              key={`${document.id}:${pdfUrl}`}
              pdfUrl={pdfUrl}
              title={`${document.title} (${document.id})`}
            />
          ) : (
            <div className="document-viewer-no-file">
              <p>{withheld ? WITHHELD_DOCUMENT_MESSAGE : "Document preview unavailable."}</p>
            </div>
          )}

          <section className="document-viewer-secondary-details" aria-label="Document details">
            <h3 className="document-viewer-secondary-title">Record details</h3>
            <dl className="document-viewer-meta-grid">
              {coreMetadata.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {document.receipt || document.category ? (
            <aside className="document-viewer-linked-spending" aria-label="Linked spending">
              <strong>Linked spending</strong>
              <p>
                {document.category ? `${document.category} · ` : ""}
                {document.receipt ? `Receipt ${document.receipt}` : "Supporting record"}
              </p>
            </aside>
          ) : null}

          {hasCustomSecondaryContent ? (
            <div className="document-viewer-custom-secondary">{document.secondaryContent}</div>
          ) : null}
        </div>
      ) : null}
    </ResponsiveDialog>
  );
}
