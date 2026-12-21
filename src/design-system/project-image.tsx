"use client";

import { useState } from "react";
import Image from "next/image";

export function ProjectImage({
  slug,
  title,
  fill = false,
  priority = false,
  sizes,
}: {
  slug: string;
  title: string;
  fill?: boolean;
  priority?: boolean;
  sizes: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className="ds-project-image-fallback"
        role="img"
        aria-label={`Photograph unavailable for ${title}`}
      />
    );
  }

  return (
    <Image
      src={`/images/projects/${slug}-cover.jpg`}
      alt={`${title} project photograph`}
      {...(fill ? { fill: true } : { width: 1200, height: 760 })}
      quality={75}
      priority={priority}
      fetchPriority={priority ? "high" : undefined}
      sizes={sizes}
      data-project-image
      onError={() => setFailed(true)}
    />
  );
}
