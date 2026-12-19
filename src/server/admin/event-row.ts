import type { AdminEvent } from "@/domain/events";
import { eventCover } from "@/domain/events";
import { parseCreateEvent, isEntityVersionStamp } from "./validation";

export function parseAdminEventRow(raw: unknown): AdminEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (
    typeof row.id !== "string" ||
    typeof row.published !== "boolean" ||
    !isEntityVersionStamp(row.updated_at) ||
    !Array.isArray(row.event_images)
  )
    return null;
  const images = row.event_images.map((rawImage: unknown) => {
    if (!rawImage || typeof rawImage !== "object" || Array.isArray(rawImage)) return null;
    const image = rawImage as Record<string, unknown>;
    return {
      position: image.position,
      src: image.src,
      alt: image.alt,
      caption: image.caption ?? "",
      isCover: image.is_cover,
    };
  });
  if (
    images.some(
      (image) =>
        !image ||
        !Number.isInteger(image.position) ||
        Number(image.position) < 0 ||
        Number(image.position) > 11,
    )
  )
    return null;
  if (new Set(images.map((image) => image?.position)).size !== images.length) return null;
  const sorted = images
    .filter((image) => image !== null)
    .sort((a, b) => Number(a.position) - Number(b.position));
  const checked = parseCreateEvent({
    termId: row.term_id,
    slug: row.slug,
    title: row.title,
    date: row.event_date,
    location: row.location,
    summary: row.summary,
    article: row.article,
    images: sorted.map(({ src, alt, caption, isCover }) => ({ src, alt, caption, isCover })),
  });
  if (!checked.ok) return null;
  return {
    ...checked.value,
    ...eventCover(checked.value.images),
    id: row.id,
    published: row.published,
    updatedAt: row.updated_at as string,
  };
}
