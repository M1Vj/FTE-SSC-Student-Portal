"use client";

import { useEffect, useState } from "react";

type StoryRailSection = Readonly<{ href: string; label: string }>;

type ProjectStoryRailProps = Readonly<{
  sections: readonly StoryRailSection[];
  backHref: string;
}>;

function sectionIdFromHref(href: string): string {
  return href.startsWith("#") ? href.slice(1) : href;
}

export function ProjectStoryRail({ sections, backHref }: ProjectStoryRailProps) {
  const firstId = sections[0] ? sectionIdFromHref(sections[0].href) : "";
  const [selectedId, setSelectedId] = useState(firstId);
  const validIds = sections.map((section) => sectionIdFromHref(section.href));
  const activeId = validIds.includes(selectedId) ? selectedId : firstId;

  useEffect(() => {
    const headings = sections
      .map((section) => document.getElementById(sectionIdFromHref(section.href)))
      .filter((element): element is HTMLElement => Boolean(element));
    if (!headings.length) return;

    let frame: number | undefined;
    let settleTimer: number | undefined;

    const computeActiveId = () => {
      frame = undefined;
      const header = document.querySelector<HTMLElement>(
        ".public-site-header, .site-header, header",
      );
      const headerBottom = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
      const rootPadding =
        parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const baseLine = Math.max(headerBottom + 32, Math.min(window.innerHeight * 0.25, 210));
      const atBottom =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
      const hashId = window.location.hash.slice(1);

      if (atBottom && hashId) {
        const hashed = headings.find((heading) => heading.id === hashId);
        if (hashed) {
          const rect = hashed.getBoundingClientRect();
          if (rect.top >= headerBottom - 4 && rect.top < window.innerHeight) {
            setSelectedId(hashed.id);
            return;
          }
        }
      }

      let current = headings[0].id;
      for (const heading of headings) {
        const scrollMargin = parseFloat(getComputedStyle(heading).scrollMarginTop) || 0;
        const threshold = Math.max(baseLine, rootPadding + scrollMargin + 24);
        if (heading.getBoundingClientRect().top <= threshold) {
          current = heading.id;
        } else {
          break;
        }
      }
      setSelectedId(current);
    };

    const scheduleUpdate = () => {
      if (frame === undefined) {
        frame = window.requestAnimationFrame(computeActiveId);
      }
    };

    const handleHashChange = () => {
      const hashId = window.location.hash.slice(1);
      if (hashId && headings.some((heading) => heading.id === hashId)) {
        setSelectedId(hashId);
      }
      scheduleUpdate();
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = undefined;
        scheduleUpdate();
      }, 250);
    };

    scheduleUpdate();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("scrollend", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    window.addEventListener("hashchange", handleHashChange);

    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("scrollend", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, [sections]);

  return (
    <aside className="public-project-story-rail" aria-label="Story sections">
      <nav aria-label="Story chapters">
        <ul className="public-project-story-rail-list">
          {sections.map((section) => {
            const id = sectionIdFromHref(section.href);
            const active = id === activeId;
            return (
              <li key={section.href}>
                <a
                  href={section.href}
                  data-active={active ? "true" : "false"}
                  aria-current={active ? "location" : undefined}
                >
                  {section.label}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
      <a className="public-project-story-back-link" href={backHref}>
        Back to Projects
      </a>
    </aside>
  );
}
