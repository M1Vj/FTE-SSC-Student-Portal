"use client";

import type { FocusEvent, ReactNode } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

type PublicTitleDisclosureProps = Readonly<{
  title: string;
  children: ReactNode;
  ariaLabel?: string;
}>;

/**
 * Keeps optional context beside a visible heading. Pointer hover and keyboard
 * focus preview the context; the title and adjacent info button toggle it for touch users.
 */
export function PublicTitleDisclosure({
  title,
  children,
  ariaLabel = "More about this report",
}: PublicTitleDisclosureProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pointerFocusRef = useRef(false);
  const [toggleOpen, setToggleOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [isInteractive, setIsInteractive] = useState(false);
  const baseId = useId().replaceAll(":", "");
  const headingId = `${baseId}-heading`;
  const panelId = `${baseId}-panel`;
  const isOpen = toggleOpen || hoverOpen || focusOpen;

  useEffect(() => {
    const readinessFrame = window.requestAnimationFrame(() => setIsInteractive(true));
    return () => window.cancelAnimationFrame(readinessFrame);
  }, []);

  const close = useCallback(() => {
    setToggleOpen(false);
    setHoverOpen(false);
    setFocusOpen(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [close, isOpen]);

  const handleFocus = () => {
    if (pointerFocusRef.current) {
      pointerFocusRef.current = false;
      return;
    }
    setFocusOpen(true);
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !rootRef.current?.contains(nextTarget)) {
      setFocusOpen(false);
    }
  };

  return (
    <div
      ref={rootRef}
      className="public-title-disclosure"
      data-public-title-disclosure
      data-disclosure-ready={isInteractive ? "true" : "false"}
      data-disclosure-open={isOpen ? "true" : "false"}
      onMouseEnter={() => setHoverOpen(true)}
      onMouseLeave={() => setHoverOpen(false)}
      onFocusCapture={handleFocus}
      onBlurCapture={handleBlur}
    >
      <div className="public-title-disclosure-heading">
        <h3 id={headingId}>
          <button
            type="button"
            className="public-title-disclosure-title"
            aria-controls={panelId}
            aria-expanded={isOpen}
            onPointerDown={() => {
              pointerFocusRef.current = true;
              window.setTimeout(() => {
                pointerFocusRef.current = false;
              }, 0);
            }}
            onClick={() => {
              setFocusOpen(false);
              setHoverOpen(false);
              setToggleOpen((current) => !current);
            }}
          >
            {title}
          </button>
        </h3>
        <button
          type="button"
          className="public-title-disclosure-trigger"
          disabled={!isInteractive}
          aria-label={ariaLabel}
          aria-controls={panelId}
          aria-expanded={isOpen}
          onPointerDown={() => {
            pointerFocusRef.current = true;
            window.setTimeout(() => {
              pointerFocusRef.current = false;
            }, 0);
          }}
          onClick={() => {
            setFocusOpen(false);
            setHoverOpen(false);
            setToggleOpen((current) => !current);
          }}
        >
          <span aria-hidden="true">i</span>
        </button>
      </div>
      <div
        id={panelId}
        className="public-title-disclosure-panel"
        data-public-title-disclosure-panel
        role="region"
        aria-labelledby={headingId}
        hidden={!isOpen}
      >
        {children}
      </div>
    </div>
  );
}
