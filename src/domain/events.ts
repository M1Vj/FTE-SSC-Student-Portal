import { isSandboxPublicMediaUrl } from "./admin-public-media";
export type EventImage = Readonly<{
  src: string;
  alt: string;
  caption?: string;
  isCover: boolean;
}>;
export type EventArticleSection = Readonly<{ heading: string; paragraphs: readonly string[] }>;

export type CouncilEvent = Readonly<{
  id: string;
  termId: string;
  slug: string;
  title: string;
  date: string;
  location: string;
  summary: string;
  cover: string;
  imageDescription: string;
  article: readonly EventArticleSection[];
  images?: readonly EventImage[];
  published?: boolean;
}>;

export type AdminEvent = CouncilEvent &
  Readonly<{
    images: readonly EventImage[];
    published: boolean;
    updatedAt: string;
  }>;

export type CreateEventInput = Pick<
  CouncilEvent,
  "termId" | "slug" | "title" | "date" | "location" | "summary" | "article"
> & {
  images: readonly EventImage[];
};
export type EventPatch = {
  -readonly [K in keyof Omit<CreateEventInput, "termId">]?: CreateEventInput[K];
};

export function eventImages(event: CouncilEvent): readonly EventImage[] {
  return (
    event.images ??
    (event.cover ? [{ src: event.cover, alt: event.imageDescription, isCover: true }] : [])
  );
}

export function eventCover(images: readonly EventImage[]): {
  cover: string;
  imageDescription: string;
} {
  const cover = images.find((image) => image.isCover);
  return { cover: cover?.src ?? "", imageDescription: cover?.alt ?? "" };
}

export function isEventImageSource(src: string): boolean {
  if (process.env.NODE_ENV !== "production" && isSandboxPublicMediaUrl(src, "events")) return true;
  if (src.length > 2048 || /[\s\\\p{Cc}]/u.test(src)) return false;
  if (src.startsWith("/images/") || src.startsWith("/uploads/")) {
    try {
      return !decodeURIComponent(src).includes("..") && !/[?#]/.test(src);
    } catch {
      return false;
    }
  }
  try {
    const url = new URL(src);
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

export { formatPublicDate as eventDateLabel } from "@/lib/public-format";

export function validateEvent(event: CouncilEvent): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.slug)) throw new Error("Event slug is invalid");
  const timestamp = Date.parse(`${event.date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(event.date) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== event.date
  ) {
    throw new Error("Event date is invalid");
  }
  if (event.cover && !isEventImageSource(event.cover)) {
    throw new Error("Event cover must be a valid image URL");
  }
  if (![event.title, event.location, event.summary].every((value) => value.trim())) {
    throw new Error("Event requires a title, location, summary and image description");
  }
  if (
    event.article.some(
      (section) =>
        !section.heading.trim() ||
        !section.paragraphs.length ||
        section.paragraphs.some((paragraph) => !paragraph.trim()),
    )
  ) {
    throw new Error("Event article is incomplete");
  }
  const images = eventImages(event);
  if (
    images.length > 12 ||
    (images.length > 0 && images.filter((image) => image.isCover).length !== 1) ||
    images.some((image) => !image.alt.trim() || !isEventImageSource(image.src))
  )
    throw new Error("Event images are invalid");
}
