"use client";
import Image from "next/image";
import { useState } from "react";
import type { EventImage } from "@/domain/events";
import { canOptimizePublicImage } from "@/lib/public-image";
import { PublicResponsiveDialog } from "./morph-dialog";
import "@/design-system/reference-documents.css";

function GalleryPhoto({ image, preview = false }: { image: EventImage; preview?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed && preview) return <span>Preview unavailable. Open photograph</span>;
  if (failed) {
    return (
      <div className="event-lightbox-error">
        <p role="status">This photograph could not load.</p>
        <button
          className="ds-button ds-button--secondary"
          type="button"
          onClick={(event) => {
            event.currentTarget.closest("figure")?.focus({ preventScroll: true });
            setFailed(false);
          }}
        >
          Retry photograph
        </button>
      </div>
    );
  }
  return (
    <Image
      src={image.src}
      alt={image.alt}
      width={preview ? 960 : 1440}
      height={preview ? 640 : 960}
      unoptimized={!canOptimizePublicImage(image.src)}
      loading={preview ? "lazy" : "eager"}
      sizes={preview ? "(min-width: 1200px) 33vw, (min-width: 600px) 50vw, 100vw" : undefined}
      onError={() => setFailed(true)}
    />
  );
}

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
        if (
          event.defaultPrevented ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          images.length < 2
        )
          return;
        if (index !== null && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
          event.preventDefault();
          (event.target as HTMLElement).closest("figure")?.focus({ preventScroll: true });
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
              aria-haspopup="dialog"
              aria-label={`Open photograph ${i + 1} of ${images.length}: ${image.alt}`}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setIndex(i);
              }}
            >
              <GalleryPhoto image={image} preview />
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
            <figure tabIndex={-1}>
              <GalleryPhoto key={image.src} image={image} />
              <figcaption>{image.caption || image.alt}</figcaption>
            </figure>
          ) : null}
          <div
            className="event-lightbox-controls"
            role="group"
            aria-label="Photograph navigation"
            aria-keyshortcuts={images.length > 1 ? "ArrowLeft ArrowRight" : undefined}
          >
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
