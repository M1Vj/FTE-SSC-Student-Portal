"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useSearchParams } from "next/navigation";
import { BrandMark } from "./brand-mark";
import { ROUTE_PENDING_CANCEL_EVENT } from "./route-pending-events";
import "../../../styles/loading-overlay.css";

const DELAY_MS = 150;
const EXIT_MS = 250;
// A captured click can be intercepted before a navigation ever commits.
const CLICK_TIMEOUT_MS = 15_000;
const FALLBACK_EVENT = "fte-route-fallback-change";
let fallbackCount = 0;

export function scheduleRoutePendingReveal(reveal: () => void) {
  return window.setTimeout(reveal, DELAY_MS);
}

function routeKey(pathname: string, search: string) {
  return search ? `${pathname}?${search}` : pathname;
}

export function shouldStartRoutePending(href: string, from: URL) {
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  const target = new URL(href, from);
  // API links include attachment redirects. A download never commits a page.
  if (target.origin !== from.origin || target.pathname.startsWith("/api/")) return false;
  return (
    target.pathname !== from.pathname ||
    target.searchParams.toString() !== from.searchParams.toString()
  );
}

function LoaderArtwork() {
  return (
    <div className="public-loader-mark">
      <span className="public-loader-glow" aria-hidden="true" />
      <BrandMark size="100%" tone="brand" animated />
      <span className="public-loader-progress" aria-hidden="true" />
      <span className="public-loader-caption">Loading</span>
    </div>
  );
}

export function RouteLoadingFallback() {
  useEffect(() => {
    fallbackCount += 1;
    const main = document.querySelector<HTMLElement>("[data-public-main]");
    if (main) main.dataset.routeLoading = "true";
    window.dispatchEvent(new Event(FALLBACK_EVENT));
    return () => {
      fallbackCount -= 1;
      if (fallbackCount === 0) {
        const activeMain = document.querySelector<HTMLElement>("[data-public-main]");
        if (activeMain) delete activeMain.dataset.routeLoading;
      }
      window.dispatchEvent(new Event(FALLBACK_EVENT));
    };
  }, []);

  return (
    <div className="public-loader-reserve" aria-busy="true">
      <div className="public-loader public-loader--inline" role="status" aria-label="Loading page">
        <LoaderArtwork />
      </div>
      <p className="sr-only">Loading… Published portal information is loading.</p>
    </div>
  );
}

function PortalOverlay({ exiting }: { exiting: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.showPopover?.();
    document.body.dataset.routeLoaderOpen = "true";
    return () => {
      delete document.body.dataset.routeLoaderOpen;
      if (typeof element.hidePopover === "function" && element.matches(":popover-open"))
        element.hidePopover();
    };
  }, []);

  return createPortal(
    <div
      ref={ref}
      popover="manual"
      className="public-loader public-loader--portal"
      data-exiting={exiting ? "true" : undefined}
      role="status"
      aria-label="Loading page"
      aria-busy={!exiting}
    >
      <LoaderArtwork />
    </div>,
    document.body,
  );
}

export type RoutePendingPhase = "hidden" | "visible" | "exiting";

export function createRoutePendingController({
  reducedMotion,
  setPhase,
  getFallbackCount,
}: {
  reducedMotion: () => boolean;
  setPhase: (next: RoutePendingPhase | ((value: RoutePendingPhase) => RoutePendingPhase)) => void;
  getFallbackCount: () => number;
}) {
  let origin: string | null = null;
  let armTimer: number | undefined;
  let exitTimer: number | undefined;
  let clickTimer: number | undefined;

  const clearTimers = () => {
    window.clearTimeout(armTimer);
    window.clearTimeout(exitTimer);
  };
  const show = () => {
    clearTimers();
    armTimer = scheduleRoutePendingReveal(() => setPhase("visible"));
  };
  const hide = () => {
    clearTimers();
    if (reducedMotion()) setPhase("hidden");
    else {
      setPhase((value) => (value === "hidden" ? value : "exiting"));
      exitTimer = window.setTimeout(() => setPhase("hidden"), EXIT_MS);
    }
  };
  const cancel = () => {
    window.clearTimeout(clickTimer);
    origin = null;
    if (getFallbackCount() === 0) hide();
  };
  const start = (from: string) => {
    origin = from;
    window.clearTimeout(clickTimer);
    clickTimer = window.setTimeout(cancel, CLICK_TIMEOUT_MS);
    show();
  };
  const arrive = (current: string) => {
    if (origin !== null && origin !== current) cancel();
  };
  const fallbackChange = () => {
    if (getFallbackCount() > 0) show();
    else if (origin === null) hide();
  };

  const dispose = () => {
    window.clearTimeout(clickTimer);
    clearTimers();
  };
  return { start, cancel, arrive, fallbackChange, dispose };
}

export function RoutePendingIndicator() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = routeKey(pathname, searchParams.toString());
  const [phase, setPhase] = useState<RoutePendingPhase>("hidden");
  const controllerRef = useRef<ReturnType<typeof createRoutePendingController> | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const controller = createRoutePendingController({
      reducedMotion: () => reduced.matches,
      setPhase,
      getFallbackCount: () => fallbackCount,
    });
    controllerRef.current = controller;
    const onFallback = () => controller.fallbackChange();
    const onCancel = () => controller.cancel();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) controller.cancel();
    };
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]");
      if (!anchor || anchor.hasAttribute("download")) return;
      const target = anchor.getAttribute("target");
      if (target && target !== "_self") return;
      const from = new URL(window.location.href);
      if (!shouldStartRoutePending(anchor.getAttribute("href") ?? "", from)) return;
      controller.start(routeKey(from.pathname, from.searchParams.toString()));
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener(FALLBACK_EVENT, onFallback);
    window.addEventListener(ROUTE_PENDING_CANCEL_EVENT, onCancel);
    window.addEventListener("popstate", onCancel);
    window.addEventListener("pageshow", onPageShow);
    if (fallbackCount > 0) controller.fallbackChange();
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(FALLBACK_EVENT, onFallback);
      window.removeEventListener(ROUTE_PENDING_CANCEL_EVENT, onCancel);
      window.removeEventListener("popstate", onCancel);
      window.removeEventListener("pageshow", onPageShow);
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.arrive(current);
  }, [current]);

  if (phase === "hidden") return null;
  return <PortalOverlay exiting={phase === "exiting"} />;
}
