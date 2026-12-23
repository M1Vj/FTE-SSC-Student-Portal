import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseAdminLoginFocusTarget } from "../src/components/public/admin-login-dialog";

// Admin-login popup contract: the header/menu "Admin login" entry is a <button>
// opening a modal dialog that hosts the REAL sign-in form (AccessForm — the same
// server action, validation, rate limiting and CSRF path as /access), never a
// page navigation. Asserts the shipped handler code carries each behavior so
// regressions fail fast without a browser. The REAL headless browser proof lives
// in tests/e2e/public-experience.spec.ts ("administrator access remains truthful
// and wired": trigger opens the dialog, Escape closes, focus returns).
const dialog = readFileSync("src/components/public/admin-login-dialog.tsx", "utf8");
const accessPage = readFileSync("app/(site)/(access)/access/page.tsx", "utf8");
const accessEntry = readFileSync("src/components/public/access-entry.tsx", "utf8");
const accessForm = readFileSync("src/components/public/access-form.tsx", "utf8");
const shell = readFileSync("src/components/public/public-shell.tsx", "utf8");

/** Slice one exported component out of a module so a contract can assert on
 * its own body instead of on the whole file. */
function exportedBody(source: string, name: string): string {
  const start = source.indexOf(`export function ${name}`);
  if (start < 0) return "";
  const next = source.indexOf("\nexport function", start + 1);
  return source.slice(start, next < 0 ? source.length : next);
}

describe("admin login trigger contract", () => {
  it("renders one shared dialog per document, never one per trigger", () => {
    // Owner P24 (2026-10-04): the header entry, the no-JS navigation fallback and
    // the mobile menu each render an AdminLoginTrigger. Per-trigger dialogs made
    // /access ship two closed dialogs, so the page carried duplicate
    // input[name="username"] fields and a duplicate id. Exactly one
    // AdminLoginDialogHost now renders the only dialog, and triggers are buttons.
    expect(exportedBody(dialog, "AdminLoginTrigger")).not.toContain("<dialog");
    expect(exportedBody(dialog, "AdminLoginTrigger")).not.toContain("createPortal(");
    expect(dialog.match(/^\s*<dialog\b/gm)).toHaveLength(1);
    expect(dialog.match(/createPortal\(/g)).toHaveLength(1);
    expect(exportedBody(dialog, "AdminLoginDialogHost")).toContain("createPortal(");
    expect(shell.match(/<AdminLoginDialogHost/g)).toHaveLength(1);
    // Every trigger points at the one shared dialog id.
    expect(dialog).toContain('const DIALOG_ID = "public-admin-login-dialog"');
    expect(dialog).toContain("aria-controls={dialogId}");
  });
  it("renders a button trigger with dialog semantics, not a link", () => {
    expect(dialog).toContain("<button");
    expect(dialog).toContain('type="button"');
    expect(dialog).toContain('children = "Admin login"');
    expect(dialog).toContain('aria-haspopup="dialog"');
    expect(dialog).toContain("aria-controls={dialogId}");
    expect(dialog).toContain("aria-expanded={open}");
    expect(dialog).toContain('"header" | "menu"');
    expect(dialog).not.toContain("showDialog");
  });

  it("opens a labelled modal dialog hosting the real sign-in form", () => {
    expect(dialog).toContain("dialog.showModal()");
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain("Admin sign in");
    expect(dialog).toContain('from "./access-form"');
    expect(dialog).toContain("<AccessForm emailConfigured={emailConfigured} />");
    expect(dialog).not.toContain("fetch(");
  });

  it("uses email or username labels and email-friendly identifier inputs in both forms", () => {
    expect(accessPage).toContain("await connection()");
    expect(accessPage).toContain("readAdminAccounts().some");
    // Lane DAL2 item S1: the access page forwards the partial-sign-out flag.
    expect(accessPage).toContain(
      "<AccessEntry emailConfigured={emailConfigured} signoutPartial={signoutPartial} />",
    );
    expect(dialog).toContain("<AccessForm emailConfigured={emailConfigured} />");
    expect(accessEntry).toContain('type="text"');
    expect(accessForm).toContain('type="text"');
    expect(accessEntry).toContain("maxLength={254}");
    expect(accessForm).toContain("maxLength={254}");
    expect(accessForm).toContain("maxLength={256}");
    expect(accessEntry).toContain("Email or username");
    expect(accessForm).toContain("<label htmlFor={usernameId}>Email or username</label>");
  });

  it("shows field-linked submit errors and does not validate while typing", () => {
    expect(accessEntry).toContain(
      'aria-describedby={errors.username ? "council-username-error" : undefined}',
    );
    expect(accessEntry).toContain("Enter your email or username");
    expect(accessEntry).toContain("Enter your password");
    expect(accessEntry).not.toContain("Valid email or username format");
    expect(accessForm).toContain(
      "aria-describedby={errors.username ? usernameErrorId : undefined}",
    );
    expect(accessForm).toContain("Enter your email or username");
    expect(accessForm).toContain("Enter your password");
    expect(accessEntry).toContain("Check your email or username and password.");
    expect(accessForm).toContain("Check your email or username and password.");
    expect(accessEntry).toContain("Too many attempts. Wait a minute, then try again.");
    expect(accessForm).toContain("Too many attempts. Wait a minute, then try again.");
  });

  it("shows a spinner while pending and leaves empty forms submittable", () => {
    expect(accessEntry).toContain("disabled={pending}");
    expect(accessForm).toContain("disabled={pending}");
    expect(accessEntry).toContain("public-access-submit-spinner");
    expect(accessForm).toContain("public-access-submit-spinner");
    expect(accessEntry).not.toContain("canSubmit");
  });

  it("keeps pending responses visible and resets dialog credentials when closed", () => {
    expect(accessEntry).toContain("if (!pending) setShowServerMessage(false)");
    expect(accessForm).toContain("if (!pending) setShowServerMessage(false)");
    expect(accessForm).toContain("const instanceId = useId()");
    expect(accessForm).toContain('formRef.current?.closest("dialog")');
    expect(accessForm).toContain('dialog.addEventListener("close", resetForm)');
    expect(accessForm).toContain('setPassword("")');
    expect(accessForm).toContain("setShowPassword(false)");
  });

  it("moves focus into the dialog on open", () => {
    expect(dialog).toContain('input[name="username"]');
    expect(dialog).toContain("focus({");
  });

  it("contains Tab and Shift+Tab cycling", () => {
    expect(dialog).toContain('"Tab"');
    expect(dialog).toContain("first.focus");
    expect(dialog).toContain("last.focus");
    expect(dialog).toContain("event.shiftKey");
  });

  it("closes on Escape and backdrop click, then restores focus", () => {
    expect(dialog).toContain('event.key === "Escape"');
    expect(dialog).toContain("onCancel={handleCancel}");
    expect(dialog).toContain("event.target === dialogRef.current");
    expect(dialog).toContain("openerRef.current = opener");
    expect(dialog).toContain("target?.focus({ preventScroll: true })");
  });

  // Behaviour, not source text: the focus-return walk decides where a keyboard
  // continues after the shared dialog closes. A string assertion cannot tell a
  // working walk from a comment that says it walks, so the chooser itself is
  // exercised here with nodes that stand in for the real failure modes.
  describe("chooseAdminLoginFocusTarget", () => {
    type FakeNode = {
      isConnected: boolean;
      closest: (selector: string) => unknown;
      checkVisibility?: () => boolean;
      getClientRects: () => readonly unknown[];
      name: string;
    };
    const visible = (name: string): FakeNode => ({
      isConnected: true,
      closest: () => null,
      getClientRects: () => [{}],
      name,
    });
    const detached = (name: string): FakeNode => ({ ...visible(name), isConnected: false });
    const inert = (name: string): FakeNode => ({
      ...visible(name),
      closest: () => ({ name: "inert" }),
    });
    const hidden = (name: string): FakeNode => ({
      ...visible(name),
      checkVisibility: () => false,
    });
    const asElement = (node: FakeNode | null) => node as unknown as HTMLElement | null;

    it("prefers the opener when it can still take focus", () => {
      const opener = visible("opener");
      expect(chooseAdminLoginFocusTarget([asElement(opener), asElement(visible("menu"))])).toBe(
        asElement(opener),
      );
    });

    it("skips a detached, inert or hidden opener and lands on the next candidate", () => {
      const menu = visible("menu");
      expect(chooseAdminLoginFocusTarget([asElement(detached("opener")), asElement(menu)])).toBe(
        asElement(menu),
      );
      expect(chooseAdminLoginFocusTarget([asElement(inert("opener")), asElement(menu)])).toBe(
        asElement(menu),
      );
      expect(chooseAdminLoginFocusTarget([asElement(hidden("opener")), asElement(menu)])).toBe(
        asElement(menu),
      );
    });

    it("returns null rather than the document body when nothing can take focus", () => {
      expect(
        chooseAdminLoginFocusTarget([
          asElement(detached("opener")),
          asElement(hidden("menu")),
          null,
        ]),
      ).toBeNull();
    });

    it("treats a node without checkVisibility as focusable, matching the browser fallback", () => {
      const legacy = { ...visible("legacy"), checkVisibility: undefined };
      expect(chooseAdminLoginFocusTarget([asElement(legacy)])).toBe(asElement(legacy));
    });

    it("falls back to the visible desktop trigger or portal brand when mobile controls hide after desktop resize", () => {
      const hiddenMenu = hidden("menu");
      const inertTrigger = inert("mobile-trigger");
      const desktopTrigger = visible("desktop-admin");
      const portalBrand = visible("portal-brand");
      expect(
        chooseAdminLoginFocusTarget([
          asElement(hiddenMenu),
          asElement(hiddenMenu),
          asElement(inertTrigger),
          asElement(hiddenMenu),
          asElement(desktopTrigger),
          asElement(portalBrand),
        ]),
      ).toBe(asElement(desktopTrigger));
      expect(
        chooseAdminLoginFocusTarget([
          asElement(hiddenMenu),
          asElement(hiddenMenu),
          asElement(inertTrigger),
          asElement(hiddenMenu),
          asElement(hidden("desktop-admin")),
          asElement(portalBrand),
        ]),
      ).toBe(asElement(portalBrand));
    });
  });

  it("includes desktop trigger and portal brand fallbacks when closing across a desktop resize", () => {
    expect(dialog).toContain(".public-header-admin");
    expect(dialog).toContain(".public-brand");
  });

  it("exposes an onOpen callback so the mobile menu can close first", () => {
    expect(dialog).toContain("onOpen?: () => void");
    expect(dialog).toContain("onOpen?.()");
  });

  it("matches the feedback dialog motion contract", () => {
    expect(dialog).toContain("is-closing");
    expect(dialog).toContain("prefers-reduced-motion");
  });
});
