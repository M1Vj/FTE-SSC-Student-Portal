import type { Metadata } from "next";
import type { AcademicTerm } from "./public-board";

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
