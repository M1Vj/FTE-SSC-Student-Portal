import {
  act,
  createElement,
  useEffect,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorSource } from "@/components/admin/projects/project-editor-helpers";
import type { AdminEvent } from "@/domain/events";
import type { AdminTerm } from "@/domain/terms";

const jsdomModule = process.env.FTE_JSDOM_MODULE;

const routerPush = vi.fn();
const routerReplace = vi.fn();
const routerRefresh = vi.fn();
const setEventPublishedActionMock = vi.fn();
const loadEventActionMock = vi.fn();
let mockedPathname = "/admin/projects/synthetic-section-project/edit";

const PROJECT_LIST = "/admin/projects";
const PROJECT_EDIT = "/admin/projects/synthetic-section-project/edit";
const EVENT_LIST = "/admin/events";
const EVENT_EDIT = "/admin/events/EVT-SECTION-1/edit";
const urlFor = (path: string) => `https://synthetic.invalid${path}`;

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
  useRouter: () => ({ push: routerPush, replace: routerReplace, refresh: routerRefresh }),
  usePathname: () => mockedPathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/ui/admin-identity", () => ({
  useAdminIdentity: () => ({ isSuperAdmin: true }),
}));
vi.mock("@/server/admin/actions/projects", () => ({ updateProjectAction: vi.fn() }));
vi.mock("@/server/admin/actions/corrections", () => ({ correctEntityAction: vi.fn() }));
vi.mock("@/server/admin/actions/events", () => ({
  createEventAction: vi.fn(),
  updateEventAction: vi.fn(),
  setEventPublishedAction: (...args: unknown[]) => setEventPublishedActionMock(...args),
  loadEventAction: (...args: unknown[]) => loadEventActionMock(...args),
}));
vi.mock("@/server/admin/actions/history", () => ({
  loadEntityHistoryAction: vi.fn().mockResolvedValue({ ok: true, data: [] }),
  loadEntityHistoryPageAction: vi
    .fn()
    .mockResolvedValue({ ok: true, data: { events: [], hasOlder: false, cursor: null } }),
}));
vi.mock("@/components/admin/ui/permanent-delete-button", () => ({
  PermanentDeleteButton: () => createElement("button", { type: "button" }, "Delete"),
}));
vi.mock("@/components/admin/shared/document-list", () => ({
  DocumentList: ({ id }: { id?: string }) =>
    createElement("section", { id: id ?? "section-documents", tabIndex: -1 }),
}));

const projectHeading = {
  id: "PROJ-SECTION-1",
  slug: "synthetic-section-project",
  name: "Synthetic Section Project",
  status: "Proposed" as const,
  published: false,
  version: "2026-12-16T00:00:00.000Z#1",
};

const projectSource: EditorSource = {
  name: "Synthetic Section Project",
  slug: "synthetic-section-project",
  status: "Proposed",
  summary: "Original saved project summary.",
  detailsPublic: false,
  cardMetaPublic: false,
  description: "",
  objectives: [],
  owner: "",
  budgetPlannedCents: null,
  budgetSpentCents: null,
  linkedReceipts: [],
  timeline: "",
  sdgsText: "",
  milestones: [],
  currentStatus: "",
  publicSections: null,
  photos: [],
  documents: [],
};

const eventTerm: AdminTerm = {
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
  id: "EVT-SECTION-1",
  termId: eventTerm.id,
  slug: "synthetic-section-event",
  title: "Synthetic Section Event",
  date: "2026-10-04",
  location: "FTE Hall",
  summary: "Original saved event summary.",
  cover: "",
  imageDescription: "",
  article: [],
  images: [],
  published: false,
  updatedAt: "2026-12-16T00:00:00.000Z",
};

const describeMounted = jsdomModule ? describe : describe.skip;

type GuardedLinkModule = typeof import("@/components/admin/ui/guarded-link");
type ProjectEditorModule = typeof import("@/components/admin/projects/project-editor-client");
type EventEditorModule = typeof import("@/components/admin/events/event-editor-client");

describeMounted("Shared editor section replaceState history guard and Stay focus", () => {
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
  let UnsavedChangesProvider: GuardedLinkModule["UnsavedChangesProvider"];
  let useUnsavedChangesGuard: GuardedLinkModule["useUnsavedChangesGuard"];
  let syncUnsavedChangesSectionHistory: GuardedLinkModule["syncUnsavedChangesSectionHistory"];
  let ToastProvider: (props: { children: ReactNode }) => ReactNode;
  let ProjectEditorClient: ProjectEditorModule["ProjectEditorClient"];
  let EventEditorClient: EventEditorModule["EventEditorClient"];

  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><html><body></body></html>", { url: urlFor(PROJECT_EDIT) });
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
      "getComputedStyle",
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
    dom.window.HTMLElement.prototype.getClientRects = function getClientRects(this: HTMLElement) {
      if (this.closest("[hidden]")) return [] as unknown as DOMRectList;
      return [
        { top: 0, left: 0, right: 80, bottom: 32, width: 80, height: 32, x: 0, y: 0 },
      ] as unknown as DOMRectList;
    };
    // JSDOM 26.1.0 derives hasFocus() from _lastFocusedElement, which blur() clears.
    dom.window.document.hasFocus = () => true;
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
    ({ UnsavedChangesProvider, useUnsavedChangesGuard, syncUnsavedChangesSectionHistory } =
      await import("@/components/admin/ui/guarded-link"));
    ({ ToastProvider } = await import("@/components/admin/ui/toast"));
    ({ ProjectEditorClient } = await import("@/components/admin/projects/project-editor-client"));
    ({ EventEditorClient } = await import("@/components/admin/events/event-editor-client"));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    vi.useRealTimers();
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

  function installHistoryStack(
    listUrl: string,
    editUrl: string,
    editKey: string,
    options: { asyncRestore?: boolean; clearFocusOnRestore?: boolean } = {},
  ) {
    const nativeReplace = dom.window.history.replaceState.bind(dom.window.history);
    const entries: { href: string; state: unknown }[] = [
      { href: listUrl, state: { key: "list-0" } },
      { href: editUrl, state: { key: editKey } },
    ];
    let index = 1;
    let clearFocus = options.clearFocusOnRestore ?? false;
    nativeReplace(entries[index]!.state, "", entries[index]!.href);
    const pendingRestores: Array<() => void> = [];

    const replaceSpy = vi
      .spyOn(dom.window.history, "replaceState")
      .mockImplementation((state: unknown, unused: string, url?: string | URL | null) => {
        nativeReplace(state, unused, url);
        entries[index] = { href: dom.window.location.href, state };
      });
    const runDelta = (delta: number, isRestore: boolean) => {
      const next = index + delta;
      if (next < 0 || next >= entries.length) return;
      index = next;
      const target = entries[index]!;
      nativeReplace(target.state, "", target.href);
      if (isRestore && clearFocus && delta > 0 && target.href.includes("#")) {
        const active = dom.window.document.activeElement;
        if (active instanceof dom.window.HTMLElement) active.blur();
      }
      dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate", { state: target.state }));
    };
    const goSpy = vi.spyOn(dom.window.history, "go").mockImplementation((delta?: number) => {
      const step = delta ?? 0;
      if (options.asyncRestore && step > 0) {
        pendingRestores.push(() => runDelta(step, true));
        return;
      }
      runDelta(step, step > 0);
    });
    const backSpy = vi.spyOn(dom.window.history, "back").mockImplementation(() => {
      runDelta(-1, false);
    });
    const forwardSpy = vi.spyOn(dom.window.history, "forward").mockImplementation(() => {
      runDelta(1, false);
    });

    return {
      goSpy,
      backSpy,
      setClearFocus(next: boolean) {
        clearFocus = next;
      },
      async flushPendingRestores() {
        while (pendingRestores.length > 0) {
          const nextRun = pendingRestores.shift()!;
          await act(async () => {
            nextRun();
            await Promise.resolve();
          });
        }
      },
      restore() {
        replaceSpy.mockRestore();
        goSpy.mockRestore();
        backSpy.mockRestore();
        forwardSpy.mockRestore();
      },
    };
  }

  function RouteShell({ editPath, children }: { editPath: string; children?: ReactNode }) {
    const [onEditor, setOnEditor] = useState(true);
    useEffect(() => {
      const syncRoute = () => setOnEditor(dom.window.location.pathname === editPath);
      dom.window.addEventListener("popstate", syncRoute);
      return () => dom.window.removeEventListener("popstate", syncRoute);
    }, [editPath]);
    return onEditor ? children : createElement("main", { id: "editor-list-view" }, "List");
  }

  async function mountWithProviders(editPath: string, child: ReactNode) {
    mockedPathname = editPath;
    await act(async () => {
      root!.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            UnsavedChangesProvider,
            null,
            createElement(RouteShell, { editPath }, child),
          ),
        ),
      );
    });
  }

  async function dirtyTextarea(selector: string, value: string) {
    const textarea = container.querySelector<HTMLTextAreaElement>(selector)!;
    expect(textarea).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        dom.window.HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      setter?.call(textarea, value);
      textarea.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    return textarea;
  }

  function findDialogButton(label: string) {
    const button = [...dom.window.document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    expect(button).toBeTruthy();
    return button!;
  }

  async function clickDialogButtonAndFlush(label: string) {
    await act(async () => {
      findDialogButton(label).click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  async function runDirtyJumpCycle({
    listPath,
    editPath,
    editKey,
    element,
    summarySelector,
    savedSummary,
    dirtySummary,
    cleanJumpSelector,
    cleanHash,
    firstJumpSelector,
    firstHash,
    secondJumpSelector,
    secondHash,
  }: {
    listPath: string;
    editPath: string;
    editKey: string;
    element: ReactNode;
    summarySelector: string;
    savedSummary: string;
    dirtySummary: string;
    cleanJumpSelector?: string;
    cleanHash?: string;
    firstJumpSelector: string;
    firstHash: string;
    secondJumpSelector: string;
    secondHash: string;
  }) {
    const stack = installHistoryStack(urlFor(listPath), urlFor(editPath), editKey, {
      asyncRestore: true,
      clearFocusOnRestore: true,
    });
    try {
      await mountWithProviders(editPath, element);
      if (cleanJumpSelector && cleanHash) {
        await act(async () => {
          container.querySelector<HTMLAnchorElement>(cleanJumpSelector)!.click();
        });
        expect(dom.window.location.hash).toBe(cleanHash);
      }

      const summary = await dirtyTextarea(summarySelector, dirtySummary);
      await act(async () => {
        container.querySelector<HTMLAnchorElement>(firstJumpSelector)!.click();
      });
      expect(dom.window.location.hash).toBe(firstHash);

      await act(async () => {
        dom.window.history.go(-1);
      });
      expect(stack.goSpy).toHaveBeenCalledWith(1);
      expect(findDialogButton("Leave").disabled).toBe(true);
      await stack.flushPendingRestores();
      expect(dom.window.document.body.textContent).not.toContain(
        "Browser history could not return to this form",
      );
      expect(dom.window.location.hash).toBe(firstHash);
      expect(findDialogButton("Leave").disabled).toBe(false);
      expect(dom.window.document.activeElement).toBe(findDialogButton("Stay"));

      await clickDialogButtonAndFlush("Stay");
      expect(dom.window.location.hash).toBe(firstHash);
      expect(summary.value).toBe(dirtySummary);

      await act(async () => {
        container.querySelector<HTMLAnchorElement>(secondJumpSelector)!.click();
      });
      expect(dom.window.location.hash).toBe(secondHash);

      await act(async () => {
        dom.window.history.go(-1);
      });
      await stack.flushPendingRestores();
      expect(dom.window.document.body.textContent).not.toContain(
        "Browser history could not return to this form",
      );
      await clickDialogButtonAndFlush("Leave");
      expect(stack.backSpy).toHaveBeenCalledTimes(1);
      expect(routerPush).not.toHaveBeenCalled();
      expect(dom.window.location.pathname).toBe(listPath);

      await act(async () => {
        dom.window.history.forward();
      });
      expect(dom.window.location.href).toBe(`${urlFor(editPath)}${secondHash}`);
      expect(container.querySelector<HTMLTextAreaElement>(summarySelector)?.value).toBe(
        savedSummary,
      );
      expect(dom.window.document.querySelector("dialog[open]")).toBeNull();
    } finally {
      stack.restore();
    }
  }

  it("preserves dirty Project desktop and mobile jumps across Back, Leave, Forward", async () => {
    await runDirtyJumpCycle({
      listPath: PROJECT_LIST,
      editPath: PROJECT_EDIT,
      editKey: "proj-1",
      element: createElement(ProjectEditorClient, {
        project: projectHeading,
        source: projectSource,
        committees: [],
        expenses: [],
        records: [],
        coverSrc: "",
        allowCorrections: true,
      }),
      summarySelector: "#edit-summary",
      savedSummary: projectSource.summary,
      dirtySummary: "Unsaved project summary.",
      cleanJumpSelector: '.project-editor-sidebar nav ul a[href="#section-budget"]',
      cleanHash: "#section-budget",
      firstJumpSelector: '.project-editor-sidebar nav ul a[href="#section-timeline"]',
      firstHash: "#section-timeline",
      secondJumpSelector:
        '.project-editor-sidebar details.adm-editor-section-picker a[href="#section-budget"]',
      secondHash: "#section-budget",
    });
  });

  it("preserves dirty Event section jumps alongside a concurrent dirty guard", async () => {
    function SiblingDirtyGuard() {
      useUnsavedChangesGuard(true);
      return null;
    }

    await runDirtyJumpCycle({
      listPath: EVENT_LIST,
      editPath: EVENT_EDIT,
      editKey: "evt-1",
      element: createElement(
        "div",
        null,
        createElement(SiblingDirtyGuard),
        createElement(EventEditorClient, {
          event: draftEvent,
          terms: [eventTerm],
          currentTermId: eventTerm.id,
          allowCorrections: true,
        }),
      ),
      summarySelector: "#evt-summary",
      savedSummary: draftEvent.summary,
      dirtySummary: "Unsaved event summary.",
      firstJumpSelector:
        '.project-editor-sidebar details.adm-editor-section-picker a[href="#evt-section-story"]',
      firstHash: "#evt-section-story",
      secondJumpSelector: '.project-editor-sidebar nav ul a[href="#evt-section-publish"]',
      secondHash: "#evt-section-publish",
    });
  });

  it("keeps clean history unintercepted and preserves strict mismatch checks", async () => {
    function DirtyChild({ dirty }: { dirty: boolean }) {
      useUnsavedChangesGuard(dirty);
      return createElement("div", null, "Editor");
    }

    const editUrl = urlFor(PROJECT_EDIT);
    const validHref = `${editUrl}#section-timeline`;
    const validState = { key: "strict-1" };
    const stack = installHistoryStack(urlFor(PROJECT_LIST), validHref, "strict-1");
    try {
      await mountWithProviders(PROJECT_EDIT, createElement(DirtyChild, { dirty: false }));
      const popSeen = vi.fn();
      dom.window.addEventListener("popstate", popSeen);
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate", { state: validState }));
      });
      dom.window.removeEventListener("popstate", popSeen);
      expect(popSeen).toHaveBeenCalledTimes(1);
      expect(stack.goSpy).not.toHaveBeenCalled();

      await mountWithProviders(PROJECT_EDIT, createElement(DirtyChild, { dirty: true }));
      const rejectedUpdates: Array<[unknown, string, unknown, string]> = [
        [validState, `${editUrl}?tab=2#section-budget`, validState, "#section-budget"],
        [validState, `${urlFor("/admin/other")}#section-budget`, validState, "#section-budget"],
        [{ key: "other-key" }, `${editUrl}#section-budget`, validState, "#section-budget"],
        [null, `${editUrl}#section-budget`, null, "#section-budget"],
        [validState, `${editUrl}#`, validState, "#"],
      ];
      for (const [nextState, nextUrl, prevState, hash] of rejectedUpdates) {
        dom.window.history.replaceState(nextState, "", nextUrl);
        syncUnsavedChangesSectionHistory({
          previousHref: validHref,
          previousState: prevState,
          hash,
        });
      }

      dom.window.history.replaceState(validState, "", `${editUrl}#unnotified-section`);
      vi.useFakeTimers();
      await act(async () => {
        dom.window.history.go(-1);
      });
      expect(findDialogButton("Leave").disabled).toBe(true);
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(dom.window.document.body.textContent).toContain(
        "Browser history could not return to this form",
      );
      expect(dom.window.location.href).toBe(validHref);
      expect(findDialogButton("Leave").disabled).toBe(false);

      dom.window.history.replaceState(validState, "", `${editUrl}#section-budget`);
      syncUnsavedChangesSectionHistory({
        previousHref: validHref,
        previousState: validState,
        hash: "#section-budget",
      });
      vi.useRealTimers();
      await clickDialogButtonAndFlush("Stay");
      dom.window.history.replaceState(validState, "", validHref);
      await act(async () => {
        dom.window.history.go(-1);
      });
      expect(dom.window.document.body.textContent).not.toContain(
        "Browser history could not return to this form",
      );
      expect(dom.window.location.href).toBe(validHref);
    } finally {
      vi.useRealTimers();
      stack.restore();
    }
  });

  it("narrowly restores lost Stay focus without stealing focus from dialog controls", async () => {
    function DirtyChild() {
      useUnsavedChangesGuard(true);
      return createElement("div", null, "Editor");
    }

    const hashedUrl = `${urlFor(PROJECT_EDIT)}#section-timeline`;
    const stack = installHistoryStack(urlFor(PROJECT_LIST), hashedUrl, "focus-1", {
      asyncRestore: true,
      clearFocusOnRestore: true,
    });
    try {
      await mountWithProviders(PROJECT_EDIT, createElement(DirtyChild));

      await act(async () => {
        dom.window.history.go(-1);
      });
      await stack.flushPendingRestores();
      expect(dom.window.document.activeElement).toBe(findDialogButton("Stay"));

      // Repeated Back must never steal focus from Leave when focus stays inside the dialog.
      const leaveBtn = findDialogButton("Leave");
      await act(async () => {
        leaveBtn.focus();
      });
      expect(dom.window.document.activeElement).toBe(leaveBtn);
      stack.setClearFocus(false);
      await act(async () => {
        dom.window.history.go(-1);
      });
      await stack.flushPendingRestores();
      expect(dom.window.document.activeElement).toBe(leaveBtn);

      // Repeated Back restores Stay only when focus is lost outside the dialog.
      stack.setClearFocus(true);
      await act(async () => {
        dom.window.history.go(-1);
      });
      await stack.flushPendingRestores();
      expect(dom.window.document.activeElement).toBe(findDialogButton("Stay"));

      await clickDialogButtonAndFlush("Stay");

      // Focus moved to Close before restoration settles must not be stolen back to Stay.
      stack.setClearFocus(false);
      await act(async () => {
        dom.window.history.go(-1);
      });
      const closeBtn = dom.window.document.querySelector<HTMLButtonElement>(
        'dialog[open] button[aria-label="Close"]',
      )!;
      expect(closeBtn).toBeTruthy();
      await act(async () => {
        closeBtn.focus();
      });
      await stack.flushPendingRestores();
      expect(dom.window.document.activeElement).toBe(closeBtn);

      await clickDialogButtonAndFlush("Stay");

      // Unfocused document must never steal focus.
      stack.setClearFocus(true);
      const hasFocusSpy = vi.spyOn(dom.window.document, "hasFocus").mockReturnValue(false);
      try {
        await act(async () => {
          dom.window.history.go(-1);
        });
        await stack.flushPendingRestores();
        expect(dom.window.document.activeElement).not.toBe(findDialogButton("Stay"));
      } finally {
        hasFocusSpy.mockRestore();
      }
    } finally {
      stack.restore();
    }
  });

  it("protects published unpublish reason across partial, Back, and nested reload", async () => {
    const publishedEvent: AdminEvent = { ...draftEvent, published: true };
    const reloadedEvent: AdminEvent = {
      ...publishedEvent,
      summary: "Reloaded published event summary.",
      updatedAt: "2026-12-16T01:00:00.000Z",
    };
    const isBeforeUnloadProtected = () => {
      const event = new dom.window.Event("beforeunload", { cancelable: true });
      dom.window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const submitReasonForm = async () => {
      const form = dom.window.document.querySelector<HTMLFormElement>("#event-reason-form")!;
      expect(form).toBeTruthy();
      await act(async () => {
        form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };

    const stack = installHistoryStack(urlFor(EVENT_LIST), urlFor(EVENT_EDIT), "evt-pub-1", {
      asyncRestore: true,
      clearFocusOnRestore: true,
    });
    try {
      await mountWithProviders(
        EVENT_EDIT,
        createElement(EventEditorClient, {
          event: publishedEvent,
          terms: [eventTerm],
          currentTermId: eventTerm.id,
          allowCorrections: true,
        }),
      );

      await act(async () => {
        container.querySelector<HTMLAnchorElement>("a.evt-jump-publish")!.click();
      });
      expect(dom.window.location.hash).toBe("#evt-section-publish");
      expect(isBeforeUnloadProtected()).toBe(false);

      await act(async () => {
        container.querySelector<HTMLButtonElement>("button.evt-unpublish-action")!.click();
      });
      expect(container.querySelector<HTMLTextAreaElement>("#evt-reason")).toBeTruthy();
      expect(isBeforeUnloadProtected()).toBe(false);

      // Blank whitespace does not activate reload/Back protection
      await dirtyTextarea("#evt-reason", "   \n ");
      expect(isBeforeUnloadProtected()).toBe(false);

      // Partial reason (<10 chars) protects reload and Back while keeping guard12 Stay focus & hash
      const reasonInput = await dirtyTextarea("#evt-reason", "short");
      expect(
        dom.window.document.querySelector<HTMLButtonElement>('button[form="event-reason-form"]')
          ?.disabled,
      ).toBe(true);
      expect(isBeforeUnloadProtected()).toBe(true);

      await act(async () => {
        dom.window.history.go(-1);
      });
      expect(stack.goSpy).toHaveBeenCalledWith(1);
      expect(findDialogButton("Leave").disabled).toBe(true);
      await stack.flushPendingRestores();
      expect(dom.window.document.body.textContent).not.toContain(
        "Browser history could not return to this form",
      );
      expect(dom.window.location.hash).toBe("#evt-section-publish");
      expect(findDialogButton("Leave").disabled).toBe(false);
      expect(dom.window.document.activeElement).toBe(findDialogButton("Stay"));

      await clickDialogButtonAndFlush("Stay");
      expect(dom.window.location.hash).toBe("#evt-section-publish");
      expect(reasonInput.value).toBe("short");
      expect(isBeforeUnloadProtected()).toBe(true);

      // Clearing back to blank releases the guard
      await dirtyTextarea("#evt-reason", "   ");
      expect(isBeforeUnloadProtected()).toBe(false);

      // Valid reason survives failed unpublish -> nested reload -> reload failure -> Keep editing
      await dirtyTextarea("#evt-reason", "Withdraw outdated schedule for review");
      expect(
        dom.window.document.querySelector<HTMLButtonElement>('button[form="event-reason-form"]')
          ?.disabled,
      ).toBe(false);
      expect(isBeforeUnloadProtected()).toBe(true);

      setEventPublishedActionMock.mockRejectedValueOnce(new Error("Connection reset"));
      await submitReasonForm();
      expect(reasonInput.value).toBe("Withdraw outdated schedule for review");
      expect(isBeforeUnloadProtected()).toBe(true);

      const openNestedReload = () => {
        const reloadBtn = [
          ...dom.window.document.querySelectorAll<HTMLButtonElement>("dialog[open] button"),
        ].find(
          (candidate) =>
            candidate.textContent?.trim() === "Reload" && !candidate.closest("[hidden]"),
        );
        expect(reloadBtn).toBeTruthy();
        return reloadBtn!;
      };

      await act(async () => {
        openNestedReload().click();
      });
      expect(dom.window.document.querySelector("dialog[open]")?.textContent).toContain(
        "Reload this event?",
      );
      expect(isBeforeUnloadProtected()).toBe(true);

      // Back -> Stay while nested reload view is active preserves nested dialog and typed reason
      await act(async () => {
        dom.window.history.go(-1);
      });
      await stack.flushPendingRestores();
      expect(dom.window.document.body.textContent).not.toContain(
        "Browser history could not return to this form",
      );
      expect(dom.window.document.activeElement).toBe(findDialogButton("Stay"));
      await clickDialogButtonAndFlush("Stay");
      expect(dom.window.document.querySelector("dialog[open]")?.textContent).toContain(
        "Reload this event?",
      );
      expect(isBeforeUnloadProtected()).toBe(true);

      // Failed nested reload keeps nested dialog open and guard active
      loadEventActionMock.mockRejectedValueOnce(new Error("Network dropped"));
      const confirmNestedReload = () => {
        const btn = [
          ...dom.window.document.querySelectorAll<HTMLButtonElement>("dialog[open] footer button"),
        ].find((candidate) => candidate.textContent?.trim() === "Reload");
        expect(btn).toBeTruthy();
        return btn!;
      };
      await act(async () => {
        confirmNestedReload().click();
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(dom.window.document.querySelector("dialog[open]")?.textContent).toContain(
        "Reload this event?",
      );
      expect(isBeforeUnloadProtected()).toBe(true);

      // Keep editing returns to unpublish view with typed reason and active Back/reload protection
      await clickDialogButtonAndFlush("Keep editing");
      expect(container.querySelector<HTMLTextAreaElement>("#evt-reason")?.value).toBe(
        "Withdraw outdated schedule for review",
      );
      expect(isBeforeUnloadProtected()).toBe(true);

      await act(async () => {
        dom.window.history.go(-1);
      });
      await stack.flushPendingRestores();
      expect(dom.window.document.activeElement).toBe(findDialogButton("Stay"));
      await clickDialogButtonAndFlush("Stay");
      expect(container.querySelector<HTMLTextAreaElement>("#evt-reason")?.value).toBe(
        "Withdraw outdated schedule for review",
      );

      // Successful nested reload closes stack and releases guard so Back leaves cleanly
      await act(async () => {
        openNestedReload().click();
      });
      loadEventActionMock.mockResolvedValueOnce({
        ok: true,
        mode: "sandbox",
        data: reloadedEvent,
      });
      await act(async () => {
        confirmNestedReload().click();
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(dom.window.document.querySelector("dialog[open]")).toBeNull();
      expect(isBeforeUnloadProtected()).toBe(false);

      const goCallsBeforeCleanBack = stack.goSpy.mock.calls.length;
      await act(async () => {
        dom.window.history.go(-1);
      });
      expect(stack.goSpy.mock.calls.length).toBe(goCallsBeforeCleanBack + 1);
      expect(dom.window.location.pathname).toBe(EVENT_LIST);
      expect(dom.window.document.querySelector("dialog[open]")).toBeNull();
    } finally {
      stack.restore();
    }
  });

  it("releases published unpublish reason guard on blank, cancel, and success", async () => {
    const publishedEvent: AdminEvent = { ...draftEvent, published: true };
    const unpublishedEvent: AdminEvent = {
      ...publishedEvent,
      published: false,
      updatedAt: "2026-12-16T02:00:00.000Z",
    };
    const isBeforeUnloadProtected = () => {
      const event = new dom.window.Event("beforeunload", { cancelable: true });
      dom.window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const expectUninterceptedPop = async (state: unknown) => {
      const popSeen = vi.fn();
      dom.window.addEventListener("popstate", popSeen);
      try {
        await act(async () => {
          dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate", { state }));
        });
      } finally {
        dom.window.removeEventListener("popstate", popSeen);
      }
      expect(popSeen).toHaveBeenCalledTimes(1);
    };

    const stack = installHistoryStack(urlFor(EVENT_LIST), urlFor(EVENT_EDIT), "evt-pub-2", {
      asyncRestore: true,
      clearFocusOnRestore: true,
    });
    try {
      await mountWithProviders(
        EVENT_EDIT,
        createElement(EventEditorClient, {
          event: publishedEvent,
          terms: [eventTerm],
          currentTermId: eventTerm.id,
          allowCorrections: true,
        }),
      );

      // Blank control: open + whitespace only stays unguarded
      await act(async () => {
        container.querySelector<HTMLButtonElement>("button.evt-unpublish-action")!.click();
      });
      await dirtyTextarea("#evt-reason", "   ");
      expect(isBeforeUnloadProtected()).toBe(false);
      await expectUninterceptedPop({ key: "evt-pub-2" });
      expect(stack.goSpy).not.toHaveBeenCalled();

      // Cancel control: typed reason protects, Cancel closes and unguards
      await dirtyTextarea("#evt-reason", "partial");
      expect(isBeforeUnloadProtected()).toBe(true);
      await clickDialogButtonAndFlush("Cancel");
      expect(dom.window.document.querySelector("dialog[open]")).toBeNull();
      expect(isBeforeUnloadProtected()).toBe(false);
      await expectUninterceptedPop({ key: "evt-pub-2" });
      expect(stack.goSpy).not.toHaveBeenCalled();

      // Success control: reopen, submit valid reason -> dialog closes and Back leaves cleanly
      await act(async () => {
        container.querySelector<HTMLButtonElement>("button.evt-unpublish-action")!.click();
      });
      expect(container.querySelector<HTMLTextAreaElement>("#evt-reason")?.value).toBe("");
      expect(isBeforeUnloadProtected()).toBe(false);

      await dirtyTextarea("#evt-reason", "Unpublish verified outdated event");
      expect(isBeforeUnloadProtected()).toBe(true);

      setEventPublishedActionMock.mockResolvedValueOnce({
        ok: true,
        mode: "sandbox",
        data: unpublishedEvent,
      });
      const form = dom.window.document.querySelector<HTMLFormElement>("#event-reason-form")!;
      await act(async () => {
        form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(dom.window.document.querySelector("dialog[open]")).toBeNull();
      expect(isBeforeUnloadProtected()).toBe(false);

      await act(async () => {
        dom.window.history.go(-1);
      });
      expect(stack.goSpy).toHaveBeenCalledTimes(1);
      expect(stack.goSpy).toHaveBeenCalledWith(-1);
      expect(dom.window.location.pathname).toBe(EVENT_LIST);
      expect(dom.window.document.querySelector("dialog[open]")).toBeNull();
    } finally {
      stack.restore();
    }
  });
});
