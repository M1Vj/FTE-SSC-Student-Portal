"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { MOBILE_RENDERING_QUERY } from "./mobile-rendering";

export const REVEAL_GROUPS: readonly (readonly [string, string])[] = [
  [
    ".public-sections > section",
    ":scope > header, :scope > .public-section-heading, :scope > .docs-section-head, :scope > .section-head, :scope > .public-documents-panel, :scope > .carousel-wrap",
  ],
  ["#projects", ".project-showcase-toolbar, .project-showcase-rail"],
  ["#funds", ".balance-strip, .reconcile-toggle, .spend-head, .bar-side"],
  [
    ".event-index",
    ":scope > .event-crumb, :scope > .event-index-heading, :scope > .event-index-feature, :scope > .event-index-more, :scope > .event-index-row, .event-index-list > .event-index-row",
  ],
  [
    ".event-article",
    ":scope > .event-back, :scope > .event-article-heading, :scope > .event-article-cover, .event-article-body > *, :scope > .event-article-related",
  ],
  [
    ".all-projects-page",
    ":scope > .all-projects-crumb, :scope > .all-projects-heading, .all-projects-grid > .all-projects-card, :scope > .all-projects-empty",
  ],
  [
    ".public-project-story",
    ":scope > .public-project-story-topline, :scope > .public-project-story-masthead, .public-project-story-layout > aside",
  ],
  [
    ".public-information-page",
    ":scope > .event-back, :scope > .public-information-hero, :scope > .public-information-section, :scope > .public-information-action, :scope > .public-information-note",
  ],
  [
    ".public-access-page",
    ".public-access-entry-panel-heading, .public-access-field-group, .public-access-form-notice, .public-access-submit",
  ],
];

const MAX_STAGGER = 8;

export function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (
      typeof IntersectionObserver === "undefined" ||
      typeof Element.prototype.animate !== "function" ||
      motion.matches ||
      window.matchMedia(MOBILE_RENDERING_QUERY).matches
    ) {
      return;
    }
    const observed = new Set<Element>();
    const effects = new Map<Element, Animation[]>();
    const reveal = (target: Element, instant = false) => {
      const animations = effects.get(target);
      if (!animations) return;
      if (instant) {
        observer.unobserve(target);
        for (const animation of animations) animation.cancel();
        effects.delete(target);
        return;
      }
      for (const animation of animations) animation.play();
      void Promise.all(
        animations.map((animation) => animation.finished.catch(() => undefined)),
      ).then(() => {
        for (const animation of animations) animation.cancel();
        observer.unobserve(target);
        if (effects.get(target) === animations) effects.delete(target);
      });
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            if (effects.get(entry.target)?.some((animation) => animation.playState === "running"))
              reveal(entry.target, true);
            continue;
          }
          reveal(entry.target);
        }
      },
      { threshold: 0, rootMargin: "0px 0px -6% 0px" },
    );
    // Only a running observer may opt into the hidden animation state.
    // Server-rendered content stays visible if hydration or bundles fail.
    document.documentElement.setAttribute("data-scroll-reveal-ready", "");

    let frame = 0;
    let mutationFrame = 0;
    let safetyTimer = 0;
    let disposed = false;
    const arm = () => {
      if (disposed || motion.matches) return;
      for (const element of observed) {
        if (element.isConnected) continue;
        reveal(element, true);
        observed.delete(element);
      }
      const viewportBottom = window.innerHeight;
      for (const [scopeSelector, childSelector] of REVEAL_GROUPS) {
        for (const scope of document.querySelectorAll(scopeSelector)) {
          let index = 0;
          for (const element of scope.querySelectorAll(childSelector)) {
            if (observed.has(element) || element.closest("[data-reveal]") !== null) continue;
            if (!(element instanceof HTMLElement) || element.offsetParent === null) continue;
            let parent = element.parentElement;
            while (parent && !observed.has(parent)) parent = parent.parentElement;
            if (parent) continue;
            if (element.getBoundingClientRect().top < viewportBottom * 0.92) continue;
            // WAAPI keeps the same reveal motion without changing attributes
            // or inline styles on a boundary React may still be hydrating.
            const style = getComputedStyle(element);
            const delay = Math.min(index, MAX_STAGGER) * 55;
            const animations = [
              element.animate([{ opacity: 0 }, { opacity: 1 }], {
                duration: 540,
                delay,
                fill: "backwards",
                easing: style.getPropertyValue("--ease-out-soft").trim() || "ease",
              }),
              element.animate([{ transform: "translate3d(0, 18px, 0)" }, { transform: "none" }], {
                duration: 620,
                delay,
                fill: "backwards",
                easing: style.getPropertyValue("--ease-out-expo").trim() || "ease",
              }),
            ];
            for (const animation of animations) {
              animation.pause();
              animation.currentTime = 0;
            }
            effects.set(element, animations);
            index += 1;
            observed.add(element);
            observer.observe(element);
          }
        }
      }
    };
    const schedule = () => {
      frame = window.setTimeout(() => {
        arm();
        mutationObserver.observe(document.getElementById("main-content") ?? document.body, {
          childList: true,
          subtree: true,
        });
      }, 250);
    };
    const mutationObserver = new MutationObserver(() => {
      if (mutationFrame || disposed) return;
      mutationFrame = window.requestAnimationFrame(() => {
        mutationFrame = 0;
        arm();
      });
    });
    const revealOnFocus = (event: FocusEvent) => {
      if (!(event.target instanceof Element)) return;
      for (const element of observed) if (element.contains(event.target)) reveal(element, true);
    };
    const reduceMotion = () => {
      if (motion.matches) for (const element of observed) reveal(element, true);
    };
    motion.addEventListener("change", reduceMotion);
    document.addEventListener("focusin", revealOnFocus);
    safetyTimer = window.setTimeout(() => {
      for (const element of observed) reveal(element, true);
    }, 6000);
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });

    return () => {
      disposed = true;
      document.documentElement.removeAttribute("data-scroll-reveal-ready");
      window.removeEventListener("load", schedule);
      clearTimeout(frame);
      window.cancelAnimationFrame(mutationFrame);
      clearTimeout(safetyTimer);
      document.removeEventListener("focusin", revealOnFocus);
      motion.removeEventListener("change", reduceMotion);
      mutationObserver.disconnect();
      observer.disconnect();
      for (const element of effects.keys()) reveal(element, true);
    };
  }, [pathname]);

  return null;
}
