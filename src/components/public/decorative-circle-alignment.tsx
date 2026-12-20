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
    const selectors = [
      [".home-hero .event-hero", ".home-hero-copy", "hero"],
      [".public-footer", ".public-footer-signature", "footer"],
    ] as const;
    const clear = (name: string) => {
      root.style.removeProperty(`--circle-copy-center-${name}`);
      root.style.removeProperty(`--circle-copy-offset-${name}`);
    };
    const findPairs = () =>
      selectors.flatMap(([surfaceSelector, copySelector, name]) => {
        const surface = document.querySelector<HTMLElement>(surfaceSelector);
        const copy = surface?.querySelector<HTMLElement>(copySelector);
        return surface && copy ? [{ surface, copy, name }] : [];
      });
    let pairs = findPairs();
    let disposed = false;
    const align = () => {
      if (disposed) return;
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
    const observePairs = () => {
      pairs.forEach(({ surface, copy }) => {
        observer.observe(surface);
        observer.observe(copy);
      });
    };
    observePairs();
    align();

    // A Suspense boundary can reveal or replace either pair without a pathname change.
    // Observe child changes only, not the CSS properties written by align().
    let frame: number | undefined;
    const shell = document.querySelector("[data-public-shell]");
    const mounts = new MutationObserver(() => {
      if (disposed || frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (disposed) return;
        const next = findPairs();
        if (
          next.length === pairs.length &&
          next.every(
            ({ surface, copy, name }, index) =>
              pairs[index].surface === surface &&
              pairs[index].copy === copy &&
              pairs[index].name === name,
          )
        ) {
          return;
        }
        for (const { name } of pairs) {
          if (!next.some((pair) => pair.name === name)) clear(name);
        }
        observer.disconnect();
        pairs = next;
        observePairs();
        align();
      });
    });
    if (shell) mounts.observe(shell, { childList: true, subtree: true });
    return () => {
      disposed = true;
      mounts.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
      observer.disconnect();
      pairs.forEach(({ name }) => clear(name));
    };
  }, [pathname]);
  return null;
}
