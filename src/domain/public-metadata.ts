import type { Metadata } from "next";
import type { AcademicTerm } from "./public-board";

/** Only an explicit, published semester may follow a visitor to another page. */
export function publishedRouteTerm(
  values: readonly string[],
  terms: readonly AcademicTerm[],
  pathname?: string,
) {
  let slug = values.length === 1 ? values[0] : undefined;
  // Publication pages read their semester from the route even with a conflicting query.
  if (pathname?.startsWith("/publication/")) {
    try {
      slug = decodeURIComponent(pathname.split("/", 3)[2]);
    } catch {
      return undefined;
    }
  }
  return terms.find((term) => term.publicationStatus === "published" && term.slug === slug);
}

export function publicCanonical(
  path: string,
  term?: Pick<AcademicTerm, "slug" | "isCurrent">,
): string {
  return term && !term.isCurrent ? `${path}?term=${encodeURIComponent(term.slug)}` : path;
}

export function storySocialMetadata(
  title: string,
  description: string,
): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: {
      title,
      description,
      type: "article",
      images: [{ url: "/brand/ssc-logo-blue.svg", alt: "FTE SSC Student Portal" }],
    },
    twitter: {
      card: "summary",
      title,
      description,
      images: ["/brand/ssc-logo-blue.svg"],
    },
  };
}
