"use client";

import { useEffect, useId, useRef, useState } from "react";
import { syncUnsavedChangesSectionHistory } from "@/components/admin/ui/guarded-link";
import { EditorSectionPicker } from "@/components/admin/ui/interactive";
import type { EditorSection } from "../project-editor-helpers";

/**
 * Use the last section that reached the reading line. At the bottom of the
 * document the final section wins even if it is too short to reach that line.
 */
export function pickActiveSection(
  visibleIds: readonly string[],
  atBottom: boolean,
  sections: readonly { id: string }[],
): string | null {
  if (atBottom && sections.length > 0) return sections[sections.length - 1]?.id ?? null;
  if (visibleIds.length > 0) return visibleIds[visibleIds.length - 1] ?? null;
  return null;
}

function readingEdge(element: HTMLElement) {
  const shell = element.closest(".admin-shell");
  const topbar = shell?.querySelector(".admin-topbar")?.getBoundingClientRect().bottom ?? 0;
  const sidebar = element.closest(".project-editor")?.querySelector(".project-editor-sidebar");
  return (
    topbar +
    (sidebar &&
    window.matchMedia("(max-width: 1023.98px)").matches &&
    getComputedStyle(sidebar).position === "sticky"
      ? sidebar.getBoundingClientRect().height
      : 0)
  );
}

export function jumpToEditorSection(
  id: string,
  {
    focusSection = false,
    useScrollMargin = false,
  }: {
    focusSection?: boolean;
    useScrollMargin?: boolean;
  } = {},
) {
  const section = document.getElementById(id);
  if (!section) return;
  const hash = `#${id}`;
  if (useScrollMargin) {
    // Chromium can still adjust the viewport after the click and focus.
    window.requestAnimationFrame(() => {
      if (section.isConnected && window.location.hash === hash) {
        section.scrollIntoView({ block: "start", behavior: "instant" });
      }
    });
  } else {
    window.scrollBy({
      top: section.getBoundingClientRect().top - readingEdge(section) - 12,
      behavior: "instant",
    });
  }
  if (focusSection) section.focus({ preventScroll: true });
  const previousHref = window.location.href;
  const previousState = window.history.state;
  window.history.replaceState(previousState, "", hash);
  syncUnsavedChangesSectionHistory({ previousHref, previousState, hash });
}

export function SectionNav({
  sections,
  label = "Edit sections",
  tourTarget = "project-editor-sections",
  focusSection = false,
  useScrollMargin = false,
}: {
  sections: readonly EditorSection[];
  label?: string;
  tourTarget?: string;
  focusSection?: boolean;
  useScrollMargin?: boolean;
}) {
  const [active, setActive] = useState<string>(sections[0]?.id ?? "");
  const [overflow, setOverflow] = useState({ start: false, end: false });
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    const nav = list.current;
    if (!nav) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = readingEdge(nav) + 24;
      const visible = sections
        .map(({ id }) => document.getElementById(id))
        .filter((section): section is HTMLElement => !!section)
        .filter((section) => section.getBoundingClientRect().top <= line)
        .map((section) => section.id);
      const atBottom =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      setActive(pickActiveSection(visible, atBottom, sections) ?? sections[0]?.id ?? "");
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const editor = nav.closest(".project-editor");
    const observer = new ResizeObserver(schedule);
    if (editor) observer.observe(editor);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
    };
  }, [sections]);

  useEffect(() => {
    const strip = list.current;
    if (!strip) return;
    const measure = () => syncOverflow(strip);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    for (const link of strip.children) observer.observe(link);
    return () => observer.disconnect();
  }, [sections]);

  useEffect(() => {
    const strip = list.current;
    const link = strip?.querySelector('[aria-current="true"]');
    if (!strip || !link || strip.scrollWidth <= strip.clientWidth) return;
    const viewport = strip.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    if (item.left < viewport.left) strip.scrollLeft += item.left - viewport.left;
    else if (item.right > viewport.right) strip.scrollLeft += item.right - viewport.right;
  }, [active]);

  function syncOverflow(strip: HTMLUListElement) {
    const start = strip.scrollLeft > 1;
    const end = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1;
    setOverflow((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }

  function scrollSections(direction: -1 | 1) {
    const strip = list.current;
    if (strip) strip.scrollBy({ left: direction * strip.clientWidth * 0.8 });
  }

  return (
    <nav className="project-editor-nav" aria-label={label} data-tour={tourTarget || undefined}>
      <EditorSectionPicker
        sections={sections}
        active={active}
        onJump={(id) => {
          jumpToEditorSection(id, { focusSection: true, useScrollMargin });
          setActive(id);
        }}
      />
      {overflow.start ? (
        <button
          type="button"
          className="project-editor-nav__scroll"
          aria-label="Scroll to earlier sections"
          aria-controls={listId}
          onClick={() => scrollSections(-1)}
        >
          <span aria-hidden="true">‹</span>
        </button>
      ) : null}
      <ul id={listId} ref={list} onScroll={(event) => syncOverflow(event.currentTarget)}>
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              aria-current={active === section.id ? "true" : undefined}
              onClick={(event) => {
                event.preventDefault();
                jumpToEditorSection(section.id, { focusSection, useScrollMargin });
                setActive(section.id);
              }}
            >
              {section.label}
            </a>
          </li>
        ))}
      </ul>
      {overflow.end ? (
        <button
          type="button"
          className="project-editor-nav__scroll"
          aria-label="Scroll to later sections"
          aria-controls={listId}
          onClick={() => scrollSections(1)}
        >
          <span aria-hidden="true">›</span>
        </button>
      ) : null}
    </nav>
  );
}
