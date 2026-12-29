"use client";

import { useEffect, useRef, useState } from "react";
import type { AdminOfficer } from "@/domain/admin-data";
import { MIN_OFFICER_PHOTO_SIDE, photoType } from "@/domain/officer-portrait";
import {
  uploadOfficerPhotoAction,
  removeOfficerPhotoAction,
} from "@/server/admin/actions/officers";
import { Button, Hint, Error as FieldError } from "@/components/admin/ui";
import { useDialogSubview } from "@/components/admin/ui/dialogs";
import { OfficerPhotoCropper } from "./officer-photo-cropper";
import {
  MAX_RAW_IMAGE_BYTES,
  decodeImage,
  isCompressibleImageFile,
  looksLikeSvg,
  type DecodedImage,
} from "@/lib/images/compress-image";
import { initials } from "./officers-helpers";

const maxSourceBytes = MAX_RAW_IMAGE_BYTES;
const invalidPhoto = "Choose a valid photo (SVG files are not allowed).";

export function OfficerAvatar({
  officer,
  large = false,
}: {
  officer: Pick<AdminOfficer, "name" | "portraitPath">;
  large?: boolean;
}) {
  const [failedPath, setFailedPath] = useState<string>();
  return (
    <span
      className={`adm-avatar admin-officers-avatar${large ? " admin-officers-avatar--photo" : ""}`}
    >
      {officer.portraitPath && failedPath !== officer.portraitPath ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={officer.portraitPath}
          alt={`Portrait of ${officer.name}`}
          onError={() => setFailedPath(officer.portraitPath)}
        />
      ) : (
        <span aria-hidden="true">{initials(officer.name)}</span>
      )}
    </span>
  );
}

export function OfficerPhoto({
  officer,
  onSaved,
}: {
  officer: AdminOfficer;
  onSaved: (officer: AdminOfficer) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const selection = useRef(0);
  const selectedPhoto = useRef<DecodedImage | null>(null);
  const dialogView = useDialogSubview();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(
    () => () => {
      selection.current++;
      selectedPhoto.current?.release();
      selectedPhoto.current = null;
    },
    [],
  );
  useEffect(() => {
    if (pending || !restoreFocus.current) return;
    const frame = requestAnimationFrame(() => {
      restoreFocus.current = false;
      uploadButton.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pending]);

  async function save(file?: File): Promise<string | null> {
    setError("");
    setMessage("");
    const data = new FormData();
    data.set("id", officer.id);
    data.set("expectedUpdatedAt", officer.updatedAt ?? "");
    if (file) data.set("photo", file);
    setPending(true);
    try {
      const result = await (file ? uploadOfficerPhotoAction(data) : removeOfficerPhotoAction(data));
      if (!result.ok) {
        const failure = result.error.fieldErrors?.photo ?? result.error.message;
        setError(failure);
        return failure;
      }
      onSaved(result.data);
      setMessage(
        result.data.photoCleanupWarning
          ? "Photo saved. The old file could not be removed; contact the administrator."
          : file
            ? "Photo saved."
            : "Photo removed.",
      );
      return null;
    } catch {
      const failure = "Photo could not be saved. Try again.";
      setError(failure);
      return failure;
    } finally {
      restoreFocus.current = true;
      setPending(false);
    }
  }

  async function selectPhoto(file: File) {
    if (!dialogView) return;
    const ticket = ++selection.current;
    setError("");
    setMessage("");
    if (file.size > maxSourceBytes) {
      setError("Choose a photo under 25 MB.");
      return;
    }

    let photo: DecodedImage;
    try {
      if (!isCompressibleImageFile(file)) {
        if (ticket === selection.current) setError(invalidPhoto);
        return;
      }
      const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
      if (looksLikeSvg(head)) {
        if (ticket === selection.current) setError(invalidPhoto);
        return;
      }
      if (ticket !== selection.current) return;
      const sniffed = photoType(head);
      photo = await decodeImage(
        sniffed && file.type !== sniffed.mime ? file.slice(0, file.size, sniffed.mime) : file,
      );
    } catch {
      if (ticket === selection.current) setError(invalidPhoto);
      return;
    }
    if (ticket !== selection.current) {
      photo.release();
      return;
    }
    if (Math.min(photo.width, photo.height) < MIN_OFFICER_PHOTO_SIDE) {
      photo.release();
      setError("Choose a photo at least 200 × 200 pixels.");
      return;
    }

    selectedPhoto.current?.release();
    selectedPhoto.current = photo;
    uploadButton.current?.focus({ preventScroll: true });
    dialogView.show({
      title: "Crop photo",
      body: (
        <OfficerPhotoCropper
          photo={photo}
          onSave={save}
          onCancel={dialogView.back}
          onRelease={() => {
            if (selectedPhoto.current !== photo) return;
            photo.release();
            selectedPhoto.current = null;
          }}
        />
      ),
      footer: null,
    });
  }

  return (
    <section
      className="admin-kit-field admin-officers-photo"
      aria-labelledby="officer-photo-label"
      aria-busy={pending}
    >
      <span id="officer-photo-label" className="admin-kit-field__label">
        Photo
      </span>
      <OfficerAvatar officer={officer} large />
      <div className="admin-officers-photo__buttons">
        <Button
          ref={uploadButton}
          type="button"
          variant="secondary"
          loading={pending}
          aria-describedby={`officer-photo-hint${error ? " officer-photo-error" : ""}`}
          onClick={() => input.current?.click()}
        >
          {officer.portraitPath ? "Replace photo" : "Upload photo"}
        </Button>
        {officer.portraitPath ? (
          <Button type="button" variant="secondary" disabled={pending} onClick={() => save()}>
            Remove photo
          </Button>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/*"
        aria-label="Photo"
        aria-describedby={`officer-photo-hint${error ? " officer-photo-error" : ""}`}
        aria-invalid={!!error}
        disabled={pending}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void selectPhoto(file);
        }}
      />
      <Hint id="officer-photo-hint">
        Any photo up to 25 MB (auto-compressed under 1 MB WebP; no SVG). Choose a photo at least 200
        × 200 pixels, then crop it to save.
      </Hint>
      {error ? <FieldError id="officer-photo-error">{error}</FieldError> : null}
      <span role="status">{pending ? "Saving photo…" : message}</span>
    </section>
  );
}
