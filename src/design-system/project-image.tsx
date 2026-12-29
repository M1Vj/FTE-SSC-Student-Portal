"use client";

import { useState } from "react";
import Image from "next/image";

type ProjectImageProps = {
  src?: string;
  title: string;
  fill?: boolean;
  priority?: boolean;
  sizes: string;
};

export function ProjectImage(props: ProjectImageProps) {
  return <ProjectImageSource key={props.src} {...props} />;
}

function ProjectImageSource({
  src,
  title,
  fill = false,
  priority = false,
  sizes,
}: ProjectImageProps) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className="ds-project-image-fallback"
        role="img"
        aria-label={`Photograph unavailable for ${title}`}
      >
        <svg
          aria-hidden="true"
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m3 18 5-5 3 3 5-6 5 6" />
        </svg>
      </div>
    );
  }

  return (
    <Image
      src={src}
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
