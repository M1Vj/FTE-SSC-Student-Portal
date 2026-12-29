"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";

export type PageParent = { label: string; href: string };

type PageTitleValue = {
  title: string;
  parent: PageParent | null;
  setTitle: (title: string, parent?: PageParent | null) => void;
};

const PageTitleContext = createContext<PageTitleValue>({
  title: "Dashboard",
  parent: null,
  setTitle: () => {},
});

const ROUTE_TITLES: Array<{
  match: (pathname: string) => boolean;
  title: string;
  parent?: PageParent;
}> = [
  { match: (p) => p === "/admin", title: "Dashboard" },
  { match: (p) => p === "/admin/messages", title: "Messages" },
  { match: (p) => p === "/admin/approvals", title: "Approvals" },
  { match: (p) => p === "/admin/trash", title: "Trash" },
  { match: (p) => p === "/admin/projects", title: "Projects" },
  {
    match: (p) => p.startsWith("/admin/projects/"),
    title: "Project",
    parent: { label: "Projects", href: "/admin/projects" },
  },
  { match: (p) => p === "/admin/finances", title: "Finances" },
  { match: (p) => p === "/admin/payments", title: "Payments" },
  {
    match: (p) => p.startsWith("/admin/payments/"),
    title: "Payable",
    parent: { label: "Payments", href: "/admin/payments" },
  },
  { match: (p) => p === "/admin/records", title: "Records" },
  { match: (p) => p === "/admin/clearance", title: "Clearance" },
  { match: (p) => p === "/admin/clearance/setup", title: "Clearance setup" },
  { match: (p) => p === "/admin/meetings", title: "Meetings" },
  { match: (p) => p === "/admin/events", title: "Events" },
  { match: (p) => p === "/admin/event-attendance", title: "Event attendance" },
  {
    match: (p) => p.startsWith("/admin/event-attendance/") && p.endsWith("/scan"),
    title: "Event scanner",
  },
  {
    match: (p) => p.startsWith("/admin/events/"),
    title: "Event",
    parent: { label: "Events", href: "/admin/events" },
  },
  { match: (p) => p === "/admin/officers", title: "Officers" },
  { match: (p) => p === "/admin/roster", title: "Student roster" },
  { match: (p) => p === "/admin/settings", title: "Settings" },
  { match: (p) => p === "/admin/ui-kit", title: "UI kit" },
];

export function fallbackPageTitle(pathname: string): { title: string; parent: PageParent | null } {
  // A trailing slash is the same route: "/admin/records/" must not fall through
  // to the not-found label the framework hands back.
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const route = ROUTE_TITLES.find((entry) => entry.match(path));
  if (route) return { title: route.title, parent: route.parent ?? null };
  // An unknown admin path is a not-found state, not the Dashboard: labelling
  // it Dashboard would misname the tab, the history entry and the breadcrumb.
  return { title: "Page not found", parent: null };
}

function sameParent(left: PageParent | null, right: PageParent | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  // Callers commonly pass an inline `{ label, href }` object, so identity is
  // never stable across renders; comparing fields keeps a page that passes the
  // same parent on every render from writing a new override each time.
  return left.label === right.label && left.href === right.href;
}

export function PageTitleProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const fallback = useMemo(() => fallbackPageTitle(pathname), [pathname]);
  const [override, setOverride] = useState<{
    path: string;
    title: string;
    parent: PageParent | null;
  } | null>(null);

  // Stable across override updates; skips no-op writes so page effects that
  // depend on setTitle cannot loop (override identity changes every save).
  const setTitle = useCallback(
    (title: string, parent?: PageParent | null) => {
      const nextParent = parent ?? null;
      setOverride((previous) => {
        if (
          previous &&
          previous.path === pathname &&
          previous.title === title &&
          sameParent(previous.parent, nextParent)
        ) {
          return previous;
        }
        return { path: pathname, title, parent: nextParent };
      });
    },
    [pathname],
  );

  const value = useMemo<PageTitleValue>(
    () => ({
      title: override && override.path === pathname ? override.title : fallback.title,
      parent: override && override.path === pathname ? override.parent : fallback.parent,
      setTitle,
    }),
    [fallback, override, pathname, setTitle],
  );

  return <PageTitleContext.Provider value={value}>{children}</PageTitleContext.Provider>;
}

export function usePageTitle(title: { title: string; parent?: PageParent }) {
  const { setTitle } = useContext(PageTitleContext);
  const pageTitle = title.title;
  // Inline breadcrumbs are new objects on each context update. Only publish
  // changes to the actual route labels and destination.
  const label = title.parent?.label;
  const href = title.parent?.href;
  useEffect(() => {
    setTitle(pageTitle, label !== undefined && href !== undefined ? { label, href } : null);
  }, [pageTitle, label, href, setTitle]);
}

export function PageTitle({ title, parent }: { title: string; parent?: PageParent }) {
  usePageTitle({ title, parent });
  return null;
}

export function useCurrentPageTitle() {
  const { title, parent } = useContext(PageTitleContext);
  return { title, parent };
}
