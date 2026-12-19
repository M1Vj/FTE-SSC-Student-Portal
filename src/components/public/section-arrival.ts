"use client";

import { useEffect, type RefObject } from "react";
import { MOBILE_RENDERING_QUERY } from "./mobile-rendering";

export function useSectionArrival(
  root: RefObject<HTMLElement | null>,
  selector: string,
  revision: unknown,
) {
  useEffect(() => {
    const section = root.current;
    if (!section) return;
    return observeSectionArrivals(section, selector);
  }, [root, selector, revision]);
}

export function observeSectionArrivals(section: HTMLElement, selector: string) {
  if (typeof IntersectionObserver === "undefined") return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const mobile = matchMedia(MOBILE_RENDERING_QUERY);
  const pending = new Set<HTMLElement>();
  const played = new Set<HTMLElement>();
  const active = new Map<HTMLElement, Animation>();
  let disposed = false;
  const drain = () => {
    if (disposed || reduced.matches || mobile.matches) return;
    for (const element of pending) {
      if (active.size >= 4) break;
      pending.delete(element);
      played.add(element);
      const animation = element.animate(
        [
          { opacity: 0.55, transform: "translateY(9px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 600, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
      active.set(element, animation);
      void animation.finished
        .catch(() => undefined)
        .then(() => {
          active.delete(element);
          drain();
        });
    }
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      if (entry.isIntersecting) {
        if (!played.has(element)) pending.add(element);
      } else {
        pending.delete(element);
        active.get(element)?.cancel();
        active.delete(element);
      }
    }
    drain();
  });
  section.querySelectorAll<HTMLElement>(selector).forEach((element) => observer.observe(element));
  const motionChange = () => {
    if (!reduced.matches && !mobile.matches) {
      drain();
      return;
    }
    pending.clear();
    active.forEach((animation) => animation.cancel());
    active.clear();
  };
  reduced.addEventListener("change", motionChange);
  mobile.addEventListener("change", motionChange);
  return () => {
    disposed = true;
    observer.disconnect();
    reduced.removeEventListener("change", motionChange);
    mobile.removeEventListener("change", motionChange);
    active.forEach((animation) => animation.cancel());
  };
}
