"use client";

import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from "react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FteSscMark } from "@/components/brand/fte-ssc-mark";
import { FeedbackDialog } from "@/components/public/feedback-dialog";
import {
  RoutePendingIndicator,
  type SemesterNavigation,
} from "@/components/public/route-pending-overlay";
import { LoginIntentOpener } from "@/components/public/login-route-bridge";
import { cancelRoutePendingNavigation } from "@/components/public/route-pending-events";
import {
  publishedTerms,
  TermSelector,
  TermSelectorPlaceholder,
} from "@/components/public/term-selector";
import { ThemeToggle, ThemeTogglePlaceholder } from "@/components/public/theme-toggle";
import {
  usePublicPopoverMotion,
  PUBLIC_MORPH_DURATION_MS,
  PUBLIC_CROSSFADE_DURATION_MS,
} from "./morph-dialog";
import { AdminLoginDialogHost, AdminLoginTrigger } from "@/components/public/admin-login-dialog";
import { LazyFluidBackground as FluidBackground } from "@/components/public/fluid-canvas";
import { BrandBackdrop } from "@/components/public/brand-backdrop";
import { ScrollReveal } from "@/components/public/scroll-reveal";
import { usePublicCopy } from "@/components/public/public-copy";
import { footerStatementSentence, usesLegacyFooterQuote } from "@/domain/site-settings";
import type { AcademicTerm } from "@/domain/public-board";
import { storyTermLabel } from "@/domain/project-story-label";
import { publicCanonical } from "@/domain/public-metadata";
import type { PublicFooterActivity } from "@/domain/site-activity";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";
import { ToastProvider } from "@/components/ui/toast";
import { PublicServiceLinks, PublicServiceTerms } from "./public-service-links";
import "../../../styles/public-service-navigation.css";

const publicExploreLinks = [
  { id: "projects", label: "Projects" },
  { id: "funds", label: "Finance" },
  { id: "documents", label: "Documents" },
] as const;

const publicAboutLinks = [{ id: "officers", label: "Officers" }] as const;

const publicLinks = [...publicExploreLinks, ...publicAboutLinks] as const;

type PublicLink = (typeof publicLinks)[number];

export function visiblePublicLinks(sections?: readonly string[]): readonly PublicLink[] {
  return sections ? publicLinks.filter((link) => sections.includes(link.id)) : publicLinks;
}

type PublicShellProps = Readonly<{
  children: ReactNode;
  terms: readonly AcademicTerm[];
  currentTerm?: AcademicTerm;
  sections?: readonly string[];
  /** Server-formatted edit timestamp; null hides the line. */
  activity?: PublicFooterActivity;
}>;

type PublicNavigationProps = Readonly<{
  terms: readonly AcademicTerm[];
  currentTerm?: AcademicTerm;
  links: readonly PublicLink[];
}>;

function homeHref(term: string, hash?: string): string {
  const query = term ? `?term=${encodeURIComponent(term)}` : "";
  const fragment = hash ? `#${hash}` : "";
  return `/${query}${fragment}`;
}

export function termChangeHref(url: URL, nextTerm: string, selectedTerm?: string) {
  // Reselecting the displayed semester must not abandon a partially filled task.
  if (nextTerm === selectedTerm && /^\/(?:pay|attend)(?:\/|$)/.test(url.pathname)) return null;
  // A detail slug may identify a different item in another semester.
  const section = url.pathname.match(/^\/(?:publication\/[^/]+\/)?(events|projects)(?:\/|$)/);
  if (section) {
    if (nextTerm === selectedTerm) return null;
    return `/${section[1]}?term=${encodeURIComponent(nextTerm)}`;
  }
  if (url.pathname === "/attendance") return `/attendance?term=${encodeURIComponent(nextTerm)}`;
  if (publicRouteKind(url.pathname) !== "home") return homeHref(nextTerm);
  const params = new URLSearchParams(url.search);
  params.set("term", nextTerm);
  return `/?${params}${url.hash}`;
}

export function confirmTermDeparture(pathname: string, label: string) {
  // A restored draft, cart or attachment need not have fired an input event.
  if (!/^\/(?:pay|attend)(?:\/|$)/.test(pathname)) return true;
  if (!document.querySelector("[data-public-main] form")) return true;
  return window.confirm(`Switch to ${label}? You’ll leave this form and may lose unsaved changes.`);
}

function canFocusHeaderControl(node: HTMLElement | null | undefined): node is HTMLElement {
  if (!node?.isConnected) return false;
  if (node.closest('[aria-hidden="true"], [inert]')) return false;
  if (typeof node.checkVisibility === "function") {
    return node.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true });
  }
  return node.getClientRects().length > 0;
}

/**
 * Issue #421: When the mobile menu closes because the viewport widens past the
 * desktop breakpoint, transfer focus only if it currently lives inside the
 * closing menu or on its now-hidden Menu trigger.
 */
export function chooseDesktopMenuCloseFocusTarget({
  activeElement,
  menu,
  menuTrigger,
  header,
}: {
  activeElement: Element | null;
  menu: HTMLElement | null;
  menuTrigger: HTMLElement | null;
  header: HTMLElement | null;
}): HTMLElement | null {
  if (!(activeElement instanceof HTMLElement) || !header) return null;
  const focusInMenu = Boolean(menu?.contains(activeElement));
  const focusOnTrigger = Boolean(menuTrigger?.contains(activeElement));
  if (!focusInMenu && !focusOnTrigger) return null;

  let candidate: HTMLElement | null = null;
  if (focusInMenu) {
    const href = activeElement.tagName === "A" ? activeElement.getAttribute("href") : null;
    if (href) {
      candidate =
        Array.from(header.querySelectorAll<HTMLAnchorElement>(".public-nav a[href]")).find(
          (link) => link.getAttribute("href") === href && canFocusHeaderControl(link),
        ) ?? null;
    } else if (activeElement.classList.contains("public-mobile-admin-trigger")) {
      const desktopAdmin = header.querySelector<HTMLElement>(".public-header-admin");
      if (canFocusHeaderControl(desktopAdmin)) candidate = desktopAdmin;
    }
  }
  if (candidate) return candidate;
  const brand = header.querySelector<HTMLElement>(".public-brand");
  return canFocusHeaderControl(brand) ? brand : null;
}

export function watchMobileMenuDismissal(
  menu: HTMLElement,
  trigger: HTMLElement,
  close: () => void,
) {
  const closeOnOutsidePointer = (event: PointerEvent | FocusEvent) => {
    const target = event.target;
    if (!(target instanceof Node) || menu.contains(target) || trigger.contains(target)) return;
    const restore = event.type === "pointerdown" && menu.contains(document.activeElement);
    close();
    if (restore) {
      // Wait for native pointer focus. Never pull focus off another control.
      window.requestAnimationFrame(() => {
        if (
          trigger.isConnected &&
          (document.activeElement === document.body || menu.contains(document.activeElement))
        ) {
          trigger.focus({ preventScroll: true });
        }
      });
    }
  };
  document.addEventListener("pointerdown", closeOnOutsidePointer);
  document.addEventListener("focusin", closeOnOutsidePointer);
  window.addEventListener("popstate", close);
  return () => {
    document.removeEventListener("pointerdown", closeOnOutsidePointer);
    document.removeEventListener("focusin", closeOnOutsidePointer);
    window.removeEventListener("popstate", close);
  };
}

function resolveTermSelection(
  values: readonly string[],
  terms: readonly AcademicTerm[],
  currentTerm?: AcademicTerm,
  pathname?: string,
) {
  let explicitTerm: AcademicTerm | undefined;
  // Publication pages read their semester from the route even with a conflicting query.
  if (pathname?.startsWith("/publication/")) {
    try {
      const slug = decodeURIComponent(pathname.split("/", 3)[2]);
      explicitTerm = terms.find((term) => term.slug === slug);
    } catch {
      explicitTerm = undefined;
    }
  } else if (values.length === 1) {
    explicitTerm = terms.find((term) => term.slug === values[0]);
  }
  const selectedTerm = explicitTerm ?? currentTerm ?? terms.find((term) => term.isCurrent);
  return { selectedTerm, resolvedTerm: selectedTerm?.slug ?? "" };
}

function PublicNavigationFallback({
  terms,
  currentTerm,
  links,
}: PublicNavigationProps): React.ReactElement {
  const settings = usePublicCopy();
  const hasServices = Boolean(settings.showPayments || settings.showAttendance);
  const { selectedTerm, resolvedTerm: term } = resolveTermSelection(
    [],
    terms,
    currentTerm,
    usePathname(),
  );

  return (
    <header className="site-header public-site-header public-navigation-fallback" aria-busy="true">
      <span className="public-header-surface" aria-hidden="true" />
      <div className="public-header-inner" data-has-services={hasServices ? "true" : undefined}>
        <a
          className="public-brand"
          href={homeHref(term, "main-content")}
          aria-label="FTE SSC Student Portal home"
        >
          <span className="public-brand-mark">
            <FteSscMark decorative />
          </span>
          <span className="public-brand-copy">
            <strong>FTE-SSC</strong>
            <span>Student Portal</span>
          </span>
        </a>
        <nav
          className="public-nav public-navigation-fallback-links"
          aria-label="Public"
          data-has-services={hasServices ? "true" : undefined}
        >
          {links.map((link) => (
            <a key={link.id} href={homeHref(term, link.id)}>
              {link.label}
            </a>
          ))}
          <PublicServiceLinks attendanceHref={publicCanonical("/attendance", selectedTerm)} />
          <span className="public-navigation-fallback-context">Loading portal navigation</span>
        </nav>
        <div className="public-header-actions">
          <TermSelectorPlaceholder terms={terms} currentTerm={currentTerm} value={term} />
          <span className="public-term-separator" aria-hidden="true" />
          <span className="public-access-placeholder" aria-hidden="true" inert>
            Admin login
          </span>
          <ThemeTogglePlaceholder />
          <span
            className="public-menu-placeholder"
            aria-hidden="true"
            style={{ visibility: "hidden" }}
          >
            <span className="public-menu-icon" aria-hidden="true" />
          </span>
          <noscript>
            <a className="public-access-link" href="/access">
              Admin login
            </a>
          </noscript>
        </div>
      </div>
    </header>
  );
}

function moveHeaderGlow(event: ReactPointerEvent<HTMLElement>) {
  const header = event.currentTarget;
  const rect = header.getBoundingClientRect();
  header.style.setProperty("--header-x", `${((event.clientX - rect.left) / rect.width) * 100}%`);
  header.style.setProperty("--header-y", `${((event.clientY - rect.top) / rect.height) * 100}%`);
}

function PublicNavigation({
  terms,
  currentTerm,
  links,
  semesterNavigation,
}: PublicNavigationProps & {
  semesterNavigation: RefObject<SemesterNavigation | null>;
}): React.ReactElement {
  const settings = usePublicCopy();
  const hasServices = Boolean(settings.showPayments || settings.showAttendance);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const headerRef = useRef<HTMLElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuCloseTimerRef = useRef<number | null>(null);
  const menuSyncFrameRef = useRef<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuOpenRef = useRef(false);
  const syncActiveSectionRef = useRef<(() => void) | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  useEffect(() => {
    menuOpenRef.current = menuOpen;
  }, [menuOpen]);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isInteractive, setIsInteractive] = useState(false);
  usePublicPopoverMotion(menuRef, menuTriggerRef, menuOpen);
  const { selectedTerm, resolvedTerm } = resolveTermSelection(
    searchParams.getAll("term"),
    terms,
    currentTerm,
    pathname,
  );
  const attendanceHref = publicCanonical("/attendance", selectedTerm);

  const alignMobileMenu = useCallback(() => {
    const trigger = menuTriggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const rect = trigger.getBoundingClientRect();
    const headerRect = headerRef.current?.getBoundingClientRect();
    if (!headerRect) return;

    const right = Math.max(0, headerRect.right - rect.right);
    menu.style.setProperty("--public-menu-top", `${rect.bottom - headerRect.top + 8}px`);
    menu.style.setProperty("--public-menu-right", `${right}px`);
    menu.style.setProperty("--public-menu-width", `${Math.max(0, rect.right - 12)}px`);
  }, []);

  const closeMobileMenu = useCallback(() => {
    setMenuOpen(false);
    if (menuSyncFrameRef.current !== null) {
      window.cancelAnimationFrame(menuSyncFrameRef.current);
      menuSyncFrameRef.current = null;
    }
    if (menuCloseTimerRef.current !== null) window.clearTimeout(menuCloseTimerRef.current);
    menuCloseTimerRef.current = window.setTimeout(
      () => {
        setMenuVisible(false);
        menuCloseTimerRef.current = null;
      },
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? PUBLIC_CROSSFADE_DURATION_MS
        : PUBLIC_MORPH_DURATION_MS,
    );
  }, []);

  // A7-1: the header brand is a real link (middle-click, new tab and no-JS
  // keep working); a plain left click is intercepted so it always lands at
  // the very top and moves keyboard focus to the skip-target.
  const brandNavFocusRef = useRef(false);
  const focusMainTop = useCallback(() => {
    const main = document.getElementById("main-content");
    if (main instanceof HTMLElement) main.focus({ preventScroll: true });
  }, []);
  const handleBrandClick = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      closeMobileMenu();
      if (window.location.pathname !== "/") {
        brandNavFocusRef.current = true;
        return;
      }
      event.preventDefault();
      cancelRoutePendingNavigation();
      if (window.location.hash) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}`,
        );
      }
      window.scrollTo({
        top: 0,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
      focusMainTop();
    },
    [closeMobileMenu, focusMainTop],
  );

  useEffect(() => {
    if (brandNavFocusRef.current && (pathname === "/" || pathname === "/index")) {
      brandNavFocusRef.current = false;
      const frame = window.requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: "auto" });
        focusMainTop();
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [focusMainTop, pathname]);

  // Opening a dialog from the mobile menu closes the menu first and parks
  // focus on the menu button, so the dialog records a visible opener and
  // returns focus there on close. Runs on capture so it lands before the
  // trigger's own open handler reads document.activeElement.
  const closeMenuForDialog = useCallback(() => {
    closeMobileMenu();
    menuTriggerRef.current?.focus({ preventScroll: true });
  }, [closeMobileMenu]);

  useEffect(
    () => () => {
      if (menuSyncFrameRef.current !== null) window.cancelAnimationFrame(menuSyncFrameRef.current);
      if (menuCloseTimerRef.current !== null) window.clearTimeout(menuCloseTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    let frame = 0;
    let geometry = "";
    let viewport = 0;
    let hero: HTMLElement | null = null;
    let heroBottom = 0;
    let measureHero = true;
    let scrolled: boolean | undefined;
    const updateHeader = () => {
      frame = 0;
      const header = headerRef.current;
      if (!header) return;
      if (!viewport) viewport = document.documentElement.clientWidth;
      if (measureHero) {
        const nextHero = document.getElementById("hero");
        if (nextHero !== hero) {
          if (hero) heroObserver.unobserve(hero);
          hero = nextHero;
          if (hero) heroObserver.observe(hero);
        }
        heroBottom = hero ? hero.getBoundingClientRect().bottom + window.scrollY : 0;
        measureHero = false;
      }
      const progress = Number(window.scrollY > 68);
      const sideGap = viewport <= 820 ? 14 : 28;
      const targetWidth =
        viewport <= 1120 ? Math.max(306, viewport - sideGap) : Math.min(1160, viewport - sideGap);
      const fullPad = viewport < 360 ? 16 : Math.max(22, (viewport - 1520) / 2 + 22);
      const nextGeometry = `${viewport}:${progress}`;
      if (geometry !== nextGeometry) {
        const gap = (viewport - targetWidth) / 2;
        const compactPad = viewport <= 820 ? 12 : 18;
        const sx = targetWidth / viewport;
        const sy = 64 / 76;
        const controlX = gap + compactPad - fullPad;
        const actions = header.querySelector<HTMLElement>(".public-header-actions");
        const nav = header.querySelector<HTMLElement>(".public-nav");
        const actionsX = -controlX;
        let navX = 0;
        if (actions && nav && viewport > 1120) {
          const navBox = nav.getBoundingClientRect();
          const navTranslation = new DOMMatrixReadOnly(getComputedStyle(nav).transform).m41;
          navX =
            viewport -
            gap -
            compactPad -
            1 -
            actions.getBoundingClientRect().width -
            16 -
            navBox.width -
            (navBox.left - navTranslation);
        }
        header.style.setProperty("--header-p", String(progress));
        header.style.setProperty("--header-pad", `${fullPad}px`);
        header.style.setProperty("--header-control-x", `${progress * controlX}px`);
        header.style.setProperty("--header-actions-x", `${progress * actionsX}px`);
        header.style.setProperty("--header-nav-x", `${progress * navX}px`);
        header.style.setProperty("--header-control-y", `${progress * 8}px`);
        header.style.setProperty(
          "--header-surface-transform",
          progress ? `translateY(14px) scale(${sx}, ${sy})` : "none",
        );
        header.style.setProperty(
          "--header-radius",
          progress ? `${34 / sx}px / ${34 / sy}px` : "0px",
        );
        geometry = nextGeometry;
      }
      const overHero = hero && heroBottom - window.scrollY > 110 ? "true" : "false";
      if (header.dataset.overHero !== overHero) header.dataset.overHero = overHero;
      const nextScrolled = progress > 0.58;
      if (scrolled !== nextScrolled) {
        scrolled = nextScrolled;
        setIsScrolled(nextScrolled);
      }
    };
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateHeader);
    };
    const scheduleMeasurement = () => {
      measureHero = true;
      scheduleUpdate();
    };
    const handleResize = () => {
      const nextWidth = document.documentElement.clientWidth;
      if (viewport && nextWidth === viewport) return;
      viewport = 0;
      geometry = "";
      scheduleMeasurement();
    };
    const heroObserver = new ResizeObserver((entries) => {
      let heroChanged = false;
      let widthChanged = false;
      for (const entry of entries) {
        if (entry.target === hero) {
          heroChanged = true;
        } else if (entry.target === document.documentElement) {
          const nextWidth = document.documentElement.clientWidth;
          if (nextWidth !== viewport) {
            viewport = 0;
            geometry = "";
            widthChanged = true;
          }
        }
      }
      if (heroChanged || widthChanged) scheduleMeasurement();
    });
    heroObserver.observe(document.documentElement);
    const controlObserver = new ResizeObserver(() => {
      geometry = "";
      scheduleUpdate();
    });
    headerRef.current
      ?.querySelectorAll(".public-nav, .public-header-actions")
      .forEach((control) => controlObserver.observe(control));
    updateHeader();
    // The shell persists across client-side navigations, so re-evaluate the
    // over-hero state when the route settles: without this the header keeps
    // the previous page's hero styling until the next scroll.
    scheduleUpdate();
    const settleTimer = window.setTimeout(scheduleMeasurement, 400);
    const heroWatcher = new MutationObserver(() => {
      if (document.getElementById("hero") !== hero) scheduleMeasurement();
    });
    heroWatcher.observe(document.getElementById("main-content") ?? document.documentElement, {
      childList: true,
      subtree: true,
    });
    const handleRouteSettled = () => {
      scheduleMeasurement();
    };
    const handlePageEnter = (event: AnimationEvent) => {
      if (event.animationName.startsWith("public-page-enter")) scheduleMeasurement();
    };
    document.addEventListener("animationend", handlePageEnter);
    window.addEventListener("popstate", handleRouteSettled);
    window.addEventListener("pageshow", handleRouteSettled);
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", handleResize);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      heroWatcher.disconnect();
      heroObserver.disconnect();
      controlObserver.disconnect();
      document.removeEventListener("animationend", handlePageEnter);
      window.removeEventListener("popstate", handleRouteSettled);
      window.removeEventListener("pageshow", handleRouteSettled);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", handleResize);
    };
  }, [pathname]);

  useEffect(() => {
    const knownSections = new Set<string>(publicLinks.map((link) => link.id));
    const canonicalSectionForHash = (hash: string): string => {
      if (hash === "document-scope-projects") return "documents";
      if (/^(records|reports|finance|receipts)(?:-|$)/u.test(hash)) return "documents";
      return hash;
    };
    let hashScrollFrame: number | undefined;
    let hashObserver: MutationObserver | undefined;
    let hashResizeObserver: ResizeObserver | undefined;
    let hashScrollListener: (() => void) | undefined;
    let hashWaitVersion = 0;

    const stopLandingOnInput = (event: Event) => {
      if (event.isTrusted) clearHashWait();
    };

    const clearHashWait = () => {
      hashWaitVersion += 1;
      if (hashScrollFrame !== undefined) {
        window.cancelAnimationFrame(hashScrollFrame);
        hashScrollFrame = undefined;
      }
      hashObserver?.disconnect();
      hashObserver = undefined;
      hashResizeObserver?.disconnect();
      hashResizeObserver = undefined;
      if (hashScrollListener) window.removeEventListener("scroll", hashScrollListener);
      hashScrollListener = undefined;
      for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
        window.removeEventListener(type, stopLandingOnInput);
    };

    const stabilizeHashLanding = (expectedHash: string) => {
      const main = document.getElementById("main-content");
      const target = document.getElementById(canonicalSectionForHash(expectedHash));
      if (!main || !target || typeof ResizeObserver === "undefined") return;
      const version = hashWaitVersion;
      const landingPathname = window.location.pathname;
      let landingY = window.scrollY;
      let targetY = target.getBoundingClientRect().top + landingY;
      let mainHeight = main.offsetHeight;
      const readerMoved = () => {
        const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const nextTargetY = target.getBoundingClientRect().top + window.scrollY;
        const anchoredY = Math.max(0, Math.min(maxY, landingY + nextTargetY - targetY));
        const nativeOffset =
          (parseFloat(getComputedStyle(target).scrollMarginTop) || 0) +
          (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
        const nativeY = Math.max(0, Math.min(maxY, nextTargetY - nativeOffset));
        const layoutTravel =
          Math.abs(main.offsetHeight - mainHeight) + Math.abs(nextTargetY - targetY);
        // Layout can clamp the scroll or move its anchor; an external scroll
        // must invalidate even a correction already awaiting fonts/animations.
        return (
          Math.abs(window.scrollY - Math.min(maxY, landingY)) > 2 &&
          Math.abs(window.scrollY - anchoredY) > 2 &&
          Math.abs(window.scrollY - nativeY) > 2 &&
          Math.abs(window.scrollY - landingY) > layoutTravel + 2
        );
      };
      const correct = () => {
        if (hashScrollFrame !== undefined) window.cancelAnimationFrame(hashScrollFrame);
        hashScrollFrame = window.requestAnimationFrame(() => {
          hashScrollFrame = undefined;
          void document.fonts.ready.then(async () => {
            await Promise.all(
              main
                .getAnimations()
                .filter((animation) =>
                  Number.isFinite(animation.effect?.getComputedTiming().endTime),
                )
                .map((animation) => animation.finished.catch(() => undefined)),
            );
            if (version !== hashWaitVersion) return;
            if (
              window.location.pathname !== landingPathname ||
              window.location.hash.slice(1) !== expectedHash ||
              readerMoved()
            ) {
              clearHashWait();
              return;
            }
            scrollToHashTarget("instant", expectedHash);
            landingY = window.scrollY;
            targetY = target.getBoundingClientRect().top + landingY;
            mainHeight = main.offsetHeight;
          });
        });
      };
      // Streamed content, fonts and carousel measurements may move an anchor
      // after its first landing. Keep it aligned until the reader takes over.
      hashResizeObserver = new ResizeObserver(correct);
      hashResizeObserver.observe(main);
      hashObserver = new MutationObserver(correct);
      hashObserver.observe(main, { childList: true, subtree: true });
      hashScrollListener = () => {
        if (readerMoved()) clearHashWait();
        else if (Math.abs(target.getBoundingClientRect().top - 82) > 2) correct();
      };
      window.addEventListener("scroll", hashScrollListener, { passive: true });
      for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
        window.addEventListener(type, stopLandingOnInput, { passive: true });
      correct();
    };

    const syncFromHash = () => {
      const hash = window.location.hash.slice(1);
      const canonicalSection = canonicalSectionForHash(hash);
      // A hash identifies the destination, but the current marker follows the
      // reading line after the page has actually landed there.
      if (!knownSections.has(canonicalSection)) {
        setActiveSection(null);
        return;
      }
    };

    const scrollToHashTarget = (behavior: ScrollBehavior, expectedHash: string): boolean => {
      if (window.location.hash.slice(1) !== expectedHash) return true;
      const target = document.getElementById(canonicalSectionForHash(expectedHash));
      if (!target) return false;

      // The compact surface ends at 78px; leave 4px below it.
      const headerOffset = 82;
      const maxScrollTop = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const targetPosition = Math.min(
        maxScrollTop,
        Math.max(0, target.getBoundingClientRect().top + window.scrollY - headerOffset),
      );
      window.scrollTo({ top: targetPosition, behavior });
      return true;
    };

    const scheduleHashScroll = (behavior: ScrollBehavior = "instant") => {
      clearHashWait();
      const expectedHash = window.location.hash.slice(1);
      if (!knownSections.has(canonicalSectionForHash(expectedHash))) return;
      if (/^(records|reports|finance|receipts)-/u.test(expectedHash)) return;
      const targetId = canonicalSectionForHash(expectedHash);

      const attempt = () => {
        hashScrollFrame = undefined;
        if (scrollToHashTarget(behavior, expectedHash)) {
          clearHashWait();
          if (behavior === "instant") stabilizeHashLanding(expectedHash);
          if (behavior === "instant")
            window.requestAnimationFrame(() => syncActiveSectionRef.current?.());
          return;
        }

        if (!("MutationObserver" in window) || !document.body) return;
        for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
          window.addEventListener(type, stopLandingOnInput, { passive: true });
        hashObserver = new MutationObserver(() => {
          if (window.location.hash.slice(1) !== expectedHash) {
            clearHashWait();
            return;
          }
          if (document.getElementById(targetId) && hashScrollFrame === undefined) {
            hashScrollFrame = window.requestAnimationFrame(attempt);
          }
        });
        hashObserver.observe(document.body, { childList: true, subtree: true });
        // A slow streamed boundary can arrive after five seconds. Keep this
        // wait scoped to the requested hash; navigation and effect cleanup
        // disconnect it, and a successful landing clears it immediately.

        // The target may have been committed between the first lookup and observer setup.
        if (document.getElementById(targetId) && hashScrollFrame === undefined) {
          hashScrollFrame = window.requestAnimationFrame(attempt);
        }
      };

      hashScrollFrame = window.requestAnimationFrame(attempt);
    };

    const syncAndScrollFromHash = (event?: Event) => {
      syncFromHash();
      scheduleHashScroll(
        event?.type === "hashchange" &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "instant",
      );
    };

    const initialSectionHash =
      document.documentElement.dataset.initialSectionHash ??
      document.documentElement.dataset.pendingSectionHash;
    let initialLandingCancelled = false;
    let initialRevealFrame = 0;
    let initialLoadListener: (() => void) | undefined;
    if (initialSectionHash && window.location.pathname === "/") {
      const revealInitialSection = () => {
        void document.fonts.ready.then(async () => {
          // Measuring the translated enter frame would leave the section
          // above its intended position when that transform disappears.
          const main = document.getElementById("main-content");
          await Promise.all(
            (main?.getAnimations() ?? [])
              .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
              .map((animation) => animation.finished.catch(() => undefined)),
          );
          if (initialLandingCancelled || window.location.pathname !== "/") return;
          if (window.location.hash && window.location.hash.slice(1) !== initialSectionHash) {
            delete document.documentElement.dataset.initialSectionHash;
            delete document.documentElement.dataset.pendingSectionHash;
            syncAndScrollFromHash();
            window.dispatchEvent(new Event("public-section-landed"));
            return;
          }
          window.history.replaceState(
            window.history.state,
            "",
            `${window.location.pathname}${window.location.search}#${initialSectionHash}`,
          );
          // The initial deep link is a landing position, not a user-triggered
          // smooth scroll through a still-hydrating page.
          syncFromHash();
          scheduleHashScroll("instant");
          initialRevealFrame = window.requestAnimationFrame(() => {
            initialRevealFrame = window.requestAnimationFrame(() => {
              delete document.documentElement.dataset.initialSectionHash;
              delete document.documentElement.dataset.pendingSectionHash;
              window.dispatchEvent(new Event("public-section-landed"));
            });
          });
        });
      };
      if (document.readyState === "complete") revealInitialSection();
      else {
        initialLoadListener = revealInitialSection;
        window.addEventListener("load", revealInitialSection, { once: true });
      }
    } else {
      if (initialSectionHash) {
        delete document.documentElement.dataset.initialSectionHash;
        delete document.documentElement.dataset.pendingSectionHash;
        window.dispatchEvent(new Event("public-section-landed"));
      }
      syncAndScrollFromHash();
    }
    window.addEventListener("hashchange", syncAndScrollFromHash);
    window.addEventListener("popstate", syncAndScrollFromHash);

    let sectionScrollFrame: number | undefined;
    let lastSectionWidth = document.documentElement.clientWidth;
    const isSectionNavVisible = () =>
      document.documentElement.clientWidth > 1120 || menuOpenRef.current;
    const updateActiveSection = (force = false) => {
      sectionScrollFrame = undefined;
      if (!force && !isSectionNavVisible()) return;
      if (window.scrollY < 24) {
        setActiveSection((previous) => (previous === null ? previous : null));
        return;
      }
      const readingLine = Math.max(
        headerRef.current?.getBoundingClientRect().bottom ?? 64,
        window.innerHeight * 0.18,
      );
      const sections = links.flatMap(({ id }) => {
        const section = document.getElementById(id);
        return section ? [{ id, bounds: section.getBoundingClientRect() }] : [];
      });
      const visible = sections.filter(
        ({ bounds }) => bounds.bottom > readingLine && bounds.top < window.innerHeight,
      );
      const current = visible.find(({ bounds }) => bounds.top <= readingLine) ?? visible[0];
      const nextId = current?.id ?? null;
      setActiveSection((previous) => (previous === nextId ? previous : nextId));
    };
    syncActiveSectionRef.current = () => updateActiveSection(true);
    const scheduleSectionUpdate = () => {
      if (!isSectionNavVisible()) return;
      if (sectionScrollFrame === undefined) {
        sectionScrollFrame = window.requestAnimationFrame(() => updateActiveSection(false));
      }
    };
    const handleSectionResize = () => {
      const nextWidth = document.documentElement.clientWidth;
      if (nextWidth === lastSectionWidth && !isSectionNavVisible()) return;
      lastSectionWidth = nextWidth;
      scheduleSectionUpdate();
    };
    const initialScrollFrame = window.requestAnimationFrame(() => {
      setIsInteractive(true);
      scheduleSectionUpdate();
    });
    const observer = new MutationObserver(scheduleSectionUpdate);
    const main = document.getElementById("main-content");
    if (main) observer.observe(main, { childList: true, subtree: true });
    window.addEventListener("scroll", scheduleSectionUpdate, { passive: true });
    window.addEventListener("resize", handleSectionResize);
    return () => {
      syncActiveSectionRef.current = null;
      initialLandingCancelled = true;
      window.cancelAnimationFrame(initialRevealFrame);
      if (initialLoadListener) window.removeEventListener("load", initialLoadListener);
      window.removeEventListener("hashchange", syncAndScrollFromHash);
      window.removeEventListener("popstate", syncAndScrollFromHash);
      window.cancelAnimationFrame(initialScrollFrame);
      if (sectionScrollFrame !== undefined) window.cancelAnimationFrame(sectionScrollFrame);
      window.removeEventListener("scroll", scheduleSectionUpdate);
      window.removeEventListener("resize", handleSectionResize);
      clearHashWait();
      observer?.disconnect();
    };
  }, [links, pathname]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menuOpen || event.defaultPrevented) return;
      closeMobileMenu();
      window.requestAnimationFrame(() => menuTriggerRef.current?.focus({ preventScroll: true }));
    };

    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [closeMobileMenu, menuOpen]);

  useEffect(() => {
    if (!menuOpen || !menuRef.current || !menuTriggerRef.current) return;
    return watchMobileMenuDismissal(menuRef.current, menuTriggerRef.current, closeMobileMenu);
  }, [closeMobileMenu, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    window.addEventListener("resize", alignMobileMenu);
    window.addEventListener("scroll", alignMobileMenu, { passive: true });
    return () => {
      window.removeEventListener("resize", alignMobileMenu);
      window.removeEventListener("scroll", alignMobileMenu);
    };
  }, [alignMobileMenu, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  useEffect(() => {
    const closeOnDesktop = () => {
      if (window.innerWidth <= 1120 || !menuOpen) return;
      const target = chooseDesktopMenuCloseFocusTarget({
        activeElement: document.activeElement,
        menu: menuRef.current,
        menuTrigger: menuTriggerRef.current,
        header: headerRef.current,
      });
      closeMobileMenu();
      if (target) {
        window.requestAnimationFrame(() => target.focus({ preventScroll: true }));
      }
    };

    window.addEventListener("resize", closeOnDesktop);
    return () => window.removeEventListener("resize", closeOnDesktop);
  }, [closeMobileMenu, menuOpen]);

  const sectionHref = (id: string) => homeHref(resolvedTerm, id);
  const handleTermChange = (nextTerm: string) => {
    const url = new URL(window.location.href);
    closeMobileMenu();
    const href = termChangeHref(url, nextTerm, selectedTerm?.slug);
    const term = terms.find((candidate) => candidate.slug === nextTerm);
    if (!href || !term) return;
    const label = storyTermLabel(term);
    if (!confirmTermDeparture(url.pathname, label)) return;
    semesterNavigation.current?.(href, label);
    router.push(href, {
      scroll: publicRouteKind(url.pathname) !== "home",
    });
  };

  const focusSectionTarget = (section: HTMLElement) => {
    const labelledBy = section.getAttribute("aria-labelledby");
    const heading = labelledBy ? document.getElementById(labelledBy) : null;
    const target = heading instanceof HTMLElement ? heading : section;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  };

  const handleSectionClick = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    closeMobileMenu();
    if (window.location.pathname === "/") {
      const target = document.getElementById(id);
      if (target) {
        event.preventDefault();
        cancelRoutePendingNavigation();
        window.requestAnimationFrame(() => {
          const oldURL = window.location.href;
          window.history.pushState(null, "", sectionHref(id));
          window.dispatchEvent(
            new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }),
          );
          window.requestAnimationFrame(() => focusSectionTarget(target));
        });
      }
    }
  };

  // A4: the mobile menu no longer opens dialogs itself (feedback entries
  // were removed; admin login closes the menu via closeMenuForDialog), so
  // there is no menu focus-restore path here.

  return (
    <header
      ref={headerRef}
      className={`site-header public-site-header${isScrolled ? " is-scrolled" : ""}`}
      data-scrolled={isScrolled ? "true" : undefined}
      data-public-shell-ready={isInteractive ? "true" : "false"}
      onPointerEnter={(event) => {
        if (
          event.pointerType === "touch" ||
          !window.matchMedia("(hover: hover) and (pointer: fine)").matches
        )
          return;
        event.currentTarget.dataset.pointerActive = "true";
        moveHeaderGlow(event);
      }}
      onPointerMove={(event) => {
        if (
          event.pointerType === "touch" ||
          !window.matchMedia("(hover: hover) and (pointer: fine)").matches
        )
          return;
        moveHeaderGlow(event);
      }}
      onPointerLeave={(event) => {
        delete event.currentTarget.dataset.pointerActive;
      }}
      onPointerCancel={(event) => {
        delete event.currentTarget.dataset.pointerActive;
      }}
    >
      <span className="public-header-surface" aria-hidden="true" />
      <div className="public-header-inner" data-has-services={hasServices ? "true" : undefined}>
        <Link
          className="public-brand"
          href={homeHref(resolvedTerm)}
          prefetch={true}
          aria-label="FTE SSC Student Portal home"
          onClick={handleBrandClick}
        >
          <span className="public-brand-mark">
            <FteSscMark title="FTE-SSC" />
          </span>
          <span className="public-brand-copy">
            <strong>FTE-SSC</strong>
            <span>Student Portal</span>
          </span>
        </Link>

        <nav
          className="public-nav"
          aria-label="Public"
          data-has-services={hasServices ? "true" : undefined}
        >
          {links.map((link) => (
            <a
              key={link.id}
              className={activeSection === link.id ? "is-active" : undefined}
              href={sectionHref(link.id)}
              aria-current={activeSection === link.id ? "location" : undefined}
              onClick={(event) => handleSectionClick(event, link.id)}
            >
              {link.label}
            </a>
          ))}
          <PublicServiceLinks attendanceHref={attendanceHref} onNavigate={closeMobileMenu} />
        </nav>

        <div className="public-header-actions">
          <TermSelector
            terms={terms}
            currentTerm={currentTerm}
            value={resolvedTerm}
            onChange={handleTermChange}
          />
          <span className="public-term-separator" role="separator" aria-orientation="vertical" />
          <AdminLoginTrigger className="public-access-link" variant="header" />
          <ThemeToggle />
          <button
            ref={menuTriggerRef}
            type="button"
            className="public-menu-trigger"
            disabled={!isInteractive}
            style={isInteractive ? undefined : { visibility: "hidden" }}
            aria-expanded={menuOpen}
            aria-controls="public-mobile-menu"
            aria-label="Menu"
            onClick={() => {
              if (menuOpen) {
                closeMobileMenu();
              } else {
                if (menuCloseTimerRef.current !== null) {
                  window.clearTimeout(menuCloseTimerRef.current);
                  menuCloseTimerRef.current = null;
                }
                alignMobileMenu();
                setMenuVisible(true);
                setMenuOpen(true);
                if (menuSyncFrameRef.current !== null) {
                  window.cancelAnimationFrame(menuSyncFrameRef.current);
                }
                menuSyncFrameRef.current = window.requestAnimationFrame(() => {
                  menuSyncFrameRef.current = null;
                  syncActiveSectionRef.current?.();
                });
              }
            }}
          >
            <span className="public-menu-icon" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        ref={menuRef}
        id="public-mobile-menu"
        className="public-mobile-menu"
        data-public-menu
        data-open={menuOpen ? "true" : undefined}
        hidden={!menuVisible}
        aria-hidden={!menuOpen}
        inert={!menuOpen}
      >
        <nav aria-label="Public">
          {links.length > 0 && (
            <p className="public-menu-heading" aria-hidden="true">
              Explore
            </p>
          )}
          {links.map((link) => (
            <a
              key={link.id}
              className={activeSection === link.id ? "is-active" : undefined}
              href={sectionHref(link.id)}
              aria-current={activeSection === link.id ? "location" : undefined}
              onClick={(event) => handleSectionClick(event, link.id)}
            >
              {link.label}
            </a>
          ))}
          {hasServices && (
            <p className="public-menu-heading" aria-hidden="true">
              Student services
            </p>
          )}
          <PublicServiceLinks attendanceHref={attendanceHref} onNavigate={closeMobileMenu} />
          <p className="public-menu-heading" aria-hidden="true">
            Actions
          </p>
          <span className="public-mobile-admin-capture" onClickCapture={closeMenuForDialog}>
            <AdminLoginTrigger
              className="public-mobile-admin-trigger"
              variant="menu"
              onOpen={closeMobileMenu}
            />
          </span>
        </nav>
      </div>
    </header>
  );
}
function PublicFooter({
  terms,
  currentTerm,
  activity,
  showFeedback,
}: Pick<PublicShellProps, "terms" | "currentTerm" | "activity"> & { showFeedback: boolean }) {
  const settings = usePublicCopy();
  const footerRef = useRef<HTMLElement>(null);
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { resolvedTerm } = resolveTermSelection(
    searchParams.getAll("term"),
    terms,
    currentTerm,
    pathname,
  );

  const termQuery = resolvedTerm ? `?term=${encodeURIComponent(resolvedTerm)}` : "";
  const page = pathname.replace(/^\/publication\/[^/]+(?=\/|$)/, "");

  useEffect(() => {
    const footer = footerRef.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!footer || motion.matches || typeof IntersectionObserver === "undefined") return;
    footer.dataset.footerReveal = "armed";
    const reveal = () => {
      if (footer.dataset.footerReveal !== "armed") return;
      footer.dataset.footerReveal = "revealed";
      observer.disconnect();
      footer.removeEventListener("focusin", reveal);
    };
    const complete = (event: AnimationEvent) => {
      if (
        event.animationName === "public-footer-line-reveal" &&
        event.target === footer.querySelector(".reveal-line:last-child > span")
      )
        footer.dataset.footerReveal = "complete";
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.12))
          reveal();
      },
      { threshold: 0.12 },
    );
    const finish = () => {
      if (!motion.matches) return;
      observer.disconnect();
      delete footer.dataset.footerReveal;
    };
    observer.observe(footer);
    footer.addEventListener("focusin", reveal, { once: true });
    footer.addEventListener("animationend", complete);
    motion.addEventListener("change", finish);
    return () => {
      observer.disconnect();
      footer.removeEventListener("focusin", reveal);
      footer.removeEventListener("animationend", complete);
      motion.removeEventListener("change", finish);
      delete footer.dataset.footerReveal;
    };
  }, []);

  useEffect(() => {
    const footer = footerRef.current;
    if (!footer || typeof IntersectionObserver === "undefined") return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The floating feedback button parks itself while the footer (which has
    // its own Suggestions & feedback entry) is in view. Instant when the
    // user prefers reduced motion.
    const syncFabVisibility = (visible: boolean) => {
      if (visible) {
        document.body.dataset.footerInView = "true";
      } else {
        document.body.removeAttribute("data-footer-in-view");
      }
    };
    if (reduceMotion) {
      syncFabVisibility(footer.getBoundingClientRect().top < window.innerHeight);
      const syncOnScroll = () => {
        syncFabVisibility(footer.getBoundingClientRect().top < window.innerHeight);
      };
      window.addEventListener("scroll", syncOnScroll, { passive: true });
      window.addEventListener("resize", syncOnScroll);
      return () => {
        window.removeEventListener("scroll", syncOnScroll);
        window.removeEventListener("resize", syncOnScroll);
        document.body.removeAttribute("data-footer-in-view");
      };
    }
    const reveal = () => {
      footer.dataset.visible = "true";
      syncFabVisibility(true);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        const visible = entry.isIntersecting;
        footer.dataset.visible = visible ? "true" : "false";
        syncFabVisibility(visible);
      },
      { threshold: 0.06 },
    );
    if (footer.getBoundingClientRect().top > window.innerHeight) {
      footer.dataset.visible = "false";
      syncFabVisibility(false);
    } else {
      syncFabVisibility(true);
    }
    footer.addEventListener("focusin", reveal);
    observer.observe(footer);
    return () => {
      observer.disconnect();
      footer.removeEventListener("focusin", reveal);
      footer.dataset.visible = "true";
      document.body.removeAttribute("data-footer-in-view");
    };
  }, []);
  return (
    <footer
      ref={footerRef}
      className="public-footer"
      data-visible="true"
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return;
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty(
          "--footer-x",
          `${(((event.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`,
        );
        event.currentTarget.style.setProperty(
          "--footer-y",
          `${(((event.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`,
        );
      }}
      onPointerLeave={(event) => {
        event.currentTarget.style.setProperty("--footer-x", "72%");
        event.currentTarget.style.setProperty("--footer-y", "28%");
      }}
    >
      <div className="public-footer-inner">
        <div className="public-footer-kicker">
          <Link
            className="public-footer-brand"
            href={`/${termQuery}`}
            prefetch={true}
            aria-label={`${settings.boardTitle} home`}
          >
            <span className="public-footer-mark">
              <FteSscMark decorative />
            </span>
            <span className="public-footer-brand-copy">
              <strong>FTE-SSC</strong>
              <small>{settings.tagline}</small>
            </span>
          </Link>
        </div>
        <div className="public-footer-signature">
          {usesLegacyFooterQuote(settings) ? (
            <p
              className="public-footer-statement"
              aria-label={settings.footerQuote}
              style={{ paddingBottom: "0.25em", marginBottom: "-0.25em" }}
            >
              <span
                className="reveal-line"
                style={{ overflow: "visible", paddingBottom: "0.25em", marginBottom: "-0.25em" }}
              >
                <span>{settings.footerQuote}</span>
              </span>
            </p>
          ) : (
            <p
              className="public-footer-statement"
              aria-label={footerStatementSentence(settings)}
              style={{ paddingBottom: "0.25em", marginBottom: "-0.25em" }}
            >
              <span
                className="reveal-line"
                style={{ overflow: "visible", paddingBottom: "0.25em", marginBottom: "-0.25em" }}
              >
                <span>
                  {settings.footerStatementLine1} <em>{settings.footerStatementLine2}</em>
                </span>
              </span>
              <span
                className="reveal-line"
                style={{ overflow: "visible", paddingBottom: "0.25em", marginBottom: "-0.25em" }}
              >
                <span>
                  {settings.footerStatementLine3} <em>{settings.footerStatementLine4}</em>
                </span>
              </span>
            </p>
          )}
        </div>
        <div className="public-footer-bottom">
          <div className="public-footer-meta">
            <strong>{settings.footerOrganization}</strong>
            <span>{settings.footerAddress}</span>
          </div>
          <nav className="public-footer-links" aria-label="Legal and contact links">
            <Link
              href={`/privacy${termQuery}`}
              prefetch={true}
              aria-current={page === "/privacy" ? "page" : undefined}
            >
              Privacy
            </Link>
            <Link
              href={`/terms${termQuery}`}
              prefetch={true}
              aria-current={page === "/terms" ? "page" : undefined}
            >
              Terms
            </Link>
            <Link
              href={`/contact${termQuery}`}
              prefetch={true}
              aria-current={page === "/contact" ? "page" : undefined}
            >
              Contact
            </Link>
            {showFeedback && (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-controls="public-feedback-dialog"
                onClick={(event) => {
                  event.currentTarget.focus();
                  document.getElementById("feedback")?.click();
                }}
              >
                Suggestions &amp; feedback
              </button>
            )}
          </nav>
          {activity ? (
            <p className="public-footer-activity">
              <span className="public-footer-activity-part">
                Last edit: <time dateTime={activity.iso}>{activity.label}</time>
              </span>
            </p>
          ) : null}
        </div>
      </div>
    </footer>
  );
}

function pathnameDepth(path: string | null): number {
  if (!path) return 0;
  return path.split("/").filter(Boolean).length;
}

function useNavDirection(pathname: string): "forward" | "back" {
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const previousPathRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const previous = previousPathRef.current;
    previousPathRef.current = pathname;
    if (previous === null || previous === pathname) return;
    const next: "forward" | "back" =
      pathnameDepth(pathname) < pathnameDepth(previous) ? "back" : "forward";
    setDirection((current) => (current === next ? current : next));
  }, [pathname]);
  return direction;
}

type PublicRouteKind = "home" | "access" | "short" | "service" | "other";

export function publicRouteKind(pathname: string): PublicRouteKind {
  const normalized = pathname.replace(/^\/publication\/[^/]+(?=\/|$)/, "") || "/";
  if (normalized === "/" || normalized === "/index") return "home";
  if (normalized === "/access" || normalized === "/access/setup") return "access";
  if (
    normalized === "/privacy" ||
    normalized === "/terms" ||
    normalized === "/contact" ||
    normalized === "/feedback" ||
    /^\/events\/[^/]+$/.test(normalized)
  ) {
    return "short";
  }
  if (/^\/(?:pay|attend|attendance)(?:\/|$)/.test(normalized)) return "service";
  return "other";
}

export function PublicShell({
  children,
  terms: availableTerms,
  currentTerm: requestedTerm,
  sections,
  activity,
}: PublicShellProps) {
  const terms = useMemo(() => publishedTerms(availableTerms), [availableTerms]);
  const currentTerm = requestedTerm?.publicationStatus === "published" ? requestedTerm : undefined;
  const links = useMemo(() => visiblePublicLinks(sections), [sections]);
  const pathname = usePathname();
  const publicRoute = publicRouteKind(pathname);
  const navDirection = useNavDirection(pathname);
  const taskPage = /^\/(?:pay|attend)\//.test(pathname);
  const semesterNavigation = useRef<SemesterNavigation>(null);
  const [enteredPath, setEnteredPath] = useState<string | null>(null);
  const isPageEntering = enteredPath !== pathname;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.publicShellRoot = "true";
    return () => {
      delete root.dataset.publicShellRoot;
      delete root.dataset.pageEntering;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isPageEntering) root.dataset.pageEntering = "true";
    else delete root.dataset.pageEntering;
  }, [isPageEntering]);

  // A8: drop the enter animation once it finishes so no fill-mode transform
  // lingers on <main> (a lingering fill makes it the containing block for
  // position:fixed descendants). Under reduced-motion there is no animation
  // and therefore no fill, so the class can stay.
  // Direction tag for the key-based page-enter animation. useLayoutEffect
  // corrects the tag before paint, so the first paint already carries the
  // right class and server/client first renders always agree ("forward").
  return (
    <ToastProvider>
      <SamplePreviewProvider>
        <div
          className="public-experience reference-shell"
          data-public-shell
          data-public-route={publicRoute}
        >
          <BrandBackdrop />
          <FluidBackground />
          <ScrollReveal />
          <a className="skip-link" href="#main-content">
            Skip to main content
          </a>
          <Suspense
            fallback={
              <PublicNavigationFallback terms={terms} currentTerm={currentTerm} links={links} />
            }
          >
            <PublicNavigation
              terms={terms}
              currentTerm={currentTerm}
              links={links}
              semesterNavigation={semesterNavigation}
            />
          </Suspense>

          <main
            key={pathname}
            id="main-content"
            className={
              enteredPath === pathname
                ? `is-${navDirection}`
                : `public-page-enter is-${navDirection}`
            }
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget) setEnteredPath(pathname);
            }}
            tabIndex={-1}
            data-public-main
          >
            <PublicServiceTerms.Provider value={terms}>{children}</PublicServiceTerms.Provider>
          </main>

          <Suspense fallback={null}>
            <PublicFooter
              terms={terms}
              currentTerm={currentTerm}
              activity={activity}
              showFeedback={taskPage}
            />
          </Suspense>
          <FeedbackDialog hideTrigger={taskPage || pathname === "/feedback"} />
          <AdminLoginDialogHost />
          <Suspense fallback={null}>
            <LoginIntentOpener />
          </Suspense>
          <Suspense fallback={null}>
            <RoutePendingIndicator semesterNavigation={semesterNavigation} terms={terms} />
          </Suspense>
        </div>
      </SamplePreviewProvider>
    </ToastProvider>
  );
}
