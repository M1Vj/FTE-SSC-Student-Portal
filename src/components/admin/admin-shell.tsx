"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { logout } from "../../../app/(site)/(public)/access/actions";
import { usePublicTheme } from "../public/theme-provider";
import { FteSscMark } from "../brand/fte-ssc-mark";
import { nextMenuIndex } from "./projects/editor/menu-navigation";
import {
  ArrowIcon,
  AttendanceIcon,
  CalendarIcon,
  CheckIcon,
  FundsIcon,
  HomeIcon,
  InboxIcon,
  MeetingsIcon,
  MoreIcon,
  OfficersIcon,
  ProjectsIcon,
  ReceiptIcon,
  RecordsIcon,
  SettingsIcon,
  ShieldIcon,
  StudentsIcon,
  TrashIcon,
} from "../ui/icons";
import { SamplePreviewProvider } from "../ui/sample-preview";
import {
  GuardedLink,
  Popover,
  Sheet,
  ToastProvider,
  UnsavedChangesProvider,
  usePopoverClose,
} from "./ui";
import { AdminIdentityProvider, type AdminIdentityValue } from "./ui/admin-identity";
import { PageTitleProvider, useCurrentPageTitle } from "./ui/page-title";
import { ALL_ADMIN_SECTIONS, type AdminSection } from "./ui/sections";
import { TourProvider, useTour } from "./help/tour";
import { ToastProvider as SharedToastProvider } from "../ui/toast";

export type { AdminSection };

export type AdminIdentity = AdminIdentityValue;

export type AdminShellProps = {
  children: ReactNode;
  identity: AdminIdentity | string;
  /** Opaque server-derived per-authentication identifier for sign-out scanner admission control. */
  admissionId?: string | null;
  allowedSections?: AdminSection[];
  clearanceSetupVisible?: boolean;
  /** Items waiting in Trash; only super admins receive a value. */
  trashCount?: number;
  termLabel?: string;
  period?: string;
  termHref?: string;
  testMode?: boolean;
  preview?: boolean;
  /** Portal name for the document title, e.g. "Records · FTE SSC Student Portal". */
  boardTitle?: string;
};

type NavItem = {
  href: string;
  label: string;
  section: AdminSection | "approvals" | "roster" | "trash";
  count?: number;
  icon: ComponentType<{ className?: string }>;
};
type NavGroup = { id: string; label: string; items: NavItem[] };

/** Exported so the route-title guard can iterate the real nav, not a copy of it. */
export const adminNavGroups: NavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    items: [
      { href: "/admin", label: "Dashboard", section: "dashboard", icon: HomeIcon },
      { href: "/admin/messages", label: "Messages", section: "messages", icon: InboxIcon },
      { href: "/admin/approvals", label: "Approvals", section: "approvals", icon: CheckIcon },
    ],
  },
  {
    id: "manage",
    label: "Manage",
    items: [
      { href: "/admin/projects", label: "Projects", section: "projects", icon: ProjectsIcon },
      { href: "/admin/events", label: "Events", section: "events", icon: CalendarIcon },
      {
        href: "/admin/event-attendance",
        label: "Event attendance",
        section: "event-attendance",
        icon: AttendanceIcon,
      },
      { href: "/admin/finances", label: "Finances", section: "finances", icon: FundsIcon },
      { href: "/admin/payments", label: "Payments", section: "payments", icon: ReceiptIcon },
      { href: "/admin/records", label: "Records", section: "records", icon: RecordsIcon },
      { href: "/admin/clearance", label: "Clearance", section: "clearance", icon: ShieldIcon },
      { href: "/admin/meetings", label: "Meetings", section: "meetings", icon: MeetingsIcon },
    ],
  },
  {
    id: "setup",
    label: "Setup",
    items: [
      { href: "/admin/officers", label: "Officers", section: "officers", icon: OfficersIcon },
      { href: "/admin/roster", label: "Student roster", section: "roster", icon: StudentsIcon },
      { href: "/admin/settings", label: "Settings", section: "settings", icon: SettingsIcon },
      { href: "/admin/trash", label: "Trash", section: "trash", icon: TrashIcon },
    ],
  },
];

const dashboardTab: NavItem = {
  href: "/admin",
  label: "Dashboard",
  section: "dashboard",
  icon: HomeIcon,
};
const projectsTab: NavItem = {
  href: "/admin/projects",
  label: "Projects",
  section: "projects",
  icon: ProjectsIcon,
};
const financesTab: NavItem = {
  href: "/admin/finances",
  label: "Finances",
  section: "finances",
  icon: FundsIcon,
};
const mobileTabs: NavItem[] = [
  dashboardTab,
  projectsTab,
  financesTab,
  { href: "/admin/records", label: "Records", section: "records", icon: RecordsIcon },
];

const railSubscribers = new Set<() => void>();
let fallbackRailExpanded = true;
let railPreferenceWriteFailed = false;

function subscribeRailPreference(subscriber: () => void) {
  railSubscribers.add(subscriber);
  window.addEventListener("storage", subscriber);
  return () => {
    railSubscribers.delete(subscriber);
    window.removeEventListener("storage", subscriber);
  };
}

function readStoredRail(): boolean | null {
  try {
    const stored = window.localStorage.getItem("fte-admin-rail");
    if (stored === "expanded") return true;
    if (stored === "collapsed") return false;
    return null;
  } catch {
    return null;
  }
}

function getRailPreference() {
  if (railPreferenceWriteFailed) return fallbackRailExpanded;
  const stored = readStoredRail();
  if (stored !== null) return stored;
  return fallbackRailExpanded;
}

function updateRailPreference(expanded: boolean) {
  fallbackRailExpanded = expanded;
  try {
    window.localStorage.setItem("fte-admin-rail", expanded ? "expanded" : "collapsed");
    railPreferenceWriteFailed = false;
  } catch {
    railPreferenceWriteFailed = true;
  }
  railSubscribers.forEach((subscriber) => subscriber());
}

function ThemeButton() {
  const { resolved, toggle } = usePublicTheme();
  const next = resolved === "dark" ? "light" : "dark";
  return (
    <button
      className="admin-icon-button admin-theme-button"
      type="button"
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={(event) => toggle(event.currentTarget)}
    >
      {resolved === "dark" ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M20 14.3A8.5 8.5 0 0 1 9.7 4 8.7 8.7 0 1 0 20 14.3Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  );
}

/** Exported so the route-title test can prove every nav section has copy. */
export const PAGE_PURPOSE: Record<string, { title: string; body: string }> = {
  trash: {
    title: "Trash",
    body: "Restore deleted items or remove them for good. Items stay here for 7 days.",
  },
  approvals: {
    title: "Approvals",
    body: "Review officers’ permanent deletion requests and see how past requests were resolved.",
  },
  clearance: {
    title: "Clearance",
    body: "Review the term policy and verified student roster before creating clearance records.",
  },
  payments: {
    title: "Payments",
    body: "Create council payables, verify payment receipts, and record goods released to students.",
  },
  "event-attendance": {
    title: "Event attendance",
    body: "Register students, scan event passes, and review attendance privately.",
  },
  events: {
    title: "Events",
    body: "Events holds the council's gatherings, stories and photographs. Save a draft first, then publish it when it is ready for students to see.",
  },
  dashboard: {
    title: "Dashboard",
    body: "The Dashboard shows what needs your attention first: open tasks, upcoming meetings, this term's spending, and recent changes. Take a tour from your account menu.",
  },
  messages: {
    title: "Messages",
    body: "Messages from the public contact form land here. Read them, mark them done, and reply outside the portal.",
  },
  projects: {
    title: "Projects",
    body: "Projects are the council's public work. Add a project, keep its details fresh, and publish it when it is ready for everyone to see.",
  },
  finances: {
    title: "Finances",
    body: "Finances tracks every peso in and out for the term. Log each expense and collection once, with the receipt attached.",
  },
  records: {
    title: "Records",
    body: "Records are the council's public files: minutes, resolutions, and reports. Upload each file once so students can find it.",
  },
  meetings: {
    title: "Meetings",
    body: "Meetings holds the schedule, agenda, and attendance. Set the agenda before, mark who came after.",
  },
  officers: {
    title: "Officers",
    body: "Officers lists who holds each role this term. Keep names and roles current so students know who to approach.",
  },
  roster: {
    title: "Student roster",
    body: "Student roster lists this term's students. Add, import or correct them here, then review every change before saving.",
  },
  settings: {
    title: "Settings",
    body: "Settings controls the Student Portal: the term, who can sign in, and what the public site shows.",
  },
  "ui-kit": {
    title: "UI kit",
    body: "A preview of the shared admin controls. It is only visible to developers, never to the public.",
  },
};

function TopBarTitle() {
  const { title, parent } = useCurrentPageTitle();
  const heading = (
    <h1 id="admin-page-title" tabIndex={-1}>
      {title}
    </h1>
  );
  // A parent link IS a breadcrumb trail, so it carries the landmark and the
  // ordered list a screen reader navigates by. A page with no parent (every
  // list route) renders no trail at all: the top bar replaced the separate
  // breadcrumb row, so an empty landmark would be noise.
  if (!parent) return <div className="admin-topbar-title">{heading}</div>;
  return (
    <nav aria-label="Breadcrumb" className="admin-topbar-title">
      <ol className="admin-topbar-trail">
        <li>
          <GuardedLink className="admin-topbar-parent" href={parent.href}>
            {parent.label}
          </GuardedLink>
          <GuardedLink
            className="admin-topbar-back"
            href={parent.href}
            aria-label={`Back to ${parent.label}`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="m15 6-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </GuardedLink>
        </li>
        <li aria-current="page">{heading}</li>
      </ol>
    </nav>
  );
}

function TestModeRow() {
  return (
    <div className="admin-menu-testmode" role="group" aria-label="Test mode">
      <span className="admin-menu-testmode__dot" aria-hidden="true" />
      <span className="admin-menu-testmode__text">
        <span className="admin-menu-testmode__title">Test mode</span>
        <span className="admin-menu-testmode__body">
          Changes stay on this computer and don&apos;t reach the public site.
        </span>
      </span>
    </div>
  );
}

/** Term label split so phones can keep the semester and collapse the year to
    screen-reader-only (the full label always stays in the control's name).
    Whitespace is normalised so the dot separators never double up: the three
    parts render as one inline run with single spaces, and the chip's flex gap
    applies only between the icon and that run (never between the words). */
function TermLabel({ value }: { value: string }) {
  const clean = value.replace(/\s+/g, " ").trim();
  const separator = clean.indexOf("·");
  if (separator < 0) return <span className="admin-term-main">{clean}</span>;
  const main = clean.slice(0, separator).trim();
  const year = clean.slice(separator + 1).trim();
  return (
    <span className="admin-term-text">
      <span className="admin-term-main">{main}</span>
      <span aria-hidden="true" className="admin-term-dot">
        {" "}
        ·{" "}
      </span>
      <span className="admin-term-year">{year}</span>
    </span>
  );
}

function isMenuItemVisible(element: HTMLElement, menu: HTMLElement): boolean {
  for (
    let current: HTMLElement | null = element;
    current && current !== menu;
    current = current.parentElement
  ) {
    if (current.hidden) return false;
    const style = getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  const menuRect = menu.getBoundingClientRect();
  if (menuRect.width > 0 || menuRect.height > 0) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    if (element.offsetParent === null && getComputedStyle(element).position !== "fixed")
      return false;
  }
  return true;
}

type AdminSignOutContextValue = {
  pending: boolean;
  startSignOut: () => Promise<void>;
  registerOnSignedOut: (callback: () => void) => () => void;
};

const AdminSignOutContext = createContext<AdminSignOutContextValue | null>(null);

const maxBoundAdmissionIdLength = 256;

function normalizeBoundAdmissionId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (
    value.length === 0 ||
    value.length > maxBoundAdmissionIdLength ||
    value.trim() !== value ||
    /[\r\n]/.test(value)
  ) {
    return null;
  }
  return value;
}

function useAdminSignOutController(admissionId?: string | null) {
  const logoutFormRef = useRef<HTMLFormElement>(null);
  const admissionIdRef = useRef(admissionId);
  const inFlightRef = useRef(false);
  const submittedRef = useRef(false);
  const localClearCommittedRef = useRef(false);
  const logoutArmedRef = useRef(false);
  const logoutAdmissionIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const onSignedOutCallbacksRef = useRef(new Set<() => void>());
  const [pending, setPending] = useState(false);

  useEffect(() => {
    admissionIdRef.current = admissionId;
  }, [admissionId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (inFlightRef.current && !submittedRef.current && !localClearCommittedRef.current) {
        inFlightRef.current = false;
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      }
    };
  }, []);

  const registerOnSignedOut = useCallback((callback: () => void) => {
    const callbacks = onSignedOutCallbacksRef.current;
    callbacks.add(callback);
    return () => {
      callbacks.delete(callback);
    };
  }, []);

  const closeOpenMenus = useCallback(() => {
    for (const callback of Array.from(onSignedOutCallbacksRef.current)) {
      callback();
    }
  }, []);

  const startSignOut = useCallback(async () => {
    if (inFlightRef.current || submittedRef.current) return;
    const activeAdmissionId = admissionIdRef.current;
    const validAdmissionId = normalizeBoundAdmissionId(activeAdmissionId);
    const requiresBoundAdmissionId =
      activeAdmissionId !== undefined || process.env.NODE_ENV === "production";
    if (requiresBoundAdmissionId && validAdmissionId === null) {
      window.alert("Sign out didn’t finish. Please try again.");
      return;
    }
    inFlightRef.current = true;
    setPending(true);
    window.dispatchEvent(new Event("fte-attendance-signout-start"));

    const cancelSignOut = () => {
      inFlightRef.current = false;
      if (!localClearCommittedRef.current) {
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      }
      if (mountedRef.current) setPending(false);
    };

    const store = await import("./event-attendance/offline-store").catch(() => null);
    if (!mountedRef.current) return;
    if (!store) {
      cancelSignOut();
      window.alert("Sign out didn’t finish. Please try again.");
      return;
    }
    const { PendingOfflineEvidenceError, signOutOffline } = store;
    let confirmedDiscard: InstanceType<typeof PendingOfflineEvidenceError> | undefined;
    for (;;) {
      try {
        await (validAdmissionId !== null
          ? signOutOffline(confirmedDiscard, validAdmissionId)
          : confirmedDiscard
            ? signOutOffline(confirmedDiscard)
            : signOutOffline());
        if (!mountedRef.current) return;
        localClearCommittedRef.current = true;
        break;
      } catch (error) {
        if (!mountedRef.current) return;
        if (
          typeof PendingOfflineEvidenceError !== "function" ||
          !(error instanceof PendingOfflineEvidenceError)
        ) {
          window.alert(
            "Offline data could not be cleared. Keep this device secure and try again before signing out.",
          );
          if (mountedRef.current) cancelSignOut();
          return;
        }
        if (
          !window.confirm(
            confirmedDiscard
              ? "New unsynced or needs-review attendance was saved on this device before sign-out finished. Cancel to sync first. Discard all remaining evidence and sign out? This cannot be undone."
              : "Unsynced or needs-review attendance may remain on this device. Cancel to sync first. Discard this evidence and sign out? This cannot be undone.",
          )
        ) {
          if (mountedRef.current) cancelSignOut();
          return;
        }
        if (!mountedRef.current) return;
        confirmedDiscard = error;
      }
    }

    if (!mountedRef.current) return;
    const logoutForm = logoutFormRef.current;
    if (!logoutForm?.isConnected) {
      cancelSignOut();
      window.alert("Sign out didn’t finish. Please try again.");
      return;
    }

    logoutAdmissionIdRef.current = validAdmissionId;
    logoutArmedRef.current = true;
    try {
      logoutForm.requestSubmit();
    } catch {
      // Handled below when the connected logout form did not accept submission.
    } finally {
      logoutArmedRef.current = false;
    }

    if (!submittedRef.current && mountedRef.current) {
      cancelSignOut();
      window.alert("Sign out didn’t finish. Please try again.");
    }
  }, []);

  const handleLogoutFormSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      if (!logoutArmedRef.current || submittedRef.current || !event.currentTarget.isConnected) {
        event.preventDefault();
        return;
      }
      logoutArmedRef.current = false;
      submittedRef.current = true;
      closeOpenMenus();
    },
    [closeOpenMenus],
  );

  const handleLogoutAction = useCallback(async () => {
    const boundAdmissionId = logoutAdmissionIdRef.current;
    try {
      await (boundAdmissionId !== null ? logout(boundAdmissionId) : logout());
    } catch (error) {
      const digest =
        typeof error === "object" &&
        error !== null &&
        "digest" in error &&
        typeof (error as { digest?: unknown }).digest === "string"
          ? (error as { digest: string }).digest
          : "";
      if (digest.startsWith("NEXT_REDIRECT")) {
        throw error;
      }
      inFlightRef.current = false;
      submittedRef.current = false;
      if (mountedRef.current) {
        setPending(false);
        window.alert("Sign out didn’t finish. Please try again.");
      }
    }
  }, []);

  const contextValue = useMemo(
    () => ({ pending, startSignOut, registerOnSignedOut }),
    [pending, startSignOut, registerOnSignedOut],
  );

  return {
    contextValue,
    logoutFormRef,
    handleLogoutFormSubmit,
    handleLogoutAction,
  };
}

function AdminSignOutProvider({
  children,
  admissionId,
}: {
  children: ReactNode;
  admissionId?: string | null;
}) {
  const { contextValue, logoutFormRef, handleLogoutFormSubmit, handleLogoutAction } =
    useAdminSignOutController(admissionId);
  return (
    <AdminSignOutContext.Provider value={contextValue}>
      {children}
      <form
        ref={logoutFormRef}
        action={handleLogoutAction}
        hidden
        aria-hidden="true"
        data-admin-logout-form=""
        onSubmit={handleLogoutFormSubmit}
      />
    </AdminSignOutContext.Provider>
  );
}

function SignOutForm({
  menuItem = false,
  onSignedOut,
}: {
  menuItem?: boolean;
  onSignedOut?: () => void;
}) {
  const signOut = useContext(AdminSignOutContext);
  const registerOnSignedOut = signOut?.registerOnSignedOut;
  const onSignedOutRef = useRef(onSignedOut);

  useEffect(() => {
    onSignedOutRef.current = onSignedOut;
  }, [onSignedOut]);

  useEffect(() => {
    if (!registerOnSignedOut) return;
    return registerOnSignedOut(() => {
      onSignedOutRef.current?.();
    });
  }, [registerOnSignedOut]);

  const pending = signOut?.pending ?? false;

  return (
    <form
      className={menuItem ? "admin-menu-signout" : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        void signOut?.startSignOut();
      }}
    >
      <button
        type="submit"
        role={menuItem ? "menuitem" : undefined}
        className="admin-menu-item admin-menu-item--signout"
        disabled={pending}
        aria-busy={pending || undefined}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path
            d="M10 4H4v16h6m4-13 5 5-5 5m-5-5h10"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {pending ? "Signing out…" : "Sign out"}
      </button>
    </form>
  );
}

function AccountMenuItems({
  identity,
  testMode,
  isPopoverOpen,
}: {
  identity: AdminIdentity;
  testMode: boolean;
  isPopoverOpen: () => boolean;
}) {
  const close = usePopoverClose();
  const menuRef = useRef<HTMLDivElement>(null);
  const { start, available } = useTour();
  const { resolved, toggle } = usePublicTheme();
  const next = resolved === "dark" ? "light" : "dark";
  const email = identity.email.trim();

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const menu = menuRef.current;
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
      (item) => !item.hasAttribute("disabled") && isMenuItemVisible(item, menu),
    );
    const current = items.indexOf(document.activeElement as HTMLElement);
    const nextIndex = nextMenuIndex(event.key, current, items.length);
    if (nextIndex === null) return;
    event.preventDefault();
    items[nextIndex]?.focus();
  }

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Account"
      className="admin-menu"
      onKeyDown={handleMenuKeyDown}
    >
      {testMode || email ? (
        <div className="admin-menu-status">
          {testMode ? <TestModeRow /> : null}
          {email ? (
            <div role="group" aria-label="Signed in">
              <p className="admin-menu-email">{email}</p>
            </div>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        role="menuitem"
        className="admin-menu-item admin-menu-theme"
        onClick={(event) => {
          toggle(event.currentTarget);
          close();
        }}
      >
        Switch to {next} theme
      </button>
      <GuardedLink role="menuitem" className="admin-menu-item" href="/" onNavigate={close}>
        View public site <span aria-hidden="true">↗</span>
      </GuardedLink>
      {available ? (
        <button
          type="button"
          role="menuitem"
          className="admin-menu-item"
          onClick={() => {
            close();
            start();
          }}
        >
          Take a tour
        </button>
      ) : null}
      <SignOutForm
        menuItem
        onSignedOut={() => {
          if (isPopoverOpen()) close();
        }}
      />
    </div>
  );
}

const subscribeAccountMenuHydration = () => () => undefined;

function AccountMenu({ identity, testMode }: { identity: AdminIdentity; testMode: boolean }) {
  const hydrated = useSyncExternalStore(
    subscribeAccountMenuHydration,
    () => true,
    () => false,
  );
  const popoverDismissedRef = useRef(false);
  const handlePopoverOpenChange = useCallback((open: boolean) => {
    popoverDismissedRef.current = !open;
  }, []);
  const isPopoverOpen = useCallback(() => !popoverDismissedRef.current, []);
  const source = (identity.displayName || identity.email || "?").trim();
  const initial = source.charAt(0).toUpperCase() || "?";
  const who = (identity.displayName || identity.email || "").trim();
  // The visible name collapses on phones, so the button name always carries
  // the identity (and test mode, which is otherwise only in the menu).
  const accountLabel = who
    ? `Account menu for ${who}${testMode ? ", Test mode" : ""}`
    : "Account menu";
  return (
    <Popover
      trigger={
        <button
          className="admin-account-button"
          type="button"
          disabled={!hydrated}
          aria-haspopup="menu"
          data-tour="topbar-help"
          aria-label={accountLabel}
          title={identity.email}
        >
          <span
            className="admin-account-avatar"
            aria-description={testMode ? "Test mode" : undefined}
          >
            <span
              className="admin-account-avatar__initial"
              aria-hidden="true"
              data-initial={initial}
            />
          </span>
          <span className="admin-account-name">{identity.displayName}</span>
          {testMode ? <span className="admin-kit-sr-only">, Test mode</span> : null}
        </button>
      }
      align="end"
      role="menu"
      panelRole="none"
      onOpenChange={handlePopoverOpenChange}
    >
      <AccountMenuItems identity={identity} testMode={testMode} isPopoverOpen={isPopoverOpen} />
    </Popover>
  );
}
function navName(item: NavItem) {
  return item.count
    ? `${item.label} (${item.count} ${item.count === 1 ? "item" : "items"})`
    : item.label;
}

function NavCount({ item }: { item: NavItem }) {
  return item.count ? (
    <span
      className="admin-nav-count"
      aria-hidden="true"
      data-count={item.count > 99 ? "99+" : String(item.count)}
    />
  ) : null;
}

function revealNavItem(nav: HTMLElement, item: Element | null) {
  if (!item || !nav.clientHeight || !nav.clientWidth) return;
  const bounds = nav.getBoundingClientRect();
  const row = item.getBoundingClientRect();
  if (!row.height || !row.width) return;

  // Only the rail moves. Leave a fully visible destination and manual scroll alone.
  const delta =
    row.top < bounds.top
      ? row.top - bounds.top - 4
      : row.bottom > bounds.bottom
        ? row.bottom - bounds.bottom + 4
        : 0;
  if (delta) {
    nav.scrollTop = Math.max(
      0,
      Math.min(nav.scrollTop + delta, nav.scrollHeight - nav.clientHeight),
    );
  }
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  if (active) {
    return (
      <GuardedLink
        href={item.href}
        prefetch={true}
        aria-current="page"
        data-tour="nav-current"
        aria-label={navName(item)}
        title={navName(item)}
        className="admin-nav-item is-active"
      >
        <Icon className="admin-nav-icon" />
        <span className="admin-nav-label">{item.label}</span>
        <NavCount item={item} />
      </GuardedLink>
    );
  }
  return (
    <GuardedLink
      href={item.href}
      prefetch={true}
      aria-label={navName(item)}
      title={navName(item)}
      className="admin-nav-item"
    >
      <Icon className="admin-nav-icon" />
      <span className="admin-nav-label">{item.label}</span>
      <NavCount item={item} />
    </GuardedLink>
  );
}

function ShellBody({
  children,
  identity,
  allowedSections,
  clearanceSetupVisible,
  trashCount,
  termLabel,
  termHref,
  testMode,
  boardTitle,
}: {
  children: ReactNode;
  identity: AdminIdentity;
  allowedSections: AdminSection[];
  clearanceSetupVisible: boolean;
  trashCount?: number;
  termLabel: string;
  termHref?: string;
  testMode: boolean;
  boardTitle?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { title: pageTitle } = useCurrentPageTitle();
  const [moreMenu, setMoreMenu] = useState<{
    path: string;
    includeQuickTabs: boolean;
  } | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const compactMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const dockMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const railExpanded = useSyncExternalStore(subscribeRailPreference, getRailPreference, () => true);
  const moreOpen = moreMenu?.path === pathname;
  // A route may change without a click or popstate. Forget the old sheet before
  // a later visit to the same path can reopen it.
  if (moreMenu && !moreOpen) setMoreMenu(null);
  const groupId = `admin-group-${useId().replaceAll(":", "")}`;
  // A trailing slash is the same route, so "/admin/records/" must still mark
  // Records as the current nav item; the page title already normalises it.
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const current = (href: string) =>
    href === "/admin"
      ? normalizedPath === href
      : normalizedPath.startsWith(`${href}/`) || normalizedPath === href;
  // Lesson 11: the document title names the page in every state, so tabs,
  // history entries and the screen-reader page list stay distinguishable. The
  // label is the one the kit already resolved for the breadcrumb and the brand
  // is the board name the authorized settings store publishes. Without a brand
  // the server-rendered default is left untouched rather than parsed, so the
  // kit never invents or reorders a name it was not given.
  useEffect(() => {
    if (!boardTitle) return;
    // Unknown paths resolve to "Page not found" in fallbackPageTitle, so no
    // Dashboard exception is needed here: only /admin itself is Dashboard.
    const apply = () => {
      const next = `${pageTitle} · ${boardTitle}`;
      if (document.title !== next) document.title = next;
    };
    apply();
    // The head manager may replace the <title> node itself on a client
    // navigation, so the head is watched rather than one captured node. The
    // callback ignores every mutation that is not a <title> write, so the
    // cost is one string compare per head change.
    const observer = new MutationObserver(() => {
      if (!document.querySelector("title")) return;
      apply();
    });
    observer.observe(document.head, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [boardTitle, pageTitle, pathname]);
  const allowed = new Set(allowedSections);
  // Dashboard is the shell landing page: it stays visible even for
  // permission-restricted officers (server-side section enforcement lives in
  // each page/DAL, never in this cosmetic filter). Documented, intentional.
  const visible = (section: NavItem["section"]) => {
    if (section === "approvals" || section === "trash") return identity.isSuperAdmin === true;
    if (section === "clearance") return clearanceSetupVisible;
    if (section === "roster") return identity.isSuperAdmin === true || allowed.has("clearance");
    return section === "dashboard" || allowed.has(section);
  };
  const groups = adminNavGroups
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => visible(item.section))
        .map((item) => (item.section === "trash" ? { ...item, count: trashCount } : item)),
    }))
    .filter((group) => group.items.length > 0);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const revealCurrent = () =>
      revealNavItem(
        nav,
        nav.querySelector(".admin-nav-item:focus") ??
          nav.querySelector('.admin-nav-item[aria-current="page"]'),
      );
    revealCurrent();
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [pathname, railExpanded]);

  const mainColumnRef = useRef<HTMLDivElement>(null);
  const transferSidebarFocus = useCallback((source?: HTMLElement | null) => {
    const sidebar =
      source?.closest<HTMLElement>(".admin-sidebar") ??
      document.querySelector<HTMLElement>(".admin-sidebar");
    if (!sidebar || (source && !sidebar.contains(source))) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (
      source &&
      active !== source &&
      active &&
      active !== document.body &&
      !sidebar.contains(active)
    )
      return;
    const smallViewport = !window.matchMedia("(min-width: 768px)").matches;
    const railToggleHidden =
      active?.matches(".admin-rail-toggle") && !window.matchMedia("(min-width: 1024px)").matches;
    const sidebarHidden = getComputedStyle(sidebar).display === "none";
    const activeHidden = active
      ? active.hidden ||
        getComputedStyle(active).display === "none" ||
        getComputedStyle(active).visibility === "hidden"
      : false;
    if (!smallViewport && !sidebarHidden && !railToggleHidden && !activeHidden) return;
    const column = mainColumnRef.current;
    if (!column) return;
    const candidates = [
      column.querySelector<HTMLElement>('.admin-tabbar [aria-current="page"]'),
      sidebar.querySelector<HTMLElement>('.admin-nav-item[aria-current="page"]'),
      column.querySelector<HTMLButtonElement>(".admin-topbar .admin-account-button:enabled"),
      column.querySelector<HTMLElement>("#admin-page-title"),
    ];
    const target = candidates.find((candidate) => {
      if (!candidate || candidate === active || !candidate.isConnected) return false;
      const style = getComputedStyle(candidate);
      return !candidate.hidden && style.display !== "none" && style.visibility !== "hidden";
    });
    target?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const handleResize = () => {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const sidebar = active?.closest<HTMLElement>(".admin-sidebar");
      if (!active || !sidebar) return;
      requestAnimationFrame(() => {
        if (document.activeElement === active) transferSidebarFocus(active);
      });
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [transferSidebarFocus]);

  const [compactDock, setCompactDock] = useState(false);
  useEffect(() => {
    const column = mainColumnRef.current;
    if (!column) return;
    // ResizeObserver reports layout width in CSS pixels for both page zoom and CSS zoom.
    const observer = new ResizeObserver(([entry]) => {
      const compact = entry.contentRect.width <= 240;
      setCompactDock(compact);
      if (compact) {
        // Once the sheet exposes quick tabs, keep their DOM nodes until it closes.
        // Otherwise widening the viewport can remove a focused link mid-dialog.
        setMoreMenu((menu) =>
          menu && !menu.includeQuickTabs ? { ...menu, includeQuickTabs: true } : menu,
        );
      }
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, []);

  const tabs = mobileTabs.filter((item) => visible(item.section));
  const moreGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !tabs.some((tab) => tab.href === item.href)),
    }))
    .filter((group) => group.items.length > 0);
  const moreItems = moreGroups.flatMap((group) => group.items);
  const moreCurrent = moreItems.some((item) => current(item.href));
  const moreHrefs = moreItems.map((item) => item.href).join(",");
  useEffect(() => {
    if (!window.matchMedia("(max-width: 767.98px)").matches) return;
    const timer = window.setTimeout(() => {
      for (const href of moreHrefs.split(",").filter(Boolean)) router.prefetch(href);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [moreHrefs, router]);
  // An explicitly passed termHref (including undefined = no link) is
  // honoured as-is; the shell never invents a settings link. The layout is
  // the only caller and always passes an explicit value.
  const termLink = termHref;
  const previousPath = useRef<string | null>(null);

  useEffect(() => {
    if (previousPath.current !== null && previousPath.current !== pathname) {
      // The new page may already have moved focus to a field, error or overlay.
      if (
        !document.activeElement?.closest("#admin-content") &&
        !document.querySelector(
          'dialog[open], .adm-dialog[open], .adm-popover__panel:not([inert]):not([aria-hidden="true"])',
        ) &&
        !document.querySelector("[data-admin-error-focus]")
      ) {
        document.getElementById("admin-page-title")?.focus({ preventScroll: true });
      }
    }
    previousPath.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "auto";
    return () => {
      history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    const closeOnHistory = () => setMoreMenu(null);
    window.addEventListener("popstate", closeOnHistory);
    return () => window.removeEventListener("popstate", closeOnHistory);
  }, []);

  const toggleRail = () => updateRailPreference(!railExpanded);

  return (
    <div
      className={`admin-shell${railExpanded ? "" : " is-rail-collapsed"}`}
      data-compact-dock={compactDock || undefined}
      data-zoom-compact={compactDock || undefined}
    >
      <ToastProvider>
        <UnsavedChangesProvider>
          <a className="admin-skip-link" href="#admin-content">
            Skip to main content
          </a>
          <aside className="admin-sidebar" aria-label="Admin navigation">
            <GuardedLink
              href="/admin"
              className="brand"
              aria-label="FTE-SSC Officer workspace dashboard"
            >
              <span className="brand-mark-badge">
                <FteSscMark decorative />
              </span>
              <span className="brand-text">
                <strong>FTE-SSC</strong> <span className="brand-subtitle">Officer workspace</span>
              </span>
            </GuardedLink>
            <nav
              id="admin-nav"
              aria-label="Admin sections"
              className="admin-nav"
              ref={navRef}
              onBlur={(event) => transferSidebarFocus(event.currentTarget)}
              onFocusCapture={(event) =>
                revealNavItem(event.currentTarget, event.target.closest(".admin-nav-item"))
              }
            >
              {groups.map((group) => (
                <div className="admin-nav-group" key={`${groupId}-${group.id}`}>
                  <h2 className="admin-nav-heading">{group.label}</h2>
                  <ul>
                    {group.items.map((item) => (
                      <li key={item.href}>
                        <NavLink item={item} active={current(item.href)} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
            <GuardedLink
              href="/"
              className="admin-sidebar-public-link"
              onBlur={(event) => {
                // The responsive rail hides this link; only recover focus if it fell to the page.
                if (
                  event.relatedTarget ||
                  !document.hasFocus() ||
                  document.activeElement !== document.body ||
                  window.location.pathname.replace(/\/+$/, "") !== normalizedPath ||
                  window.matchMedia("(min-width: 1024px)").matches ||
                  getComputedStyle(event.currentTarget).display !== "none" ||
                  document.querySelector("dialog[open], .adm-dialog[open], .adm-popover__panel")
                ) {
                  return;
                }
                const column = mainColumnRef.current;
                if (!column) return;
                const account = column.querySelector<HTMLButtonElement>(
                  ".admin-topbar .admin-account-button:enabled",
                );
                const heading = column.querySelector<HTMLElement>("#admin-page-title");
                const fallback = [account, heading].find(
                  (target) => target && isMenuItemVisible(target, column),
                );
                fallback?.focus({ preventScroll: true });
              }}
            >
              View public site <ArrowIcon className="admin-sidebar-public-link__icon" />
            </GuardedLink>
            <button
              type="button"
              className="admin-rail-toggle"
              aria-expanded={railExpanded}
              aria-controls="admin-nav"
              aria-label={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              title={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              onBlur={(event) => transferSidebarFocus(event.currentTarget)}
              onClick={toggleRail}
            >
              <span className="admin-nav-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  {railExpanded ? (
                    <path d="M15 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
                  ) : (
                    <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  )}
                </svg>
              </span>
              <span className="admin-rail-toggle__label">
                {railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              </span>
            </button>
          </aside>

          <div className="admin-main-column" ref={mainColumnRef}>
            <TourProvider key={pathname}>
              <header className="admin-topbar">
                <div className="admin-topbar-location">
                  <TopBarTitle />
                </div>
                <div className="admin-topbar-actions">
                  {termLink ? (
                    <GuardedLink
                      className="admin-term-chip"
                      href={termLink}
                      title="Change or add a term"
                      aria-label={`Term ${termLabel}, change or add a term`}
                    >
                      <CalendarIcon className="admin-term-chip__icon" />
                      <TermLabel value={termLabel} />
                    </GuardedLink>
                  ) : (
                    <span className="admin-term-chip" title={termLabel}>
                      <CalendarIcon className="admin-term-chip__icon" />
                      <TermLabel value={termLabel} />
                    </span>
                  )}
                  <ThemeButton />
                  <AccountMenu identity={identity} testMode={testMode} />
                  <button
                    type="button"
                    ref={compactMenuTriggerRef}
                    className="admin-topbar-menu"
                    aria-haspopup="dialog"
                    aria-expanded={moreOpen}
                    onClick={(event) => {
                      moreTriggerRef.current = event.currentTarget;
                      setMoreMenu({ path: pathname, includeQuickTabs: compactDock });
                    }}
                  >
                    Menu
                  </button>
                </div>
              </header>

              <main
                id="admin-content"
                className="admin-content"
                tabIndex={-1}
                aria-labelledby="admin-page-title"
              >
                {children}
              </main>

              <nav className="admin-tabbar" aria-label="Admin mobile navigation">
                {tabs.map((item) => {
                  const Icon = item.icon;
                  const isCurrent = current(item.href);
                  return (
                    <GuardedLink
                      key={item.href}
                      href={item.href}
                      prefetch={true}
                      aria-current={isCurrent ? "page" : undefined}
                      aria-label={item.label}
                      title={item.label}
                      className={`admin-tabbar-item${isCurrent ? " is-active" : ""}`}
                      {...(isCurrent ? { "data-tour": "nav-current" } : {})}
                    >
                      <Icon className="admin-nav-icon" />
                      <span className="admin-dock-label">{item.label}</span>
                    </GuardedLink>
                  );
                })}
                <button
                  type="button"
                  ref={dockMenuTriggerRef}
                  className={`admin-tabbar-item${moreCurrent ? " is-active" : ""}`}
                  aria-haspopup="dialog"
                  aria-expanded={moreOpen}
                  aria-current={moreCurrent ? "true" : undefined}
                  aria-label="More"
                  title="More"
                  onClick={(event) => {
                    moreTriggerRef.current = event.currentTarget;
                    setMoreMenu({ path: pathname, includeQuickTabs: compactDock });
                  }}
                >
                  <MoreIcon className="admin-nav-icon" />
                  <span className="admin-dock-label">More</span>
                </button>
              </nav>

              <Sheet
                open={moreOpen}
                onOpenChange={(open) => {
                  if (!open) setMoreMenu(null);
                }}
                title="More"
                variant="menu"
                returnFocus={() =>
                  [
                    moreTriggerRef.current,
                    compactMenuTriggerRef.current,
                    dockMenuTriggerRef.current,
                    navRef.current?.querySelector<HTMLElement>('[aria-current="page"]'),
                  ].find((button) => button?.getClientRects().length)
                }
              >
                <nav aria-label="More navigation">
                  {(moreMenu?.includeQuickTabs ? groups : moreGroups).map((group) => {
                    const labelId = `${groupId}-more-${group.id}`;
                    return (
                      <div key={group.id} className="admin-more-group">
                        <h3 id={labelId} className="admin-more-group-label">
                          {group.label}
                        </h3>
                        <ul className="admin-more-list" role="list" aria-labelledby={labelId}>
                          {group.items.map((item) => {
                            const Icon = item.icon;
                            const isCurrent = current(item.href);
                            return (
                              <li key={item.href}>
                                <GuardedLink
                                  href={item.href}
                                  prefetch={true}
                                  aria-current={isCurrent ? "page" : undefined}
                                  onNavigationAccepted={() => setMoreMenu(null)}
                                  aria-label={item.count ? navName(item) : undefined}
                                >
                                  <Icon className="admin-nav-icon" />
                                  {item.label}
                                  <NavCount item={item} />
                                  {isCurrent && <CheckIcon className="admin-more-current" />}
                                </GuardedLink>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                  <div className="admin-more-group">
                    <h3 id={`${groupId}-more-account`} className="admin-more-group-label">
                      Account
                    </h3>
                    <ul
                      className="admin-more-list"
                      role="list"
                      aria-labelledby={`${groupId}-more-account`}
                    >
                      <li>
                        <GuardedLink href="/" onNavigationAccepted={() => setMoreMenu(null)}>
                          <span className="admin-nav-icon" aria-hidden="true">
                            ↗
                          </span>
                          View public site
                        </GuardedLink>
                      </li>
                      <li>
                        <SignOutForm onSignedOut={() => setMoreMenu(null)} />
                      </li>
                    </ul>
                  </div>
                </nav>
              </Sheet>
            </TourProvider>
          </div>
        </UnsavedChangesProvider>
      </ToastProvider>
    </div>
  );
}

export function AdminShell(props: AdminShellProps) {
  const identity: AdminIdentity =
    typeof props.identity === "string"
      ? { displayName: props.identity, email: props.identity }
      : props.identity;
  const allowedSections = props.allowedSections ?? [...ALL_ADMIN_SECTIONS];
  const termLabel = props.termLabel ?? props.period ?? "";
  const testMode = props.testMode ?? props.preview ?? false;
  const signOutKey =
    props.admissionId === undefined
      ? "unset"
      : props.admissionId === null
        ? "missing"
        : `id:${props.admissionId}`;
  return (
    <SamplePreviewProvider>
      <SharedToastProvider>
        <PageTitleProvider>
          <AdminIdentityProvider key={identity.accountId ?? "unknown"} identity={identity}>
            <AdminSignOutProvider key={signOutKey} admissionId={props.admissionId}>
              <ShellBody
                identity={identity}
                allowedSections={allowedSections}
                clearanceSetupVisible={props.clearanceSetupVisible === true}
                trashCount={props.trashCount}
                termLabel={termLabel}
                termHref={props.termHref}
                testMode={testMode}
                boardTitle={props.boardTitle}
              >
                {props.children}
              </ShellBody>
            </AdminSignOutProvider>
          </AdminIdentityProvider>
        </PageTitleProvider>
      </SharedToastProvider>
    </SamplePreviewProvider>
  );
}
