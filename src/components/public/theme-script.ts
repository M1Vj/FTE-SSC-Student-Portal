/**
 * Server-safe public-theme no-flash script (single source of truth).
 *
 * This module carries no client-component directive so both the server RootLayout
 * (for the blocking <head> inline script) and the client theme provider
 * (for the storage key) can import from it without a server/client
 * module-boundary violation.
 */

export const PUBLIC_THEME_STORAGE_KEY = "fte-ssc-theme";

/**
 * Inline no-flash script source. Rendered in <head> before paint so the
 * stored (or system) theme applies without a light-first flash.
 */
export function publicThemeNoFlashScript(): string {
  return `(function(){try{var s=localStorage.getItem(${JSON.stringify(PUBLIC_THEME_STORAGE_KEY)});var r=s==="light"||s==="dark"?s:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=r;document.documentElement.style.colorScheme=r;}catch(e){}})();`;
}
