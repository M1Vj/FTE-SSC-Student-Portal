import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin", useRouter: () => ({}) }));
vi.mock("../app/(site)/(public)/access/actions", () => ({ logout: vi.fn() }));
vi.mock("@/components/public/theme-provider", () => ({
  usePublicTheme: () => ({ resolved: "light", toggle: vi.fn() }),
}));

it("Given server-rendered admin, Then the account menu waits for hydration before accepting clicks", async () => {
  const { AdminShell } = await import("../src/components/admin/admin-shell");
  const props = {
    identity: { displayName: "Synthetic admin", email: "" },
    children: "Dashboard",
  };
  const html = renderToStaticMarkup(createElement(AdminShell, props));
  const trigger = html.match(/<button[^>]*class="admin-account-button"[^>]*>/)?.[0];
  expect(trigger).toBeDefined();
  expect(trigger).toContain('disabled=""');
  expect(trigger).toContain('aria-haspopup="menu"');
  expect(trigger).toContain('aria-expanded="false"');
});
