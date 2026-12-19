import { describe, expect, it } from "vitest";
import { fallbackPageTitle } from "../src/components/admin/ui/page-title";
import { adminNavGroups, PAGE_PURPOSE } from "../src/components/admin/admin-shell";

/**
 * Adversary C1 (root cause): the shell carries three independent route maps —
 * the nav groups, ROUTE_TITLES and PAGE_PURPOSE — and nothing forced them to
 * agree. /admin/events existed in the nav and in the help copy while missing
 * from ROUTE_TITLES, so its title fell back to "Dashboard" until a client effect
 * overrode it.
 *
 * This guard walks the real exported nav, so a nav entry added without a title
 * entry fails here instead of shipping.
 */
const navHrefs = [
  ...new Set(adminNavGroups.flatMap((group) => group.items.map((item) => item.href))),
];

describe("admin route titles stay complete", () => {
  it("gives every admin route the title its own nav label names", () => {
    // Adversary F1 (high): uniqueness alone cannot see a missing entry once
    // the unknown-path fallback reads "Page not found" instead of "Dashboard",
    // because that value is still unique. Each nav href must therefore resolve
    // to its own nav label, which only a real ROUTE_TITLES entry can produce.
    for (const group of adminNavGroups) {
      for (const item of group.items) {
        expect(fallbackPageTitle(item.href)).toEqual({ title: item.label, parent: null });
      }
    }
    const titles = navHrefs.map((href) => fallbackPageTitle(href).title);
    expect(new Set(titles).size).toBe(navHrefs.length);
    // The kit-owned ui-kit route is not in the nav but must still resolve.
    expect(fallbackPageTitle("/admin/ui-kit").title).toBe("UI kit");
  });

  it("treats a trailing slash as the same route", () => {
    expect(fallbackPageTitle("/admin/records/")).toEqual({ title: "Records", parent: null });
    expect(fallbackPageTitle("/admin/projects/abc/edit/")).toEqual({
      title: "Project",
      parent: { label: "Projects", href: "/admin/projects" },
    });
  });

  it("names an unknown admin path as not-found, never as Dashboard", () => {
    expect(fallbackPageTitle("/admin/does-not-exist")).toEqual({
      title: "Page not found",
      parent: null,
    });
  });

  it("keeps help copy for every route the nav can reach", () => {
    for (const group of adminNavGroups) {
      for (const item of group.items) {
        // Title must match the nav label the officer clicked, and the body
        // must be real copy: a placeholder would ship silently on truthiness.
        const copy = PAGE_PURPOSE[item.section];
        expect(copy.title).toBe(item.label);
        expect(copy.body.length).toBeGreaterThanOrEqual(40);
      }
    }
  });

  it("names nested detail and editor routes with their parents", () => {
    const eventDetail = fallbackPageTitle("/admin/events/some-event-id");
    expect(eventDetail.title).toBe("Event");
    expect(eventDetail.parent).toEqual({ label: "Events", href: "/admin/events" });
  });

  it("names a nested editor with its parent so Back stays traceable", () => {
    const detail = fallbackPageTitle("/admin/projects/abc123");
    expect(detail.title).toBe("Project");
    expect(detail.parent).toEqual({ label: "Projects", href: "/admin/projects" });
  });
});
