import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../src/components/public/theme-provider", () => ({
  usePublicTheme: () => ({ resolved: "light", toggle: vi.fn() }),
}));
vi.mock("../src/components/admin/ui/popover", () => ({
  Popover: ({ trigger, children }: { trigger: ReactNode; children: ReactNode }) =>
    h("div", null, trigger, children),
  usePopoverClose: () => vi.fn(),
}));

import { AdminShell, type AdminSection } from "../src/components/admin/admin-shell";

describe("account status", () => {
  it.each([true, false])("omits empty identity rows (test mode %s)", (testMode) => {
    const html = renderToStaticMarkup(
      h(AdminShell, {
        identity: { displayName: "Fixture officer", email: "  " },
        testMode,
        children: null,
      }),
    );
    expect(html.includes('class="admin-menu-email"')).toBe(false);
  });

  it.each([true, false])("keeps nonempty account email (test mode %s)", (testMode) => {
    const html = renderToStaticMarkup(
      h(AdminShell, {
        identity: { displayName: "Fixture officer", email: "fixture@example.invalid" },
        testMode,
        children: null,
      }),
    );
    expect(html).toContain('<p class="admin-menu-email">fixture@example.invalid</p>');
  });
});

describe("student roster menu item", () => {
  const menu = (isSuperAdmin: boolean, allowedSections: AdminSection[]) =>
    renderToStaticMarkup(
      h(AdminShell, {
        identity: { displayName: "Fixture officer", email: "", isSuperAdmin },
        allowedSections,
        children: null,
      }),
    );

  it("sits right below Officers for council admins", () => {
    const labels = [
      ...menu(true, ["officers", "settings"]).matchAll(/class="admin-nav-label">([^<]+)</g),
    ].map((match) => match[1]);
    expect(labels.slice(labels.indexOf("Officers"))).toEqual([
      "Officers",
      "Student roster",
      "Settings",
      "Trash",
    ]);
  });

  it("follows Clearance access for other officers", () => {
    expect(menu(false, ["clearance"])).toContain('href="/admin/roster"');
    expect(menu(false, ["officers", "settings"])).not.toContain('href="/admin/roster"');
  });
});
