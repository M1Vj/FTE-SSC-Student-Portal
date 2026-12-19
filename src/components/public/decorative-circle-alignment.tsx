"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";

/** P22 moves only decorative paint; content and circle dimensions stay intact. */
export function DecorativeCircleAlignment() {
  const pathname = usePathname();
  useLayoutEffect(() => {
    // The offsets live on <html>, not on the React-owned surfaces, so the server-rendered
    // markup never differs from the client (an inline style there caused a hydration mismatch).
    const root = document.documentElement;
    const pairs = [
      [".home-hero .event-hero", ".home-hero-copy", "hero"],
      [".public-footer", ".public-footer-signature", "footer"],
    ].flatMap(([surfaceSelector, copySelector, name]) => {
      const surface = document.querySelector<HTMLElement>(surfaceSelector);
      const copy = surface?.querySelector<HTMLElement>(copySelector);
      return surface && copy ? [{ surface, copy, name }] : [];
    });
    const align = () => {
      const centers = pairs.map(({ surface, copy }) => {
        const s = surface.getBoundingClientRect(),
          c = copy.getBoundingClientRect();
        const center = c.left + c.width / 2 - s.left - surface.clientLeft;
        return { center, offset: center - surface.clientWidth / 2 };
      });
      pairs.forEach(({ name }, index) => {
        root.style.setProperty(`--circle-copy-center-${name}`, `${centers[index].center}px`);
        root.style.setProperty(`--circle-copy-offset-${name}`, `${centers[index].offset}px`);
      });
    };
    const observer = new ResizeObserver(align);
    pairs.forEach(({ surface, copy }) => {
      observer.observe(surface);
      observer.observe(copy);
    });
    align();
    return () => {
      observer.disconnect();
      pairs.forEach(({ name }) => {
        root.style.removeProperty(`--circle-copy-center-${name}`);
        root.style.removeProperty(`--circle-copy-offset-${name}`);
      });
    };
  }, [pathname]);
  return null;
}
