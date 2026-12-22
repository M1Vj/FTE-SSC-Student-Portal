import type { Metadata, Viewport } from "next";
import { siteUrl } from "@/lib/site-url";
import type { CSSProperties } from "react";
import { PublicThemeProvider } from "@/components/public/theme-provider";
import { publicThemeNoFlashScript } from "@/components/public/theme-script";
import "../styles/globals.css";
import "../src/design-system/tokens.css";
import "../src/design-system/motion.css";
import "../styles/public-experience.css";
import "../styles/public-project-motion.css";
import "../src/design-system/components.css";
import "../src/design-system/patterns.css";
import "../src/design-system/events.css";
import "../src/design-system/stories.css";
import "../src/design-system/reference-shell.css";
import "../styles/reference-fidelity.css";
import "../styles/reference-officers.css";
import "../styles/reference-hero-handoff.css";
import "../styles/responsive-layout-fixes.css";
import "../styles/public-section-system.css";
import "../styles/public-showcase.css";
import "../styles/public-dialogs.css";
import "../styles/event-hero-card.css";
import "../styles/public-polish.css";
import "../styles/public-footer.css";
import "../styles/public-mobile-memory.css";
import "../styles/public-design-polish.css";
import "../styles/public-home.css";
import "../styles/public-finance.css";
import "../styles/public-documents.css";
import "../styles/public-feedback.css";

// Inter and Plus_Jakarta_Sans use the unchanged Fontsource Latin font files.
const fontVariables = {
  "--font-inter":
    '"Inter Variable", "Inter Fallback", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  "--font-jakarta":
    '"Plus Jakarta Sans Variable", "Jakarta Fallback", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
} as CSSProperties;

const siteName = "FTE SSC Student Portal";
const siteDescription = "Browse FTE SSC projects, spending, documents, and events by term.";

const publicScrollBootstrap = `(() => {
  // An early history commit can overwrite a just-opened Settings bookmark.
  // Briefly retain the fragment until the hydrated Settings page takes over.
  if (location.pathname === "/admin/settings") {
    let pending = "";
    const capture = (href) => {
      const url = new URL(href);
      pending =
        url.pathname === "/admin/settings" &&
        /^#(?:homepage-hero|announcements|homepage-sections|amount-privacy|section-titles|footer|terms|lists|attendance-privacy|officer-accounts|student-roster|email-smtp|recent-changes|reset-everything)$/.test(url.hash)
          ? url.hash.slice(1)
          : "";
    };
    const onHashChange = (event) => capture(event.newURL);
    const navigationEntries = window.navigation;
    const clear = () => {
      removeEventListener("hashchange", onHashChange);
      removeEventListener("popstate", clearIfOutsideSettings);
      navigationEntries?.removeEventListener("currententrychange", clearIfOutsideSettings);
      delete window.__fteSettingsHashBootstrap;
    };
    const clearIfOutsideSettings = () => {
      if (location.pathname !== "/admin/settings") clear();
    };
    capture(location.href);
    addEventListener("hashchange", onHashChange);
    addEventListener("popstate", clearIfOutsideSettings);
    navigationEntries?.addEventListener("currententrychange", clearIfOutsideSettings);
    window.__fteSettingsHashBootstrap = {
      take() {
        clear();
        return pending;
      },
    };
  }
  const navigation = performance.getEntriesByType("navigation")[0];
  history.scrollRestoration = "manual";
  if (navigation?.type === "reload") {
    if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    document.documentElement.style.scrollBehavior = "auto";
    scrollTo(0, 0);
    addEventListener("pageshow", () => scrollTo(0, 0), { once: true });
    return;
  }
  if (location.pathname === "/" && /^#(?:projects|funds|documents|officers|records|reports|finance|receipts|document-scope-projects)$/.test(location.hash)) {
    const hash = location.hash;
    document.documentElement.dataset.initialSectionHash = hash.slice(1);
    document.documentElement.dataset.pendingSectionHash = hash.slice(1);
    history.replaceState(history.state, "", location.pathname + location.search);
    const reveal = () => {
      if (!document.documentElement.dataset.initialSectionHash) return;
      history.replaceState(history.state, "", location.pathname + location.search + hash);
      const id = /^(#records|#reports|#finance|#receipts|#document-scope-projects)$/.test(hash) ? "documents" : hash.slice(1);
      document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
      delete document.documentElement.dataset.initialSectionHash;
    };
    const timer = setTimeout(() => {
      removeEventListener("public-section-landed", cancel);
      reveal();
    }, 1500);
    const cancel = () => {
      clearTimeout(timer);
      delete document.documentElement.dataset.pendingSectionHash;
    };
    addEventListener("public-section-landed", cancel, { once: true });
  }
})();`;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: siteName,
    template: `%s · ${siteName}`,
  },
  description: siteDescription,
  openGraph: {
    type: "website",
    siteName,
    title: siteName,
    description: siteDescription,
    images: [{ url: "/brand/ssc-logo-blue.svg", alt: siteName }],
  },
  twitter: {
    card: "summary",
    title: siteName,
    description: siteDescription,
    images: ["/brand/ssc-logo-blue.svg"],
  },
  icons: {
    icon: [
      { url: "/brand/fte-ssc-mark.svg", type: "image/svg+xml" },
      { url: "/brand/ssc-logo-blue.svg", type: "image/svg+xml" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfaf7" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1729" },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" style={fontVariables} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <link
          rel="preload"
          href="/fonts/plus-jakarta-sans-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <script
          id="fte-ssc-scroll-bootstrap"
          dangerouslySetInnerHTML={{ __html: publicScrollBootstrap }}
        />
        <script
          id="fte-ssc-theme-no-flash"
          dangerouslySetInnerHTML={{ __html: publicThemeNoFlashScript() }}
        />
      </head>
      <body>
        <PublicThemeProvider>{children}</PublicThemeProvider>
      </body>
    </html>
  );
}
