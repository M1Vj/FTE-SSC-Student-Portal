"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { observeSectionArrivals } from "./section-arrival";

/**
 * Blocks that settle by a few pixels the first time they scroll into view.
 * They are never hidden: content must not depend on an animation to show.
 */
export const ARRIVAL_SELECTORS: readonly string[] = [
  ".public-sections > section > header",
  ".project-showcase-rail",
  ".event-index > .event-index-row",
  ".event-index-list > .event-index-row",
  ".all-projects-grid > .all-projects-card",
  ".event-article > .event-article-related",
];

export function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    let timer = 0;
    let dispose: (() => void) | undefined;
    const arm = () => {
      timer = window.setTimeout(() => {
        const main = document.getElementById("main-content");
        if (main) dispose = observeSectionArrivals(main, ARRIVAL_SELECTORS.join(","));
      }, 250);
    };
    if (document.readyState === "complete") arm();
    else window.addEventListener("load", arm, { once: true });
    return () => {
      window.removeEventListener("load", arm);
      clearTimeout(timer);
      dispose?.();
    };
  }, [pathname]);

  return null;
}
