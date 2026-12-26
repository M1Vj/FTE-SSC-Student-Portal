import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ usePathname: () => "/admin/settings" }));
import { tourContextKey } from "../src/components/admin/help/tour";
import { content as settingsHelp } from "../src/components/admin/help/content/settings";

const shell = readFileSync("src/components/admin/admin-shell.tsx", "utf8");
const filterMenu = readFileSync("src/components/admin/ui/filter-menu.tsx", "utf8");
const tour = readFileSync("src/components/admin/help/tour.tsx", "utf8");

describe("admin shell focus and contextual help regressions", () => {
  it("keeps More open until a guarded navigation is accepted", () => {
    expect(shell).toContain("onNavigationAccepted={() => setMoreMenu(null)}");
    expect(shell).not.toContain('<GuardedLink href="/" onNavigate={() => setMoreMenu(null)}>');
  });

  it("forgets a phone filter dialog after leaving the phone breakpoint", () => {
    expect(filterMenu).toContain(
      "const closePhoneDialog = useCallback(() => setDialogOpen(false), [])",
    );
    expect(filterMenu).toContain("const isPhone = useIsPhone(closePhoneDialog)");
    expect(filterMenu).toContain("onBreakpointChange?.()");
  });

  it("tracks help identity and selected tab independently of pathname", () => {
    const elements = new Map([
      ["[data-tour='settings-help']", { dataset: { helpId: "settings.accounts" } }],
      ["[role='tab'][aria-selected='true']", { id: "tab-accounts", textContent: "Accounts" }],
    ]);
    const root = {
      querySelector: (selector: string) => elements.get(selector) ?? null,
    } as unknown as ParentNode;
    expect(tourContextKey(root)).toBe("settings.accounts|tab-accounts");
    expect(tour).toContain("setVisibleSteps([])");
    expect(tour).toContain("new MutationObserver(update)");
  });

  it("states the attendance default and invitation actions precisely", () => {
    expect(settingsHelp["settings.attendance-privacy"].what).toContain("new events");
    expect(settingsHelp["settings.accounts"].what).toContain("Create invitation");
    expect(settingsHelp["settings.accounts"].what).toContain("Regenerate setup link");
  });
});
