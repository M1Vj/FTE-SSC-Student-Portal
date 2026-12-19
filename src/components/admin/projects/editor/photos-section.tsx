"use client";

import Image from "next/image";
import { useState } from "react";
import type { EditorDraft, PhotoDraft } from "../project-editor-helpers";
import { isImagePath } from "../project-editor-helpers";
import { EditorSection } from "./section";

function CoverPreview({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !isImagePath(src)) return null;
  return (
    <div className="project-editor-cover">
      <Image
        src={src}
        alt={`Cover photo for ${name}`}
        loading="eager"
        fill
        sizes="(max-width: 1023px) 100vw, 880px"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

function EvidenceThumb({ photo }: { photo: PhotoDraft }) {
  const [failed, setFailed] = useState(false);
  if (!isImagePath(photo.src) || failed || photo.src.trim() === "") {
    return null;
  }
  return (
    <div className="project-editor-photo-thumb">
      <Image
        src={photo.src}
        alt={photo.caption.trim() || "Evidence photo"}
        loading="eager"
        fill
        sizes="(max-width: 767px) 50vw, (max-width: 1023px) 33vw, 25vw"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function PhotosSection({
  draft,
  projectName,
  coverSrc,
}: {
  draft: EditorDraft;
  projectName: string;
  coverSrc: string;
}) {
  if (draft.photos.length === 0) return null;

  return (
    <EditorSection id="section-photos" title="Photos" helpId="project-editor.photos">
      {isImagePath(coverSrc) ? <CoverPreview src={coverSrc} name={projectName} /> : null}
      <ul className="project-editor-photo-grid">
        {draft.photos.map((photo) => (
          <li key={photo.key} className="project-editor-photo-card">
            <EvidenceThumb photo={photo} />
            {photo.caption.trim() ? <p>{photo.caption}</p> : null}
          </li>
        ))}
      </ul>
    </EditorSection>
  );
}
