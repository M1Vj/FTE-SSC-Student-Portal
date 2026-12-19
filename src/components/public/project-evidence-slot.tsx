"use client";

import Image from "next/image";
import { useState } from "react";

export function ProjectEvidenceSlot({ slug, title }: { slug: string; title: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className="project-card-slot"
        role="img"
        aria-label={`Project evidence reference slot for ${title}`}
      >
        <span className="project-card-slot-glyph" aria-hidden="true">
          ▧
        </span>
      </div>
    );
  }

  return (
    <div
      className="project-card-slot project-card-slot-photo"
      role="img"
      aria-label={`Project evidence photograph for ${title}`}
      style={{ position: "relative", overflow: "hidden", padding: 0 }}
    >
      <Image
        src={`/images/projects/${slug}-cover.jpg`}
        alt=""
        fill
        sizes="(max-width: 720px) 90vw, 400px"
        style={{ objectFit: "cover" }}
        onError={() => setFailed(true)}
      />
    </div>
  );
}
