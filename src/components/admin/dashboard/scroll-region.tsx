"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A scroll region that is keyboard reachable only when it actually scrolls.
 *
 * The container is always `overflow-y: auto`, so axe (WCAG 2.1.1
 * scrollable-region-focusable) demands a focus stop whenever content overflows
 * — and a permanent focus stop on a list that never scrolls is a phantom tab
 * position. Measuring after layout is the only way to tell the two apart, so
 * `tabIndex` and `role` are applied only once the element really overflows.
 */
export function ScrollRegion({
  label,
  children,
  scrollParent = "self",
}: {
  label: string;
  children: ReactNode;
  scrollParent?: "self" | "dialog";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Dialogs have one shared body scroller. Focus its content so keyboard
    // scrolling reaches that ancestor without adding a nested scroll area.
    const scroller = scrollParent === "dialog" ? element.closest(".adm-dialog__body") : element;
    if (!scroller) return;
    const measure = () => setScrolls(scroller.scrollHeight > scroller.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (scroller !== element) observer.observe(scroller);
    for (const child of Array.from(element.children)) observer.observe(child);
    setReady(true);
    return () => observer.disconnect();
  }, [children, scrollParent]);

  // The accessible name and tab stop belong on the element that actually
  // scrolls: the dialog's .adm-dialog__body in dialog mode, the region div
  // itself otherwise. Toggling removes stale attributes when the content no
  // longer overflows, so a non-scrolling surface never carries one.
  useEffect(() => {
    const region = ref.current;
    if (!region) return;
    const target = scrollParent === "dialog" ? region.closest(".adm-dialog__body") : region;
    if (!(target instanceof HTMLElement)) return;
    if (scrolls) {
      target.setAttribute("tabindex", "0");
      target.setAttribute("role", "region");
      target.setAttribute("aria-label", label);
    } else {
      target.removeAttribute("tabindex");
      target.removeAttribute("role");
      target.removeAttribute("aria-label");
    }
    return () => {
      target.removeAttribute("tabindex");
      target.removeAttribute("role");
      target.removeAttribute("aria-label");
    };
  }, [scrolls, scrollParent, label]);

  const focusable = scrollParent === "self";
  return (
    <div
      ref={ref}
      className={scrollParent === "dialog" ? "dash-dialog-content" : "dash-scroll"}
      data-scroll-region-ready={ready ? "true" : undefined}
      tabIndex={focusable && scrolls ? 0 : undefined}
      role={focusable && scrolls ? "region" : undefined}
      aria-label={focusable && scrolls ? label : undefined}
    >
      {children}
    </div>
  );
}
