import { act, createElement, type AnchorHTMLAttributes, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminEvent } from "@/domain/events";
import type { AdminTerm } from "@/domain/terms";
import { attendanceNotice } from "./fixtures/attendance-privacy";

const jsdomModule = process.env.FTE_JSDOM_MODULE;

const routerPush = vi.fn();
const routerReplace = vi.fn();
const routerRefresh = vi.fn();

function MockLink({
  href,
  onClick,
  onNavigate: _onNavigate,
  prefetch: _prefetch,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  prefetch?: boolean;
  onNavigate?: (e: { preventDefault(): void }) => void;
}) {
  void _onNavigate;
  void _prefetch;
  return createElement("a", { href, onClick, ...rest }, children);
}

vi.mock("server-only", () => ({}));
vi.mock("next/link", () => ({ default: MockLink }));
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => createElement("img", props),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPush,
    replace: routerReplace,
    refresh: routerRefresh,
  }),
  usePathname: () => "/admin/events/EVT-DRAFT-1/edit",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/server/admin/actions/events", () => ({
  createEventAction: vi.fn(),
  updateEventAction: vi.fn(),
  setEventPublishedAction: vi.fn(),
  loadEventAction: vi.fn(),
}));
vi.mock("@/server/admin/actions/history", () => ({
  loadEntityHistoryPageAction: vi
    .fn()
    .mockResolvedValue({ ok: true, data: { items: [], nextCursor: null } }),
}));
vi.mock("@/components/admin/ui/permanent-delete-button", () => ({
  PermanentDeleteButton: () => createElement("button", { type: "button" }, "Delete"),
}));

const term: AdminTerm = {
  id: "TERM-2026-2027-FIRST",
  academicYear: "2026-2027",
  semester: "First Semester",
  startsOn: "2026-08-01",
  endsOn: "2026-12-19",
  openingCents: 0,
  isCurrent: true,
  isPublished: true,
  publicationStatus: "published",
};

const draftEvent: AdminEvent = {
  id: "EVT-DRAFT-1",
  termId: term.id,
  slug: "synthetic-officer02-draft",
  title: "Synthetic Officer02 Draft",
  date: "2026-10-04",
  location: "FTE Hall",
  summary: "Saved summary.",
  cover: "",
  imageDescription: "",
  article: [],
  images: [],
  published: false,
  updatedAt: "2026-10-04T00:00:00.000Z",
};

const describeMounted = jsdomModule ? describe : describe.skip;

describeMounted(
  "Officer02 mounted regressions (dirty Events section jump + draft Attendance)",
  () => {
    let dom: {
      window: Window &
        typeof globalThis & {
          HTMLElement: typeof HTMLElement;
          HTMLInputElement: typeof HTMLInputElement;
          HTMLTextAreaElement: typeof HTMLTextAreaElement;
          HTMLButtonElement: typeof HTMLButtonElement;
          HTMLDialogElement?: typeof HTMLDialogElement;
        };
    };
    let container: HTMLDivElement;
    let root: Root | null = null;
    let createRoot: typeof import("react-dom/client").createRoot;
    let UnsavedChangesProvider: (props: { children: ReactNode }) => ReactNode;
    let ToastProvider: (props: { children: ReactNode }) => ReactNode;
    let EventEditorClient: typeof import("@/components/admin/events/event-editor-client").EventEditorClient;
    let EventAttendanceAdmin: typeof import("@/components/admin/event-attendance/event-attendance-admin").EventAttendanceAdmin;

    beforeAll(async () => {
      const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
        JSDOM: new (html: string, options: { url: string }) => typeof dom;
      };
      dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "https://synthetic.invalid/admin/events/EVT-DRAFT-1/edit",
      });
      for (const key of [
        "window",
        "document",
        "navigator",
        "HTMLElement",
        "HTMLFormElement",
        "HTMLInputElement",
        "HTMLTextAreaElement",
        "HTMLButtonElement",
        "Element",
        "Node",
        "Event",
        "PopStateEvent",
        "MouseEvent",
        "KeyboardEvent",
        "FormData",
        "sessionStorage",
      ] as const) {
        vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
      }
      vi.stubGlobal("self", dom.window);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      dom.window.matchMedia = vi.fn().mockReturnValue({
        matches: true,
        media: "",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      });
      dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
      dom.window.scrollBy = vi.fn();
      dom.window.requestAnimationFrame = vi.fn(() => 1);
      dom.window.cancelAnimationFrame = vi.fn();
      vi.stubGlobal("requestAnimationFrame", dom.window.requestAnimationFrame);
      vi.stubGlobal("cancelAnimationFrame", dom.window.cancelAnimationFrame);
      if (dom.window.HTMLDialogElement) {
        dom.window.HTMLDialogElement.prototype.showModal = function showModal() {
          this.setAttribute("open", "");
        };
        dom.window.HTMLDialogElement.prototype.close = function close() {
          this.removeAttribute("open");
        };
      }

      ({ createRoot } = await import("react-dom/client"));
      ({ UnsavedChangesProvider } = await import("@/components/admin/ui/guarded-link"));
      ({ ToastProvider } = await import("@/components/admin/ui/toast"));
      ({ EventEditorClient } = await import("@/components/admin/events/event-editor-client"));
      ({ EventAttendanceAdmin } = await import(
        "@/components/admin/event-attendance/event-attendance-admin"
      ));
    });

    beforeEach(() => {
      vi.clearAllMocks();
      dom.window.history.replaceState(
        { key: "evt-1" },
        "",
        "https://synthetic.invalid/admin/events/EVT-DRAFT-1/edit",
      );
      container = dom.window.document.createElement("div");
      dom.window.document.body.appendChild(container);
      root = createRoot(container);
    });

    afterEach(async () => {
      if (root) {
        await act(async () => {
          root?.unmount();
        });
        root = null;
      }
      container.remove();
    });

    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it("preserves dirty section-jump hash across Back/Stay and uses history.back() on Leave", async () => {
      const goSpy = vi.spyOn(dom.window.history, "go").mockImplementation((delta?: number) => {
        if (delta === 1) {
          dom.window.history.replaceState(
            { key: "evt-1" },
            "",
            "https://synthetic.invalid/admin/events/EVT-DRAFT-1/edit#evt-section-story",
          );
          dom.window.dispatchEvent(
            new dom.window.PopStateEvent("popstate", { state: { key: "evt-1" } }),
          );
        }
      });
      const backSpy = vi.spyOn(dom.window.history, "back").mockImplementation(() => undefined);

      try {
        await act(async () => {
          root!.render(
            createElement(
              ToastProvider,
              null,
              createElement(
                UnsavedChangesProvider,
                null,
                createElement(EventEditorClient, {
                  event: draftEvent,
                  terms: [term],
                  currentTermId: term.id,
                  allowCorrections: true,
                }),
              ),
            ),
          );
        });

        const summary = container.querySelector<HTMLTextAreaElement>("#evt-summary")!;
        expect(summary).toBeTruthy();

        // Dirty Summary
        await act(async () => {
          const setter = Object.getOwnPropertyDescriptor(
            dom.window.HTMLTextAreaElement.prototype,
            "value",
          )?.set;
          setter?.call(summary, "Unsaved summary before section jump.");
          summary.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        expect(summary.value).toBe("Unsaved summary before section jump.");

        // Click in-page section jump (#evt-section-story) while dirty
        const storyLink = container.querySelector<HTMLAnchorElement>(
          '.project-editor-sidebar nav ul a[href="#evt-section-story"]',
        )!;
        expect(storyLink).toBeTruthy();
        await act(async () => {
          storyLink.click();
        });
        expect(dom.window.location.hash).toBe("#evt-section-story");

        // Simulate browser Back to /admin/events
        await act(async () => {
          dom.window.history.replaceState(
            { key: "list-0" },
            "",
            "https://synthetic.invalid/admin/events",
          );
          dom.window.dispatchEvent(
            new dom.window.PopStateEvent("popstate", { state: { key: "list-0" } }),
          );
        });

        // Restoration succeeded synchronously via go(1): no failure alert, Stay preserves hash and draft
        expect(goSpy).toHaveBeenCalledWith(1);
        expect(dom.window.document.body.textContent).toContain("Leave without saving?");
        expect(dom.window.document.body.textContent).not.toContain(
          "Browser history could not return to this form",
        );
        expect(dom.window.location.hash).toBe("#evt-section-story");

        const stayBtn = [...dom.window.document.querySelectorAll("button")].find(
          (b) => b.textContent?.trim() === "Stay",
        )!;
        await act(async () => {
          stayBtn.click();
        });
        expect(dom.window.location.hash).toBe("#evt-section-story");
        expect(summary.value).toBe("Unsaved summary before section jump.");

        // Second Back -> Leave uses window.history.back() (not router.push) so Forward stays intact
        await act(async () => {
          dom.window.history.replaceState(
            { key: "list-0" },
            "",
            "https://synthetic.invalid/admin/events",
          );
          dom.window.dispatchEvent(
            new dom.window.PopStateEvent("popstate", { state: { key: "list-0" } }),
          );
        });
        const leaveBtn = [...dom.window.document.querySelectorAll("button")].find(
          (b) => b.textContent?.trim() === "Leave",
        )!;
        expect(leaveBtn.disabled).toBe(false);
        await act(async () => {
          leaveBtn.click();
        });
        expect(backSpy).toHaveBeenCalledTimes(1);
        expect(routerPush).not.toHaveBeenCalled();
      } finally {
        goSpy.mockRestore();
        backSpy.mockRestore();
      }
    });

    it("renders draft attendance without dangling separator and returns to list on back link click", async () => {
      const draftAttendance = {
        id: "att-1",
        code: "c".repeat(32),
        title: "Draft Without Venue",
        date: "2026-10-24",
        venue: "",
        description: "",
        status: "draft",
        fields: ["name"],
        sessions: [
          {
            id: "sess-1",
            title: "AM In",
            opensAt: "2026-10-24T00:00:00Z",
            closesAt: "2026-10-24T01:00:00Z",
          },
        ],
        roster: [],
        requiredAttendees: { mode: "all" },
        revision: 1,
      };
      const fetchMock = vi.fn(async (url: string) => {
        const payload = url.includes("code=")
          ? {
              event: draftAttendance,
              records: [],
              excuses: [],
              pins: [],
              serverNow: Date.parse("2026-10-24T00:30:00Z"),
            }
          : { events: [draftAttendance] };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      });
      vi.stubGlobal("fetch", fetchMock);

      await act(async () => {
        root!.render(
          createElement(EventAttendanceAdmin, {
            publicEvents: [],
            defaultPrivacyNotice: attendanceNotice,
          }),
        );
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      const openBtn = [...container.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Draft Without Venue",
      )!;
      expect(openBtn).toBeTruthy();

      await act(async () => {
        openBtn.click();
        await Promise.resolve();
        await Promise.resolve();
      });

      const desc = container.querySelector(
        ".admin-kit-card__description, .admin-ui-card__description",
      );
      expect(desc?.textContent?.trim()).toBe("24 Oct 2026");
      expect(desc?.textContent?.trim()).not.toMatch(/·\s*$/);

      const backLink = [...container.querySelectorAll("a")].find(
        (a) => a.textContent?.trim() === "← All attendance events",
      )!;
      expect(backLink).toBeTruthy();

      await act(async () => {
        backLink.click();
        await Promise.resolve();
      });

      expect(
        [...container.querySelectorAll("button")].some(
          (b) => b.textContent?.trim() === "Draft Without Venue",
        ),
      ).toBe(true);
    });
  },
);
