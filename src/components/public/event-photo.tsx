"use client";

import Image from "next/image";
import { useState } from "react";
import type { CouncilEvent } from "@/domain/events";
import { canOptimizePublicImage } from "@/lib/public-image";

export function EventPhoto({
  event,
  priority = false,
  sizes = "100vw",
}: {
  event: CouncilEvent;
  priority?: boolean;
  sizes?: string;
}) {
  const [failedCover, setFailedCover] = useState<string>();
  return failedCover === event.cover || !event.cover ? (
    <div
      className="event-photo-fallback"
      role="img"
      aria-label={`Photograph unavailable for ${event.title}`}
    />
  ) : (
    <Image
      unoptimized={!canOptimizePublicImage(event.cover)}
      src={event.cover}
      alt={event.imageDescription}
      fill
      sizes={sizes}
      priority={priority}
      fetchPriority={priority ? "high" : undefined}
      onError={() => setFailedCover(event.cover)}
    />
  );
}
