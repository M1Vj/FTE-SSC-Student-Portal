"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { storyTermLabel } from "@/domain/project-story-label";
import type { AcademicTerm } from "@/domain/public-board";
import { publicCanonical, publishedRouteTerm } from "@/domain/public-metadata";
import { BrandMark } from "./brand-mark";
import { cancelRoutePendingNavigation, ROUTE_PENDING_CANCEL_EVENT } from "./route-pending-events";
import "../../../styles/loading-overlay.css";

const DELAY_MS = 150;
const EXIT_MS = 250;
const SLOW_MS = 8_000;
// A captured click can be intercepted before a navigation ever commits.
const CLICK_TIMEOUT_MS = 15_000;
const FALLBACK_EVENT = "fte-route-fallback-change";
let fallbackCount = 0;

export type SemesterNavigation = (href: string, label: string) => void;
type RouteRequest = { href: string; label?: string; target: string };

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

export function ordinaryRouteRequest(href: string, from: URL): RouteRequest | null {
  if (!shouldStartRoutePending(href, from)) return null;
  const destination = new URL(href, from);
  return {
    href: destination.href,
    target: routeKey(destination.pathname, destination.searchParams.toString()),
  };
}

function LoaderArtwork({ label }: { label?: string }) {
  return (
    <div className="public-loader-mark">
      <span className="public-loader-glow" aria-hidden="true" />
      <BrandMark size="100%" tone="brand" animated />
      <span className="public-loader-progress" aria-hidden="true" />
      <span className="public-loader-caption">{label ? `Loading ${label}` : "Loading"}</span>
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

type PendingRoute = RouteRequest & { source: string; sourceId?: string };

type LoadingContext = {
  request: PendingRoute | null;
  label?: string;
  terms?: readonly AcademicTerm[];
};

function SlowNavigation({ request, label, terms }: LoadingContext) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [waits, setWaits] = useState(0);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const timer = window.setTimeout(() => dialog.showModal(), SLOW_MS);
    return () => {
      window.clearTimeout(timer);
      if (dialog.open) dialog.close();
    };
  }, [request, waits]);

  const current = new URL(window.location.href);
  const term = publishedRouteTerm(
    current.searchParams.getAll("term"),
    terms ?? [],
    current.pathname,
  );
  const home = publicCanonical("/", term);
  const atHome = !request && current.pathname + current.search === home;

  const committed = (url: URL) =>
    !request || request.target === routeKey(url.pathname, url.searchParams.toString());
  function back() {
    const url = new URL(window.location.href);
    if (!committed(url)) {
      // Supersede the push without leaving the current form or popping an unrelated entry.
      router.replace(url.href, { scroll: false });
      cancelRoutePendingNavigation();
    } else if (request) {
      // Only traverse to the exact entry we left. A replace or an intervening push
      // can put a completely different page immediately behind this one.
      const entry = window.navigation?.currentEntry;
      const previous = entry && window.navigation.entries()[entry.index - 1];
      if (request.sourceId && previous?.id === request.sourceId && previous.url === request.source)
        window.history.back();
      else window.location.replace(request.source);
    } else if (atHome) {
      // There is no earlier route to recover, and loading this URL again is Retry.
      setWaits((count) => count + 1);
    } else {
      window.location.replace(home);
    }
  }

  return (
    <dialog
      ref={ref}
      className="public-loader-recovery"
      aria-labelledby="public-loader-message"
      onCancel={(event) => {
        event.preventDefault();
        back();
      }}
    >
      <p id="public-loader-message">Loading {label ?? "this page"} is taking longer than usual.</p>
      <button
        type="button"
        onClick={() => {
          if (request && !committed(new URL(window.location.href)))
            window.location.assign(request.href);
          else window.location.reload();
        }}
      >
        Retry
      </button>
      <button type="button" onClick={back}>
        {atHome ? "Keep waiting" : "Back"}
      </button>
    </dialog>
  );
}

function PortalOverlay({
  exiting,
  request,
  label,
  terms,
  fallback,
}: LoadingContext & {
  exiting: boolean;
  fallback: boolean;
}) {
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
    >
      <div role="status" aria-live="polite" aria-atomic="true">
        <LoaderArtwork label={label} />
      </div>
      {!exiting && (request || fallback) && (
        <SlowNavigation request={request} label={label} terms={terms} />
      )}
    </div>,
    document.body,
  );
}

export type RoutePendingPhase = "hidden" | "visible" | "exiting";

export function createRoutePendingController({
  reducedMotion,
  setPhase,
  getFallbackCount,
  setRequest,
}: {
  reducedMotion: () => boolean;
  setPhase: (next: RoutePendingPhase | ((value: RoutePendingPhase) => RoutePendingPhase)) => void;
  getFallbackCount: () => number;
  setRequest?: (request: RouteRequest | null) => void;
}) {
  let origin: string | null = null;
  let target: string | null = null;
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
    target = null;
    setRequest?.(null);
    if (getFallbackCount() === 0) hide();
  };
  const start = (from: string, request?: RouteRequest) => {
    origin = from;
    target = request?.target ?? null;
    setRequest?.(request ?? null);
    window.clearTimeout(clickTimer);
    if (!request) clickTimer = window.setTimeout(cancel, CLICK_TIMEOUT_MS);
    show();
  };
  const arrive = (current: string) => {
    if (current === origin) return;
    if (current === target && getFallbackCount() > 0) {
      origin = null;
    } else if (origin !== null || target !== null) cancel();
  };
  const fallbackChange = () => {
    if (getFallbackCount() > 0) show();
    else if (origin === null) cancel();
  };

  const dispose = () => {
    window.clearTimeout(clickTimer);
    clearTimers();
  };
  return { start, cancel, arrive, fallbackChange, dispose };
}

export function RoutePendingIndicator({
  semesterNavigation,
  terms,
}: {
  semesterNavigation?: Ref<SemesterNavigation>;
  terms?: readonly AcademicTerm[];
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = routeKey(pathname, searchParams.toString());
  const [phase, setPhase] = useState<RoutePendingPhase>("hidden");
  const [request, setRequest] = useState<PendingRoute | null>(null);
  const [fallback, setFallback] = useState(false);
  const controllerRef = useRef<ReturnType<typeof createRoutePendingController> | null>(null);

  useImperativeHandle(
    semesterNavigation,
    (): SemesterNavigation => (href, label) => {
      const from = new URL(window.location.href);
      if (!shouldStartRoutePending(href, from)) return;
      const to = new URL(href, from);
      controllerRef.current?.start(routeKey(from.pathname, from.searchParams.toString()), {
        href,
        label,
        target: routeKey(to.pathname, to.searchParams.toString()),
      });
    },
    [],
  );

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const controller = createRoutePendingController({
      reducedMotion: () => reduced.matches,
      setPhase,
      // Capture the actual document URL at the start, never a referrer or a return query.
      setRequest: (next) =>
        setRequest(
          next && {
            ...next,
            source: window.location.href,
            sourceId: window.navigation?.currentEntry?.id,
          },
        ),
      getFallbackCount: () => fallbackCount,
    });
    controllerRef.current = controller;
    const onFallback = () => {
      setFallback(fallbackCount > 0);
      controller.fallbackChange();
    };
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
      const next = ordinaryRouteRequest(anchor.getAttribute("href") ?? "", from);
      if (!next) return;
      controller.start(routeKey(from.pathname, from.searchParams.toString()), next);
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener(FALLBACK_EVENT, onFallback);
    window.addEventListener(ROUTE_PENDING_CANCEL_EVENT, onCancel);
    window.addEventListener("popstate", onCancel);
    window.addEventListener("pageshow", onPageShow);
    if (fallbackCount > 0) onFallback();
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
  // Crossing layouts can remount this indicator inside an already committed fallback.
  const term = publishedRouteTerm(searchParams.getAll("term"), terms ?? [], pathname);
  return (
    <PortalOverlay
      exiting={phase === "exiting"}
      request={request}
      label={request?.label ?? (fallback && term ? storyTermLabel(term) : undefined)}
      terms={terms}
      fallback={fallback && !!terms}
    />
  );
}
