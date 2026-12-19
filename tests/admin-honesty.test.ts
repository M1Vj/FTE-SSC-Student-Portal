import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync("app/(admin)/admin/page.tsx", "utf8");
const dashboardAttention = readFileSync(
  "src/components/admin/dashboard/attention-list.tsx",
  "utf8",
);
const adminClients = readFileSync(
  "src/components/admin/projects/project-editor-client.tsx",
  "utf8",
);
const projectPhotos = readFileSync(
  "src/components/admin/projects/editor/photos-section.tsx",
  "utf8",
);
const responsiveDialog = readFileSync("src/components/ui/responsive-dialog.tsx", "utf8");
const feedbackDialog = readFileSync("src/components/public/feedback-dialog.tsx", "utf8");
const documentViewerDialog = readFileSync(
  "src/components/public/document-viewer-dialog.tsx",
  "utf8",
);
const termSelector = readFileSync("src/components/public/term-selector.tsx", "utf8");

describe("dialog unification contract", () => {
  it("gives every owned dialog an accessible name and description linkage", () => {
    expect(responsiveDialog).toContain('aria-modal="true"');
    expect(responsiveDialog).toContain("aria-labelledby={titleId}");
    expect(responsiveDialog).toContain(
      "aria-describedby={description ? descriptionId : undefined}",
    );
    expect(feedbackDialog).toContain('aria-modal="true"');
    expect(feedbackDialog).toContain('aria-labelledby="feedbackTitle"');
    expect(feedbackDialog).toContain('aria-describedby="feedbackDescription"');
    expect(documentViewerDialog).toContain("ResponsiveDialog");
  });

  it("wires feedback triggers to their dialog with expanded state", () => {
    expect(feedbackDialog).toContain('aria-haspopup="dialog"');
    expect(feedbackDialog).toContain('aria-controls="public-feedback-dialog"');
    expect(feedbackDialog).toContain("aria-expanded={open}");
  });

  it("keeps initial focus, trap, ESC, and overlay close on every owned dialog", () => {
    for (const source of [responsiveDialog, feedbackDialog]) {
      expect(source).toContain("showModal()");
      expect(source).toContain('"Escape"');
      expect(source).toContain('"Tab"');
      expect(source).toContain("focus({ preventScroll: true })");
    }
    expect(responsiveDialog).toContain("onCancel={handleCancel}");
    expect(responsiveDialog).toContain("onPointerDown={handlePointerDown}");
    expect(responsiveDialog).toContain("onPointerUp={handlePointerUp}");
    expect(feedbackDialog).toContain("onCancel={handleCancel}");
    expect(feedbackDialog).toContain("onKeyDown={handleDialogKeyDown}");
    expect(feedbackDialog).toContain("handleBackdropClick");
  });

  it("eases every owned dialog in both directions and respects reduced motion", () => {
    expect(responsiveDialog).toContain("is-closing");
    expect(feedbackDialog).toContain("is-closing");
    expect(feedbackDialog).toContain("prefers-reduced-motion");
    expect(responsiveDialog).toContain("prefersReducedMotion");
    expect(documentViewerDialog).toContain("ResponsiveDialog");
  });

  it("keeps feedback dialog copy honest about persistence", () => {
    // DAL3c B4: feedback is stored now, so the dialog must not claim nothing is saved.
    expect(feedbackDialog).toContain("Sent privately to the student council.");
    expect(feedbackDialog).not.toContain("Prototype only — nothing is saved.");
    expect(feedbackDialog).toContain("Your feedback was sent to the council.");
    expect(feedbackDialog).not.toContain("Feedback captured in this prototype.");
  });

  it("keeps the term-selector and feedback patterns as the popover reference", () => {
    expect(termSelector).toContain('role="listbox"');
    expect(termSelector).toContain("aria-expanded");
    expect(termSelector).toContain('"Escape"');
    expect(feedbackDialog).toContain("aria-expanded={open}");
  });
});

describe("admin honesty copy", () => {
  it("sends dashboard creation to the entity pages instead of preview dialogs", () => {
    expect(dashboard).not.toContain("(preview)");
    expect(dashboard).not.toContain("Local preview only");
    expect(dashboardAttention).toContain('title: "To do"');
  });

  it("keeps project photos read-only until uploads are supported", () => {
    expect(projectPhotos).not.toMatch(/FileField|TextField|IconButton/);
    expect(projectPhotos).toContain("if (draft.photos.length === 0) return null;");
    expect(projectPhotos).not.toContain("Local preview only");
    expect(adminClients).not.toMatch(/after a persistence operation/);
  });
});

describe("admin navigation grouping", () => {
  const navShell = readFileSync("src/components/admin/admin-shell.tsx", "utf8");
  const navBreadcrumb = readFileSync("src/components/admin/admin-breadcrumb.tsx", "utf8");
  const navPublicShell = readFileSync("src/components/public/public-shell.tsx", "utf8");
  const navAdminLayout = readFileSync("app/(admin)/admin/layout.tsx", "utf8");

  it("groups admin routes into Overview, Manage, and Setup with Dashboard first", () => {
    for (const label of ['label: "Overview"', 'label: "Manage"', 'label: "Setup"']) {
      expect(navShell).toContain(label);
    }
    const dashboardIndex = navShell.indexOf('href: "/admin", label: "Dashboard"');
    const messagesIndex = navShell.indexOf('href: "/admin/messages"');
    expect(dashboardIndex).toBeGreaterThanOrEqual(0);
    expect(messagesIndex).toBeGreaterThan(dashboardIndex);
  });

  it("keeps every admin route without additions or removals", () => {
    for (const href of [
      '"/admin"',
      '"/admin/finances"',
      '"/admin/projects"',
      '"/admin/officers"',
      '"/admin/records"',
      '"/admin/meetings"',
      '"/admin/settings"',
      '"/admin/messages"',
    ]) {
      expect(navShell).toContain(`href: ${href}`);
    }
  });

  it("keeps the skip link and leaves auth in the layout", () => {
    expect(navShell).toContain('href="#admin-content"');
    expect(navAdminLayout).toContain("getAdminAccess");
    expect(navShell).not.toContain("getAdminAccess");
    expect(navBreadcrumb).not.toContain("getAdminAccess");
  });

  it("replaces the breadcrumb row with the top-bar title (v2 D3)", () => {
    expect(navBreadcrumb).toContain('aria-label="Breadcrumb"');
    expect(navBreadcrumb).toContain('aria-current="page"');
    expect(navShell).not.toContain("<AdminBreadcrumb");
    expect(navShell).toContain('id="admin-page-title"');
  });

  it("groups public navigation with Explore before Actions and keeps legal and contact links unified", () => {
    const exploreIndex = navPublicShell.indexOf("Explore");
    const actionsIndex = navPublicShell.indexOf("Actions");
    expect(exploreIndex).toBeGreaterThanOrEqual(0);
    expect(actionsIndex).toBeGreaterThan(exploreIndex);
    expect(navPublicShell).toContain('aria-label="Legal and contact links"');
    expect(navPublicShell).not.toContain('aria-label="Legal"');
    expect(navPublicShell).not.toContain('aria-label="Contact"');
  });
});

describe("admin production honesty (P0-1/P1-4/P1-5)", () => {
  const guard = readFileSync("src/server/admin/guard.ts", "utf8");
  const adminLayout = readFileSync("app/(admin)/admin/layout.tsx", "utf8");
  const health = readFileSync("app/api/health/route.ts", "utf8");
  const validateEnv = readFileSync("scripts/validate-env.mjs", "utf8");
  const packageJson = readFileSync("package.json", "utf8");

  it("drives the admin preview banner from the write capability, not the URL-only check", () => {
    expect(adminLayout).toContain("getWriteCapability");
    expect(adminLayout).not.toContain("isSupabaseConfigured");
    expect(adminLayout).toContain('preview={writeCapability.mode !== "live"}');
  });

  it("refuses sandbox writes in production instead of succeeding silently", () => {
    expect(guard).toContain('process.env.NODE_ENV === "production"');
    expect(guard).toContain('"upstream_error"');
    expect(guard).toContain("No changes were saved");
    expect(guard).toContain("consumeWriteAttempt");
  });

  it("exposes the admin write capability on the health probe", () => {
    expect(health).toContain("adminMode");
    expect(health).toContain("adminWriteReason");
    expect(health).toContain("getWriteCapability");
    expect(health).toContain("supabaseConfigured");
    expect(health).toContain("settingsSource");
  });

  it("gates the build on env validation and accepts either Supabase alias", () => {
    expect(packageJson).toContain("node scripts/validate-env.mjs && next build");
    expect(validateEnv).toContain("SUPABASE_URL");
    expect(validateEnv).toContain("SUPABASE_ANON_KEY");
    expect(validateEnv).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
});
