"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import type { AcademicTerm } from "@/domain/public-board";
import { academicYearLabel, storyTermLabel } from "@/domain/project-story-label";
import { usePublicPopoverMotion } from "./morph-dialog";

type TermSelectorProps = Readonly<{
  terms: readonly AcademicTerm[];
  currentTerm?: AcademicTerm;
  value: string;
  ready?: boolean;
  onChange: (value: string) => void;
}>;

type MenuKey = "ArrowDown" | "ArrowUp" | "End" | "Enter" | "Escape" | "Home" | " ";

// Navigation can replace the selector, so the focus intent must survive its unmount.
let pendingFocusTerm: string | undefined;

function formatTermStatus(term: AcademicTerm): string {
  return term.isCurrent ? "Current" : "Past term";
}

function TermLabel({ term }: Readonly<{ term: AcademicTerm }>) {
  const [name, year] = storyTermLabel(term).split(" · ");
  return (
    <>
      <span className="term-selector-name-token">{name}</span>
      <span className="term-selector-inline-separator" aria-hidden="true">
        {" · "}
      </span>
      <span className="term-selector-year-token">{year}</span>
    </>
  );
}

function groupTermsByAcademicYear(values: readonly AcademicTerm[]) {
  const groups = new Map<string, AcademicTerm[]>();
  for (const term of values) {
    const group = groups.get(term.academicYear) ?? [];
    group.push(term);
    groups.set(term.academicYear, group);
  }
  return [...groups.entries()];
}

function isMenuKey(key: string): key is MenuKey {
  return ["ArrowDown", "ArrowUp", "End", "Enter", "Escape", "Home", " "].includes(key);
}

export function publishedTerms(terms: readonly AcademicTerm[]) {
  return terms
    .filter((term) => term.publicationStatus === "published")
    .sort((left, right) => {
      const yearOrder = right.academicYear.localeCompare(left.academicYear);
      return yearOrder || right.startsOn.localeCompare(left.startsOn);
    });
}

export function TermSelectorPlaceholder({
  terms,
  currentTerm,
  value,
}: Omit<TermSelectorProps, "onChange" | "ready">) {
  const sortedTerms = publishedTerms(terms);
  const selected =
    sortedTerms.find((term) => term.slug === value) ??
    sortedTerms.find((term) => term.id === currentTerm?.id);
  return (
    <div className="term-selector" aria-hidden="true" inert>
      <span className="term-selector-label">Semester</span>
      <span className="term-selector-placeholder">
        <span className="term-selector-value">
          {selected ? <TermLabel term={selected} /> : "No semester selected"}
        </span>
        <svg className="term-selector-chevron" viewBox="0 0 12 8" aria-hidden="true">
          <path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </span>
    </div>
  );
}

export function TermSelector({
  terms,
  currentTerm,
  value,
  ready = true,
  onChange,
}: TermSelectorProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  useLayoutEffect(() => {
    // The mobile header hides the selector until its native links give way to the menu.
    if (!ready || pendingFocusTerm !== value) return;
    pendingFocusTerm = undefined;
    if (
      document.activeElement === document.body ||
      rootRef.current?.contains(document.activeElement)
    )
      triggerRef.current?.focus({ preventScroll: true });
  }, [ready, value]);
  useLayoutEffect(() => {
    if (!menuOpen) return;
    const sizeMenu = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const availableWidth = Math.min(
        window.innerWidth - 24,
        trigger.getBoundingClientRect().right - 12,
      );
      rootRef.current?.style.setProperty(
        "--term-menu-max-width",
        `${Math.max(0, availableWidth)}px`,
      );
    };
    let frame = 0;
    const handleResize = () => {
      sizeMenu();
      if (frame) window.cancelAnimationFrame(frame);
      // The header moves the trigger on the next frame, so measure again after that.
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(sizeMenu);
      });
    };
    sizeMenu();
    window.addEventListener("resize", handleResize);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", handleResize);
    };
  }, [menuOpen]);
  usePublicPopoverMotion(listboxRef, triggerRef, menuOpen);

  const sortedTerms = useMemo(() => publishedTerms(terms), [terms]);
  const termGroups = useMemo(() => groupTermsByAcademicYear(sortedTerms), [sortedTerms]);
  const selectedDetails =
    sortedTerms.find((term) => term.slug === value) ??
    sortedTerms.find((term) => term.id === currentTerm?.id);
  const selectedIndex = Math.max(
    0,
    sortedTerms.findIndex((term) => term.slug === selectedDetails?.slug),
  );
  const clampedActiveIndex = Math.min(activeIndex, Math.max(sortedTerms.length - 1, 0));
  const labelId = `${id}-label`;
  const listboxId = `${id}-listbox`;
  const contextId = `${id}-context`;
  const activeOptionId = sortedTerms[clampedActiveIndex]
    ? `${id}-option-${clampedActiveIndex}`
    : undefined;

  useEffect(() => {
    if (!menuOpen) return;

    const frame = window.requestAnimationFrame(() =>
      listboxRef.current?.focus({ preventScroll: true }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen || !activeOptionId) return;
    const frame = window.requestAnimationFrame(() => {
      const listbox = listboxRef.current;
      const option = document.getElementById(activeOptionId);
      if (!listbox || !option) return;
      const listboxBounds = listbox.getBoundingClientRect();
      const optionBounds = option.getBoundingClientRect();
      if (optionBounds.top < listboxBounds.top) {
        listbox.scrollTop += optionBounds.top - listboxBounds.top;
      } else if (optionBounds.bottom > listboxBounds.bottom) {
        listbox.scrollTop += optionBounds.bottom - listboxBounds.bottom;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeIndex, activeOptionId, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;

    const closeOnOutsidePointer = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [menuOpen]);

  function closeMenu({ restoreFocus = false }: { restoreFocus?: boolean } = {}) {
    setMenuOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  }

  function openMenu() {
    setActiveIndex(selectedIndex);
    setMenuOpen(true);
  }

  function selectTerm(index: number, keyboard = false) {
    const nextTerm = sortedTerms[index];
    if (!nextTerm) return;

    const restoreFocus = keyboard || !!listboxRef.current?.contains(document.activeElement);
    // Selecting a term navigates and replaces this control. Keep the focus
    // contract for pointer activation too, since the old option may no longer
    // be the active element when the click handler runs.
    pendingFocusTerm = nextTerm.slug !== value ? nextTerm.slug : undefined;
    closeMenu({ restoreFocus });
    onChange(nextTerm.slug);
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Tab") {
      closeMenu();
      return;
    }

    if (!isMenuKey(event.key)) return;

    event.preventDefault();
    switch (event.key) {
      case "ArrowDown":
        setActiveIndex((index) => Math.min(index + 1, sortedTerms.length - 1));
        break;
      case "ArrowUp":
        setActiveIndex((index) => Math.max(index - 1, 0));
        break;
      case "Home":
        setActiveIndex(0);
        break;
      case "End":
        setActiveIndex(Math.max(sortedTerms.length - 1, 0));
        break;
      case "Enter":
      case " ":
        selectTerm(clampedActiveIndex, true);
        break;
      case "Escape":
        event.stopPropagation();
        closeMenu({ restoreFocus: true });
        break;
    }
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!menuOpen && ["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      openMenu();
      return;
    }

    if (menuOpen) handleMenuKeyDown(event);
  }

  function handleTriggerClick() {
    if (menuOpen) {
      closeMenu();
    } else {
      openMenu();
    }
  }

  function handleFocusOut(event: FocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !rootRef.current?.contains(nextTarget)) {
      closeMenu();
    }
  }

  const selectedLabel = selectedDetails ? storyTermLabel(selectedDetails) : "No semester selected";
  const selectedStatus = selectedDetails ? formatTermStatus(selectedDetails) : "";

  return (
    <div ref={rootRef} className="term-selector" onBlur={handleFocusOut}>
      <span id={labelId} className="term-selector-label">
        Semester
      </span>
      <button
        ref={triggerRef}
        type="button"
        className="term-selector-trigger"
        aria-labelledby={`${labelId} ${id}-value`}
        aria-describedby={contextId}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-controls={listboxId}
        disabled={sortedTerms.length === 0}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        <span id={`${id}-value`} className="term-selector-value">
          {selectedDetails ? <TermLabel term={selectedDetails} /> : selectedLabel}
        </span>
        <svg className="term-selector-chevron" viewBox="0 0 12 8" aria-hidden="true">
          <path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
      <span id={contextId} className="term-context">
        {selectedStatus}
      </span>

      <div
        ref={listboxRef}
        id={listboxId}
        className="term-selector-menu"
        role="listbox"
        aria-labelledby={labelId}
        aria-activedescendant={menuOpen ? activeOptionId : undefined}
        tabIndex={menuOpen ? 0 : -1}
        hidden={!menuOpen}
        inert={!menuOpen}
        aria-hidden={!menuOpen}
        onKeyDown={handleMenuKeyDown}
      >
        {termGroups.map(([academicYear, academicTerms]) => (
          <div
            key={academicYear}
            className="term-selector-group"
            role="group"
            aria-label={`AY ${academicYearLabel(academicYear)}`}
          >
            <p className="term-selector-group-label">AY {academicYearLabel(academicYear)}</p>
            {academicTerms.map((term) => {
              const optionIndex = sortedTerms.findIndex(
                (candidate) => candidate.slug === term.slug,
              );
              const isSelected = term.slug === selectedDetails?.slug;
              const isActive = optionIndex === clampedActiveIndex;

              return (
                <button
                  key={term.slug}
                  id={`${id}-option-${optionIndex}`}
                  type="button"
                  className="term-selector-option"
                  role="option"
                  aria-selected={isSelected}
                  data-active={isActive ? "true" : undefined}
                  tabIndex={-1}
                  onMouseEnter={() => setActiveIndex(optionIndex)}
                  onClick={() => selectTerm(optionIndex)}
                >
                  <span className="term-selector-option-copy">
                    <span className="term-selector-option-label">{term.name}</span>
                    <span className="term-selector-option-status">{formatTermStatus(term)}</span>
                  </span>
                  <span
                    className="term-selector-option-check"
                    data-selection-indicator
                    aria-hidden="true"
                  >
                    <svg viewBox="0 0 16 16">
                      <path
                        d="m3.25 8.25 3 3 6.5-6.5"
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                      />
                    </svg>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <span className="term-announcement" aria-live="polite" aria-atomic="true">
        {selectedDetails ? `${selectedLabel}. ${selectedStatus}.` : selectedLabel}
      </span>
    </div>
  );
}
