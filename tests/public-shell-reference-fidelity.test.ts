import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const shellSource = readFileSync(
  resolve(process.cwd(), "src/components/public/public-shell.tsx"),
  "utf8",
);
const shellCss = readFileSync(
  resolve(process.cwd(), "src/design-system/reference-shell.css"),
  "utf8",
);
const fidelityCss = readFileSync(resolve(process.cwd(), "styles/reference-fidelity.css"), "utf8");
const footerCss = readFileSync(resolve(process.cwd(), "styles/public-footer.css"), "utf8");
const { DEFAULT_SITE_SETTINGS, footerStatementLines, footerStatementSentence } =
  await import("@/domain/site-settings");

describe("reference public shell details", () => {
  it("keeps header pointer lighting decorative, gated to fine hover and instant for reduced motion", () => {
    expect(shellSource).toMatch(
      /onPointerMove=\{\(event\) => \{[\s\S]*?event\.pointerType === "touch"/,
    );
    expect(shellSource).toContain("(hover: hover) and (pointer: fine)");
    expect(shellSource).toContain("delete event.currentTarget.dataset.pointerActive");
    expect(shellSource).not.toContain('style.setProperty("--header-y", "50%")');
    expect(shellCss).toMatch(
      /\.reference-shell \.public-site-header::before\s*\{[^}]*content:\s*"";[^}]*display:\s*block;[^}]*pointer-events:\s*none;/s,
    );
    expect(fidelityCss).toMatch(
      /\.reference-shell \.public-header-surface::before\s*\{[^}]*background:\s*radial-gradient/s,
    );
  });

  it("aligns the compact menu to its trigger and retains keyboard access", () => {
    expect(shellSource).toContain(
      'menu.style.setProperty("--public-menu-top", `${rect.bottom - headerRect.top + 8}px`)',
    );
    expect(shellSource).toContain("const right = Math.max(0, headerRect.right - rect.right);");
    expect(shellSource).toContain('menu.style.setProperty("--public-menu-right", `${right}px`)');
    expect(shellSource).toContain(
      'menu.style.setProperty("--public-menu-width", `${Math.max(0, rect.right - 12)}px`)',
    );
    expect(shellSource).toContain('id="public-mobile-menu"');
    expect(shellSource).toContain('data-open={menuOpen ? "true" : undefined}');
    expect(shellSource).toContain("aria-hidden={!menuOpen}");
    expect(shellSource).toContain("inert={!menuOpen}");
    expect(shellSource).toContain("hidden={!menuVisible}");
    expect(shellSource).toContain("setMenuVisible(false)");
    expect(shellSource).toContain('aria-controls="public-mobile-menu"');
    // A4 (round 3 lane A): the compact menu carries no feedback entry;
    // the floating launcher is the single entry point.
    expect(shellSource).not.toContain('className="public-mobile-feedback-trigger"');
    const footerSource = shellSource.slice(
      shellSource.indexOf("function PublicFooter("),
      shellSource.indexOf("export function PublicShell("),
    );
    expect(shellSource.split("Suggestions &amp; feedback").length).toBe(
      footerSource.split("Suggestions &amp; feedback").length,
    );
    expect(shellSource).toContain('event.key !== "Escape" || !menuOpen');
    expect(shellSource).toContain(
      'document.addEventListener("pointerdown", closeOnOutsidePointer)',
    );
    expect(shellSource).toContain("menuTriggerRef.current?.focus({ preventScroll: true })");

    expect(shellCss).toMatch(
      /\.reference-shell \.public-mobile-menu\s*\{[^}]*width:\s*min\(360px, var\(--public-menu-width, calc\(100vw - 24px\)\)\);[^}]*box-sizing:\s*border-box;/s,
    );
    expect(shellCss).toMatch(
      /\.reference-shell \.public-mobile-menu nav > :is\(a, button\)\s*\{[^}]*align-items:\s*center;[^}]*justify-items:\s*start;[^}]*min-height:\s*50px;[^}]*text-align:\s*left;/s,
    );
    expect(shellCss).toContain("transform-origin: calc(100% - 22px) -18px;");
    expect(shellCss).toContain(
      '.reference-shell .public-mobile-menu[data-open="true"] nav > :is(a, button)',
    );
    expect(shellCss).toContain("@media (max-width: 1120px)");
    expect(shellCss).toMatch(
      /\.reference-shell \.public-mobile-menu\s*\{[^}]*visibility:\s*hidden;[^}]*transition:[^}]*visibility 0s linear 0\.24s;/s,
    );
    expect(shellCss).toMatch(
      /\.reference-shell \.public-mobile-menu\[data-open="true"\]\s*\{[^}]*visibility:\s*visible;[^}]*transition-delay:\s*0s;/s,
    );
  });

  it("morphs the accessible two-line menu control into a close mark", () => {
    expect(shellSource).toContain('aria-label="Menu"');
    expect(shellSource).toContain('className="public-menu-icon"');
    expect(shellCss).toContain(".public-menu-icon::before");
    expect(shellCss).toContain(".public-menu-icon::after");
    expect(shellCss).toContain(
      '.reference-shell .public-menu-trigger[aria-expanded="true"] .public-menu-icon::before',
    );
    expect(shellCss).toContain(
      '.reference-shell .public-menu-trigger[aria-expanded="true"] .public-menu-icon::after',
    );
  });

  it("renders the four-line lowercase footer statement with an accent", () => {
    // SET/P11: the four statement lines are editable site settings, so the
    // copy lives in the domain defaults and the shell reads it from props. The
    // accessible name and the accented lines 2 and 4 are still checked, against
    // the defaults the shell renders.
    expect(footerStatementSentence(DEFAULT_SITE_SETTINGS)).toBe(
      "Transparency creates trust. Accountability builds leadership.",
    );
    expect(shellSource).toContain("aria-label={footerStatementSentence(settings)}");
    expect(shellSource).toMatch(
      /footerStatementLine1\}\s*<em>\{settings\.footerStatementLine2\}<\/em>/,
    );
    expect(shellSource).toMatch(
      /footerStatementLine3\}\s*<em>\{settings\.footerStatementLine4\}<\/em>/,
    );
    expect(footerStatementLines(DEFAULT_SITE_SETTINGS)).toEqual([
      "Transparency creates",
      "trust.",
      "Accountability builds",
      "leadership.",
    ]);
    expect(footerCss).toMatch(/\.public-footer-statement em\s*\{[^}]*color:/s);
  });

  it("keeps the footer visible from the first paint, with or without JavaScript", () => {
    // Redesign, 22 December 2026: the footer no longer waits for a reveal.
    expect(shellSource).not.toContain("footerReveal");
    expect(shellSource).toContain('data-visible="true"');
    expect(footerCss).not.toMatch(/opacity|clip-path|visibility|animation/);
    // The observer only parks the floating feedback button.
    expect(shellSource).toContain('footer.dataset.visible = visible ? "true" : "false"');
    expect(shellSource).toContain('footer.addEventListener("focusin", reveal)');
    // Links stay legible on the navy footer in both page themes.
    expect(footerCss).toMatch(
      /:is\(\.public-footer-group, \.public-footer-links\) :is\(a, button\)\s*\{[^}]*color:\s*#e1ebfb;/s,
    );
    expect(footerCss).toMatch(/\.public-footer-links a\s*\{[^}]*min-height:\s*44px;/s);
  });

  it("links the footer to the page sections and services that are switched on", () => {
    const footerSource = shellSource.slice(
      shellSource.indexOf("function PublicFooter("),
      shellSource.indexOf("export function PublicShell("),
    );
    expect(footerSource).toContain("href={homeHref(resolvedTerm, link.id)}");
    expect(footerSource).toMatch(/settings\.showPayments \?[\s\S]*?href="\/pay\/status"/);
    expect(footerSource).toMatch(/settings\.showAttendance \?[\s\S]*?\/attendance/);
  });

  it("treats Vercel ISR /index canonical pathname as the home route and keeps officer attendance bar visible", async () => {
    const { publicRouteKind } = await import("@/components/public/public-shell");
    expect(publicRouteKind("/")).toBe("home");
    expect(publicRouteKind("/index")).toBe("home");
    expect(publicRouteKind("/publication/ay-2026-2027-first-semester")).toBe("home");
    expect(publicRouteKind("/publication/ay-2026-2027-first-semester/index")).toBe("home");
    expect(publicRouteKind("/pay")).toBe("service");
    expect(publicRouteKind("/events/opening-day")).toBe("short");

    const patternsCss = readFileSync(
      resolve(process.cwd(), "src/design-system/patterns.css"),
      "utf8",
    );
    expect(patternsCss).not.toContain("opacity: var(--attendance-opacity, 0) !important");
    const homeCss = readFileSync(resolve(process.cwd(), "styles/public-home.css"), "utf8");
    expect(homeCss).not.toMatch(/\.attendance-row[^{]*\{[^}]*opacity/s);
  });
});
