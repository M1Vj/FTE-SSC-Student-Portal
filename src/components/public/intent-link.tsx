"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ComponentProps } from "react";

const prefetched = new Set<string>();

export function detailPrefetchHref(href: string) {
  if (!/^\/(?:projects|events)\/[^/#?]+\?[^#]+$/u.test(href)) return href;
  const url = new URL(href, "http://localhost");
  const terms = url.searchParams.getAll("term");
  if (terms.length !== 1 || !terms[0]) return href;
  url.searchParams.delete("term");
  return `/publication/${encodeURIComponent(terms[0])}${url.pathname}${url.search}`;
}

export function prefetchDetailIntent(
  href: string,
  prefetch: (href: string) => void,
  seen = prefetched,
) {
  if (!/^\/(?:projects|events)\/[^/#?]+(?:\?[^#]*)?$/u.test(href) || seen.has(href)) return;
  if (seen.size >= 128) seen.delete(seen.values().next().value!);
  seen.add(href);
  prefetch(detailPrefetchHref(href));
}

export default function IntentLink({
  onPointerEnter,
  onFocus,
  ...props
}: ComponentProps<typeof Link>) {
  const router = useRouter();
  const ref = useRef<HTMLAnchorElement>(null);
  const href = typeof props.href === "string" ? props.href : "";
  const publicationHref = detailPrefetchHref(href);
  const intent = () => prefetchDetailIntent(href, (target) => router.prefetch(target));
  useEffect(() => {
    const link = ref.current;
    if (!link) return;
    const touch = () => prefetchDetailIntent(href, (target) => router.prefetch(target));
    link.addEventListener("touchstart", touch, { passive: true });
    return () => link.removeEventListener("touchstart", touch);
  }, [href, router]);
  return (
    <Link
      {...props}
      // Next also warms a searchless route tree; publication paths retain the term.
      prefetch={publicationHref !== href ? false : props.prefetch}
      ref={ref}
      onPointerEnter={(event) => {
        onPointerEnter?.(event);
        intent();
      }}
      onFocus={(event) => {
        onFocus?.(event);
        intent();
      }}
    />
  );
}
