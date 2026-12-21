"use client";
import Image from "next/image";
import { useState } from "react";
import type { EventImage } from "@/domain/events";
import { canOptimizePublicImage } from "@/lib/public-image";
import { PublicResponsiveDialog } from "./morph-dialog";
import "@/design-system/reference-documents.css";

export function EventGallery({ images, title }: { images: readonly EventImage[]; title: string }) {
  const [index, setIndex] = useState<number | null>(null);
  if (!images.length) return null;
  const image = index === null ? null : images[index];
  const move = (delta: number) =>
    setIndex((current) =>
      current === null ? null : (current + delta + images.length) % images.length,
    );
  return (
    <section
      className="event-gallery"
      aria-labelledby="event-gallery-heading"
      onKeyDown={(event) => {
        if (index !== null && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
          event.preventDefault();
          move(event.key === "ArrowRight" ? 1 : -1);
        }
      }}
    >
      <h2 id="event-gallery-heading">Event photographs</h2>
      <div className="event-gallery-grid">
        {images.map((image, i) => (
          <figure key={`${image.src}-${i}`}>
            <button
              type="button"
              className="event-gallery-thumb"
              aria-label={`Open photograph ${i + 1} of ${images.length}: ${image.alt}`}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setIndex(i);
              }}
            >
              <Image
                src={image.src}
                alt={image.alt}
                width={960}
                height={640}
                unoptimized={!canOptimizePublicImage(image.src)}
                loading="lazy"
                sizes="(min-width: 1200px) 33vw, (min-width: 600px) 50vw, 100vw"
              />
            </button>
            {image.caption ? <figcaption>{image.caption}</figcaption> : null}
          </figure>
        ))}
      </div>
      <PublicResponsiveDialog
        className="public-document-viewer-dialog event-lightbox"
        open={index !== null}
        onOpenChange={(open) => {
          if (!open) setIndex(null);
        }}
        title={`${title} photographs`}
        closeLabel="Close photographs"
      >
        <div className="event-lightbox-content">
          {image ? (
            <figure>
              <Image
                src={image.src}
                alt={image.alt}
                width={1440}
                height={960}
                unoptimized={!canOptimizePublicImage(image.src)}
                loading="eager"
              />
              <figcaption>{image.caption || image.alt}</figcaption>
            </figure>
          ) : null}
          <div className="event-lightbox-controls">
            <button
              type="button"
              disabled={images.length < 2}
              onClick={() => move(-1)}
              aria-label="Previous photograph"
            >
              ← Previous
            </button>
            <span aria-live="polite" aria-atomic="true">
              {index === null ? 0 : index + 1} of {images.length}
            </span>
            <button
              type="button"
              disabled={images.length < 2}
              onClick={() => move(1)}
              aria-label="Next photograph"
            >
              Next →
            </button>
          </div>
        </div>
      </PublicResponsiveDialog>
    </section>
  );
}
