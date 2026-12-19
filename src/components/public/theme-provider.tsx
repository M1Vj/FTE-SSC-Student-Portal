"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { PUBLIC_THEME_STORAGE_KEY } from "./theme-script";

export { publicThemeNoFlashScript } from "./theme-script";

export type PublicTheme = "light" | "dark" | "system";
export type ResolvedPublicTheme = "light" | "dark";

type PublicThemeContextValue = {
  theme: PublicTheme;
  resolved: ResolvedPublicTheme;
  setTheme: (theme: PublicTheme) => void;
  toggle: (origin?: HTMLElement | null) => void;
};

const PublicThemeContext = createContext<PublicThemeContextValue | null>(null);

function readStoredTheme(): PublicTheme {
  if (typeof window === "undefined") return "system";
  try {
    const stored = window.localStorage.getItem(PUBLIC_THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    // Private mode or blocked storage: fall through to system.
  }
  return "system";
}

function resolveTheme(theme: PublicTheme): ResolvedPublicTheme {
  if (theme !== "system" || typeof window === "undefined") {
    return theme === "dark" ? "dark" : "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyResolvedTheme(resolved: ResolvedPublicTheme): void {
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
}

export function PublicThemeProvider({ children }: { children: ReactNode }) {
  // SSR-first init: the server renders as theme="system"/resolved="light", so
  // the first client render must match exactly — reading matchMedia or stored
  // theme here would diverge from SSR HTML under emulated dark-scheme or a
  // stored dark choice (hydration mismatch). The real preference applies in
  // the mount effect below; visual no-flash is already handled pre-paint by
  // the blocking head script.
  const [theme, setThemeState] = useState<PublicTheme>("system");
  const [resolved, setResolved] = useState<ResolvedPublicTheme>("light");
  const [mounted, setMounted] = useState(false);
  const finishTransitionRef = useRef<(() => void) | null>(null);

  useEffect(() => () => finishTransitionRef.current?.(), []);

  useEffect(() => {
    const initial = readStoredTheme();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional post-hydration sync
    setThemeState(initial);
    const next = resolveTheme(initial);
    applyResolvedTheme(next);
    setResolved(next);
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const next = resolveTheme(theme);
    applyResolvedTheme(next);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync resolved theme state with theme
    setResolved(next);
  }, [theme, mounted]);

  useEffect(() => {
    if (!mounted || theme !== "system") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const next = query.matches ? "dark" : "light";
      applyResolvedTheme(next);
      setResolved(next);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [theme, mounted]);

  const setTheme = useCallback((next: PublicTheme) => {
    finishTransitionRef.current?.();
    applyResolvedTheme(resolveTheme(next));
    setThemeState(next);
    try {
      window.localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, next);
    } catch {
      // Storage unavailable: theme still applies for this session.
    }
  }, []);

  const toggle = useCallback((origin?: HTMLElement | null) => {
    const next: ResolvedPublicTheme =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    const root = document.documentElement;
    const apply = () => {
      applyResolvedTheme(next);
      setThemeState(next);
      setResolved(next);
      try {
        window.localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, next);
      } catch {
        return;
      }
    };
    finishTransitionRef.current?.();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      apply();
      return;
    }
    const backdrop = document.querySelector<HTMLElement>("[data-brand-backdrop]");
    if (!backdrop?.animate) {
      root.dataset.themeTransition = "fade";
      apply();
      const timeout = window.setTimeout(() => finish(), 320);
      const finish = () => {
        window.clearTimeout(timeout);
        root.removeAttribute("data-theme-transition");
        finishTransitionRef.current = null;
      };
      finishTransitionRef.current = finish;
      return;
    }
    const rect = origin?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    const radius = Math.max(
      Math.hypot(x, y),
      Math.hypot(window.innerWidth - x, y),
      Math.hypot(x, window.innerHeight - y),
      Math.hypot(window.innerWidth - x, window.innerHeight - y),
    );
    // Root view-transition snapshots remove the captured controls from hit-testing,
    // even with pointer-events:none on the overlay. Animate only the decorative
    // backdrop in its normal stacking layer; every control remains live throughout.
    const previous = document.createElement("div");
    previous.className = "brand-backdrop";
    previous.setAttribute("aria-hidden", "true");
    previous.style.background = window.getComputedStyle(backdrop).background;
    backdrop.before(previous);
    root.dataset.themeTransition = "reveal";
    apply();
    const animation = backdrop.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
    );
    const finish = () => {
      previous.remove();
      animation.cancel();
      if (finishTransitionRef.current === finish) {
        finishTransitionRef.current = null;
        root.removeAttribute("data-theme-transition");
      }
    };
    finishTransitionRef.current = finish;
    void animation.finished.then(finish, finish);
  }, []);

  const value = useMemo(
    () => ({ theme, resolved, setTheme, toggle }),
    [theme, resolved, setTheme, toggle],
  );

  return <PublicThemeContext.Provider value={value}>{children}</PublicThemeContext.Provider>;
}

export function usePublicTheme(): PublicThemeContextValue {
  const context = useContext(PublicThemeContext);
  if (!context) throw new Error("usePublicTheme must be used within PublicThemeProvider");
  return context;
}
