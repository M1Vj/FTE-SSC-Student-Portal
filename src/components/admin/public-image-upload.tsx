"use client";

import { useCallback, useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { Button, Hint, Error as FieldError } from "@/components/admin/ui";

import {
  MAX_PUBLIC_MEDIA_BYTES,
  MAX_PUBLIC_MEDIA_WIDTH,
  PUBLIC_MEDIA_TYPES,
  isSandboxPublicMediaUrl,
} from "@/domain/admin-public-media";
import {
  MAX_RAW_IMAGE_BYTES,
  compressImage,
  isCompressibleImageFile,
} from "@/lib/images/compress-image";

function sourceError(file: Pick<File, "size" | "type"> & { name?: string }) {
  if (!file.size) return "Choose a non-empty image.";
  if (file.size > MAX_RAW_IMAGE_BYTES) return "Choose an image up to 25 MB.";
  return isCompressibleImageFile({ type: file.type, name: file.name ?? "" })
    ? ""
    : "Choose an image file (SVG files are not allowed).";
}

export function publicImageFileError(file: Pick<File, "size" | "type"> & { name?: string }) {
  if (!file.size) return "Choose a non-empty image.";
  if (!PUBLIC_MEDIA_TYPES.some((type) => type === file.type)) {
    return "Choose a JPG, PNG or WebP image.";
  }
  return file.size > MAX_PUBLIC_MEDIA_BYTES ? "Image must be 200 KiB or smaller." : "";
}

/** Track synchronous upload starts too, so Enter cannot save a stale image URL. */
export function useImageUploads() {
  const active = useRef(new Set<string>());
  const [uploading, setUploading] = useState(false);
  const onBusyChange = useCallback((id: string, busy: boolean) => {
    if (busy) active.current.add(id);
    else active.current.delete(id);
    setUploading(active.current.size > 0);
  }, []);
  return { uploading, onBusyChange, isUploading: () => active.current.size > 0 };
}

export function PublicImageUpload({
  id: fieldId,
  label,
  section,
  value,
  onChange,
  onBusyChange,
  error: fieldError,
  showPreview = true,
}: {
  id?: string;
  label: string;
  section: "events" | "payments";
  value: string;
  onChange: (url: string) => void;
  onBusyChange: (id: string, busy: boolean) => void;
  error?: string;
  showPreview?: boolean;
}) {
  const generatedId = useId();
  const id = fieldId ?? generatedId;
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<{ xhr: XMLHttpRequest | null; cancel: () => void } | null>(null);
  const callbacks = useRef({ onChange, onBusyChange });
  useLayoutEffect(() => {
    callbacks.current = { onChange, onBusyChange };
  }, [onChange, onBusyChange]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [failedPreview, setFailedPreview] = useState<string>();
  useEffect(
    () => () => {
      const xhr = request.current?.xhr;
      request.current = null;
      xhr?.abort();
      callbacks.current.onBusyChange(generatedId, false);
    },
    [generatedId],
  );

  async function upload(file?: File) {
    if (!file || request.current) return;
    setNotice("");
    const invalid = sourceError(file);
    setError(invalid);
    if (invalid) {
      input.current?.focus();
      return;
    }
    const finish = (message?: string) => {
      if (request.current !== operation) return;
      request.current = null;
      setBusy(false);
      callbacks.current.onBusyChange(generatedId, false);
      if (message) setError(message);
    };
    const operation = {
      xhr: null as XMLHttpRequest | null,
      cancel: () => {
        if (operation.xhr) operation.xhr.abort();
        else finish("Image compression cancelled.");
      },
    };
    request.current = operation;
    setBusy(true);
    setProgress(null);
    callbacks.current.onBusyChange(generatedId, true);
    try {
      file = await compressImage(file, {
        maxBytes: MAX_PUBLIC_MEDIA_BYTES,
        maxWidth: MAX_PUBLIC_MEDIA_WIDTH,
      });
    } catch (failure) {
      finish(failure instanceof Error ? failure.message : "This image could not be compressed.");
      return;
    }
    if (request.current !== operation) return;
    const outputError = publicImageFileError(file);
    if (outputError) {
      finish(outputError);
      return;
    }
    const xhr = new XMLHttpRequest();
    operation.xhr = xhr;
    setProgress(0);
    xhr.open("POST", `/api/admin/media?section=${section}`);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.timeout = 60000;
    xhr.upload.onprogress = (event) => {
      if (request.current === operation && event.lengthComputable)
        setProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = xhr.ontimeout = () =>
      finish(
        "Upload could not be confirmed. Your previous image is unchanged. Choose the file again to retry; an unattached upload may remain.",
      );
    xhr.onabort = () =>
      finish(
        "Upload cancelled. Your previous image is unchanged. If the server already received it, an unattached upload may remain.",
      );
    xhr.onload = () => {
      if (request.current !== operation) return;
      let result: { url?: unknown; error?: unknown } = {};
      try {
        const parsed: unknown = JSON.parse(xhr.responseText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) result = parsed;
      } catch {
        /* handle malformed response below */
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        finish(
          typeof result.error === "string"
            ? result.error
            : "Image could not be uploaded. Choose the file again to retry.",
        );
        return;
      }
      if (
        typeof result.url !== "string" ||
        !(result.url.startsWith("https://") || isSandboxPublicMediaUrl(result.url, section))
      ) {
        finish(
          "Upload could not be confirmed. Your previous image is unchanged. Choose the file again to retry.",
        );
        return;
      }
      callbacks.current.onChange(result.url);
      setNotice("Image uploaded. Save this form to attach it.");
      finish();
    };
    try {
      xhr.send(file);
    } catch {
      finish("Image could not be uploaded. Choose the file again to retry.");
    }
  }

  return (
    <div className="admin-kit-field" aria-busy={busy}>
      <label className="admin-kit-field__label" htmlFor={id}>
        {label}
      </label>
      {showPreview && value && failedPreview !== value && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={value}
          alt={`${label} preview`}
          style={{ maxWidth: "100%", width: 240, maxHeight: 200, objectFit: "contain" }}
          onError={() => setFailedPreview(value)}
        />
      )}
      {showPreview && value && failedPreview === value && (
        <p>Current image could not be previewed. It is kept unless you replace or remove it.</p>
      )}
      <input
        id={id}
        ref={input}
        type="file"
        className="admin-kit-field__control"
        accept="image/*"
        disabled={busy}
        aria-invalid={!!(error || fieldError)}
        aria-describedby={`${id}-hint${error || fieldError ? ` ${id}-error` : ""}`}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          void upload(file);
        }}
      />
      <Hint id={`${id}-hint`}>
        Any image up to 25 MB (auto-compressed to WebP, up to 200 KiB and 1440 pixels wide; no SVG).
        Upload only images intended to be public, never payment proof or excuse documents. Uploads
        are public immediately; save the form to attach them. Removing or abandoning an image does
        not delete its uploaded file.
      </Hint>
      <div className="pay-admin-actions">
        {busy ? (
          <Button type="button" variant="secondary" onClick={() => request.current?.cancel()}>
            Cancel upload
          </Button>
        ) : value ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              callbacks.current.onChange("");
              setNotice("Image removed from this draft. Save the form to apply the change.");
              setError("");
            }}
          >
            Remove image
          </Button>
        ) : null}
      </div>
      {error || fieldError ? (
        <FieldError id={`${id}-error`}>{error || fieldError}</FieldError>
      ) : null}
      <div role="status">
        {busy ? (
          <>
            <progress
              max={100}
              value={progress ?? undefined}
              aria-label={`${label} upload progress`}
            />{" "}
            {progress === null
              ? "Compressing image…"
              : progress < 100
                ? `Uploading ${progress}%…`
                : "Checking image…"}
          </>
        ) : (
          notice
        )}
      </div>
    </div>
  );
}
