"use client";

import { usePublicTheme } from "@/components/public/theme-provider";
import { useEffect, useId, useState } from "react";

const ICONS = {
  light: (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3 19 19M19 5l-1.7 1.7M6.7 17.3 5 19"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  ),
  dark: (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M20.2 14.2A8.4 8.4 0 0 1 9.8 3.8a.7.7 0 0 0-.9-.9 10.2 10.2 0 1 0 12.2 12.2.7.7 0 0 0-.9-.9Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  ),
} as const;

export function ThemeTogglePlaceholder() {
  return (
    <span className="public-theme-toggle-wrap" aria-hidden="true" inert>
      <span className="public-theme-placeholder">
        <span className="public-theme-icon-sun">{ICONS.light}</span>
        <span className="public-theme-icon-moon">{ICONS.dark}</span>
      </span>
    </span>
  );
}

export function ThemeToggle() {
  const descriptionId = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Gate this deferred subtree's first hydration render.
    setMounted(true);
  }, []);
  const { theme, resolved, setTheme, toggle } = usePublicTheme();
  const next = resolved === "dark" ? "light" : "dark";

  return (
    <span className="public-theme-toggle-wrap">
      <button
        type="button"
        className="public-theme-toggle"
        onClick={(event) => (event.shiftKey ? setTheme("system") : toggle(event.currentTarget))}
        onKeyDown={(event) => {
          if (event.shiftKey && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setTheme("system");
          }
        }}
        onDoubleClick={() => setTheme("system")}
        aria-label={mounted ? `Switch to ${next} theme` : "Switch theme"}
        aria-describedby={descriptionId}
        aria-keyshortcuts="Shift+Enter Shift+Space"
        title={
          !mounted
            ? "Toggle color theme; Shift+Enter or double-click to follow system."
            : theme === "system"
              ? `Following system (${resolved}). Activate for ${next}; Shift+Enter to stay on system.`
              : `Using ${resolved} theme. Activate for ${next}; Shift+Enter for system.`
        }
      >
        <span className="public-theme-icon-sun" aria-hidden="true">
          {ICONS.light}
        </span>
        <span className="public-theme-icon-moon" aria-hidden="true">
          {ICONS.dark}
        </span>
        <span className="public-theme-sr-only">
          {mounted ? `Switch to ${next} theme` : "Switch theme"}
        </span>
      </button>
      <span id={descriptionId} className="public-theme-sr-only">
        Press Shift+Enter or Shift+Space to follow your system theme.
      </span>
    </span>
  );
}
