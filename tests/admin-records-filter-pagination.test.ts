import {
  act,
  createElement,
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type MouseEvent,
} from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminRecord } from "@/domain/admin-data";

const nav = vi.hoisted(() => {
  const state = {
    search: "",
    snapshot: { search: "", revision: 0 },
    dirty: false,
    defer: false,
    deferPush: false,
    delivery: "coalesced" as "coalesced" | "ordered",
    pending: [] as string[],
    pendingModes: [] as Array<"push" | "replace">,
    replaced: [] as string[],
    pushed: [] as string[],
    historyCommit: null as ((href: string, mode: "push" | "replace") => void) | null,
    detailInstanceSeq: 0,
    detailEvents: [] as string[],
    detail: {
      open: false,
      recordId: null as string | null,
      instanceId: 0,
      draft: "",
      dirty: false,
      setDraft: null as ((value: string) => void) | null,
      editDraft: null as ((value: string) => void) | null,
      onOpenChange: null as ((open: boolean) => void) | null,
    },
    subscribers: new Set<() => void>(),
    dirtySubscribers: new Set<() => void>(),
    hrefToSearch(href: string) {
      return new URL(href, "https://synthetic.invalid").searchParams.toString();
    },
    publish(search: string) {
      state.search = search;
      state.snapshot = { search, revision: state.snapshot.revision + 1 };
      for (const notify of state.subscribers) notify();
    },
    commit(href: string, mode: "push" | "replace") {
      if (state.historyCommit) state.historyCommit(href, mode);
      state.publish(state.hrefToSearch(href));
    },
    setDirty(next: boolean) {
      state.dirty = next;
      for (const notify of state.dirtySubscribers) notify();
    },
    flushPending() {
      while (state.pending.length > 0) {
        const href = state.pending.shift()!;
        const mode = state.pendingModes.shift() ?? "replace";
        state.commit(href, mode);
      }
    },
    push(href: string) {
      state.pushed.push(href);
      if (state.delivery === "coalesced") {
        state.pending = [];
        state.pendingModes = [];
        if (state.deferPush) {
          state.pending.push(href);
          state.pendingModes.push("push");
        } else {
          state.commit(href, "push");
        }
      } else if (state.deferPush) {
        state.pending.push(href);
        state.pendingModes.push("push");
      } else {
        state.flushPending();
        state.commit(href, "push");
      }
    },
    router: {
      replace(href: string) {
        state.replaced.push(href);
        if (state.defer) {
          if (state.delivery === "coalesced" && state.pendingModes.includes("push")) {
            state.pending = [href];
            state.pendingModes = ["push"];
          } else {
            state.pending.push(href);
            state.pendingModes.push("replace");
          }
        } else {
          state.commit(href, "replace");
        }
      },
      push(href: string) {
        state.push(href);
      },
      refresh() {},
    },
  };
  return state;
});

function isModifiedClick(event: MouseEvent<HTMLAnchorElement>) {
  const target = event.currentTarget.getAttribute("target");
  return (
    (Boolean(target) && target !== "_self") ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (notify) => {
          nav.subscribers.add(notify);
          return () => nav.subscribers.delete(notify);
        },
        () => nav.snapshot,
      ).search,
    ),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    onClick,
    onNavigate,
    replace,
    prefetch: _prefetch,
    scroll: _scroll,
    ...props
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string;
    onNavigate?: (event: { preventDefault(): void }) => void;
    replace?: boolean;
    prefetch?: boolean | null;
    scroll?: boolean;
  }) => {
    void _prefetch;
    void _scroll;
    return createElement(
      "a",
      {
        ...props,
        href,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
          onClick?.(event);
          if (event.defaultPrevented || isModifiedClick(event)) return;
          event.preventDefault();
          let navigationPrevented = false;
          onNavigate?.({
            preventDefault() {
              navigationPrevented = true;
            },
          });
          if (navigationPrevented) return;
          if (replace) nav.router.replace(href);
          else nav.router.push(href);
        },
      },
      children,
    );
  },
}));
vi.mock("@/components/admin/help/help-tip", () => ({
  HelpTip: () => null,
}));
vi.mock("@/components/admin/ui", async () => ({
  ...(await import("@/components/admin/ui/buttons")),
  ...(await import("@/components/admin/ui/core")),
  ...(await import("@/components/admin/ui/filter-menu")),
  ...(await import("@/components/admin/ui/guarded-link")),
  ...(await import("@/components/admin/ui/page-toolbar")),
  ...(await import("@/components/admin/ui/pagination-bar")),
  ...(await import("@/components/admin/ui/scroll-table")),
  ...(await import("@/components/admin/ui/sort-menu")),
  ...(await import("@/components/admin/ui/surface")),
  usePageTitle: () => undefined,
}));
vi.mock("@/components/admin/settings/lists-context", () => ({
  useOptionSettings: () => undefined,
}));
vi.mock("@/domain/site-settings", () => ({
  allOptions: () => [
    { value: "Memo", label: "Memo" },
    { value: "Minutes", label: "Minutes" },
    { value: "Resolution", label: "Resolution" },
  ],
  optionValues: () => ["Memo", "Minutes", "Resolution"],
  optionLabel: (_settings: unknown, _list: string, value: string) => value,
}));
vi.mock("@/components/admin/records/record-detail-dialog", async () => {
  const { useUnsavedChangesGuard } = await import("@/components/admin/ui/guarded-link");
  return {
    RecordDetailDialog: ({
      open,
      record,
      onOpenChange,
    }: {
      open: boolean;
      record: AdminRecord | null;
      onOpenChange: (open: boolean) => void;
    }) => {
      const [instanceId] = useState(() => ++nav.detailInstanceSeq);
      const [draft, setDraft] = useState("");
      const [dirty, setDirty] = useState(false);
      useUnsavedChangesGuard(open && dirty);
      const editDraft = (value: string) => {
        setDraft(value);
        setDirty(value.length > 0);
      };
      useEffect(() => {
        nav.detailEvents.push(`mount:${instanceId}`);
        return () => {
          nav.detailEvents.push(`unmount:${instanceId}`);
        };
      }, [instanceId]);
      nav.detail = {
        open,
        recordId: record?.id ?? null,
        instanceId,
        draft,
        dirty,
        setDraft,
        editDraft,
        onOpenChange,
      };
      return open && record
        ? createElement(
            "div",
            { role: "dialog", "data-record-id": record.id, "data-instance-id": String(instanceId) },
            record.title,
            createElement("input", {
              "aria-label": "Edit detail draft",
              value: draft,
              onChange: (event: { target: { value: string } }) => editDraft(event.target.value),
            }),
            createElement(
              "button",
              { type: "button", onClick: () => onOpenChange(false) },
              "Close detail",
            ),
          )
        : null;
    },
  };
});
vi.mock("@/components/admin/records/record-form-dialog", () => ({
  RecordFormDialog: () => null,
}));

function makeRecords(): AdminRecord[] {
  const rows: AdminRecord[] = [];
  for (let idx = 1; idx <= 28; idx++) {
    const padded = String(idx).padStart(3, "0");
    rows.push({
      id: `RS-ALPHA-${padded}`,
      title: `Alpha memo ${padded}`,
      type: idx <= 16 ? "Memo" : "Minutes",
      status: idx % 2 === 0 ? "Draft" : "Published",
      docDate: `2026-01-${String(((idx - 1) % 28) + 1).padStart(2, "0")}`,
    });
  }
  for (let idx = 1; idx <= 4; idx++) {
    const padded = String(idx).padStart(3, "0");
    rows.push({
      id: `RS-BETA-${padded}`,
      title: `Beta resolution ${padded}`,
      type: "Resolution",
      status: "Draft",
      docDate: `2026-02-0${idx}`,
    });
  }
  return rows;
}

const RECORDS = makeRecords();

type GuardedLinkModule = typeof import("@/components/admin/ui/guarded-link");

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("Records mounted FilterMenu and PaginationBar", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let RecordsExplorer: typeof import("@/components/admin/records/records-explorer").RecordsExplorer;
  let UnsavedChangesProvider: GuardedLinkModule["UnsavedChangesProvider"];
  let useUnsavedChangesGuard: GuardedLinkModule["useUnsavedChangesGuard"];

  const searchBox = () => container.querySelector<HTMLInputElement>('input[type="search"]')!;
  const filterButton = () =>
    container.querySelector<HTMLButtonElement>('button[data-tour="records-filter"]')!;
  const sortButton = () => container.querySelector<HTMLButtonElement>("button.adm-sort-button")!;
  const nextLink = () =>
    container.querySelector<HTMLAnchorElement>('a[aria-label="Go to next page"]');
  const prevLink = () =>
    container.querySelector<HTMLAnchorElement>('a[aria-label="Go to previous page"]');
  const rowLinks = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("a[data-row-opener]"));
  const mobileRowLinks = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("a.adm-scroll-list__button"));
  const rowLinkFor = (id: string, mobile = false) =>
    (mobile ? mobileRowLinks() : rowLinks()).find((link) =>
      link.getAttribute("href")?.includes(`id=${id}`),
    );
  const visibleRowTitles = () =>
    Array.from(container.querySelectorAll<HTMLElement>(".rec-primary-cell__title")).map(
      (element) => element.textContent ?? "",
    );
  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (element) => element.textContent?.trim() === label,
    );
  const filterInput = (label: string) => {
    const row = Array.from(
      container.querySelectorAll<HTMLLabelElement>(".adm-filter-menu__row"),
    ).find((element) => element.querySelector(".adm-filter-menu__label")?.textContent === label);
    return row?.querySelector<HTMLInputElement>("input") ?? null;
  };

  async function openFilterMenu() {
    if (!container.querySelector(".adm-filter-menu")) {
      await act(async () => {
        filterButton().click();
      });
    }
  }

  async function toggleFilter(label: string) {
    await openFilterMenu();
    const input = filterInput(label);
    expect(input, `filter option ${label}`).toBeTruthy();
    await act(async () => {
      input!.click();
    });
  }

  async function chooseSort(label: string) {
    await act(async () => {
      sortButton().click();
    });
    const option = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    ).find((element) => element.textContent?.includes(label));
    expect(option, `sort option ${label}`).toBeTruthy();
    await act(async () => {
      option!.click();
    });
  }

  async function typeSearch(value: string) {
    await act(async () => {
      const input = searchBox();
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(
        input,
        value,
      );
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  }

  async function advance(ms: number) {
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
  }

  async function clickButton(label: string, detail = 1) {
    const target = button(label);
    expect(target, `button ${label}`).toBeTruthy();
    target!.focus();
    await act(async () => {
      target!.dispatchEvent(
        new dom.window.MouseEvent("click", { detail, bubbles: true, cancelable: true }),
      );
    });
  }

  async function acknowledgeNext() {
    const href = nav.pending.shift();
    const mode = nav.pendingModes.shift() ?? "replace";
    expect(href).toBeTruthy();
    await act(async () => {
      nav.commit(href!, mode);
    });
  }

  function installHistoryStack(
    initialHref = "https://synthetic.invalid/admin/records",
    options: { asyncRestore?: boolean } = {},
  ) {
    const nativeReplace = dom.window.history.replaceState.bind(dom.window.history);
    let keySeq = 0;
    const nextKey = (prefix: string) => `${prefix}-${++keySeq}`;
    const entries: Array<{ href: string; state: unknown }> = [
      { href: initialHref, state: { key: nextKey("entry") } },
    ];
    let index = 0;
    nativeReplace(entries[0]!.state, "", entries[0]!.href);
    const pendingRestores: Array<() => void> = [];

    const lengthDesc = Object.getOwnPropertyDescriptor(dom.window.history, "length");
    Object.defineProperty(dom.window.history, "length", {
      configurable: true,
      get: () => entries.length,
    });

    vi.spyOn(dom.window.history, "replaceState").mockImplementation(
      (state: unknown, unused: string, url?: string | URL | null) => {
        nativeReplace(state, unused, url);
        entries[index] = { href: dom.window.location.href, state };
      },
    );
    vi.spyOn(dom.window.history, "pushState").mockImplementation(
      (state: unknown, unused: string, url?: string | URL | null) => {
        nativeReplace(state, unused, url);
        entries.splice(index + 1);
        entries.push({ href: dom.window.location.href, state });
        index = entries.length - 1;
      },
    );
    const runDelta = (delta: number) => {
      const next = index + delta;
      if (next < 0 || next >= entries.length) return;
      index = next;
      const target = entries[index]!;
      nativeReplace(target.state, "", target.href);
      dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate", { state: target.state }));
    };
    const goSpy = vi.spyOn(dom.window.history, "go").mockImplementation((delta?: number) => {
      const step = delta ?? 0;
      if (options.asyncRestore && step > 0) {
        pendingRestores.push(() => runDelta(step));
        return;
      }
      runDelta(step);
    });
    const backSpy = vi.spyOn(dom.window.history, "back").mockImplementation(() => {
      runDelta(-1);
    });
    vi.spyOn(dom.window.history, "forward").mockImplementation(() => {
      runDelta(1);
    });
    const syncRouterFromPopState = () => {
      nav.publish(new URL(dom.window.location.href).searchParams.toString());
    };
    dom.window.addEventListener("popstate", syncRouterFromPopState);
    nav.historyCommit = (href, mode) => {
      if (mode === "push") {
        dom.window.history.pushState({ key: nextKey("push") }, "", href);
      } else {
        dom.window.history.replaceState({ key: nextKey("replace") }, "", href);
      }
    };

    return {
      entries,
      get index() {
        return index;
      },
      goSpy,
      backSpy,
      pushEntry(href: string) {
        nav.commit(href, "push");
      },
      async flushPendingRestores() {
        while (pendingRestores.length > 0) {
          const run = pendingRestores.shift()!;
          await act(async () => {
            run();
          });
        }
      },
      restore() {
        nav.historyCommit = null;
        dom.window.removeEventListener("popstate", syncRouterFromPopState);
        vi.restoreAllMocks();
        if (lengthDesc) Object.defineProperty(dom.window.history, "length", lengthDesc);
        else delete (dom.window.history as { length?: number }).length;
        nativeReplace(null, "", "https://synthetic.invalid/admin/records");
      },
    };
  }

  async function editDetailDraft(value: string) {
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Edit detail draft"]',
    );
    expect(input, "detail edit input").toBeTruthy();
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(
        input!,
        value,
      );
      input!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  }

  async function traverse(search: string) {
    await act(async () => {
      window.dispatchEvent(new dom.window.PopStateEvent("popstate"));
      nav.publish(search);
    });
  }

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/admin/records",
    });
    const win = dom.window as Window & typeof globalThis;
    Object.defineProperty(win, "innerWidth", {
      value: 1440,
      configurable: true,
      writable: true,
    });
    win.matchMedia = ((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof win.matchMedia;
    if (win.HTMLDialogElement && !win.HTMLDialogElement.prototype.showModal) {
      win.HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
        this.open = true;
        this.setAttribute("open", "");
      };
      win.HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
        this.open = false;
        this.removeAttribute("open");
        this.dispatchEvent(new win.Event("close"));
      };
    }
    for (const key of [
      "window",
      "document",
      "navigator",
      "Node",
      "Element",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLAnchorElement",
      "HTMLDialogElement",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "PopStateEvent",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? win : win[key]);
    }
    vi.stubGlobal("getComputedStyle", win.getComputedStyle.bind(win));
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      Number(globalThis.setTimeout(() => cb(0), 0)),
    );
    vi.stubGlobal("cancelAnimationFrame", (id: number) => globalThis.clearTimeout(id));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    ({ createRoot } = await import("react-dom/client"));
    ({ RecordsExplorer } = await import("@/components/admin/records/records-explorer"));
    const guardedLink = await import("@/components/admin/ui/guarded-link");
    UnsavedChangesProvider = guardedLink.UnsavedChangesProvider;
    useUnsavedChangesGuard = guardedLink.useUnsavedChangesGuard;
  });

  function DirtyGuardBridge() {
    const dirty = useSyncExternalStore(
      (notify) => {
        nav.dirtySubscribers.add(notify);
        return () => nav.dirtySubscribers.delete(notify);
      },
      () => nav.dirty,
    );
    useUnsavedChangesGuard(dirty);
    return null;
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    dom.window.setTimeout = ((...args: Parameters<typeof setTimeout>) =>
      globalThis.setTimeout(...args)) as typeof dom.window.setTimeout;
    dom.window.clearTimeout = ((id?: number) =>
      globalThis.clearTimeout(id)) as typeof dom.window.clearTimeout;
    nav.search = "";
    nav.snapshot = { search: "", revision: 0 };
    nav.dirty = false;
    nav.defer = false;
    nav.deferPush = false;
    nav.delivery = "coalesced";
    nav.pending = [];
    nav.pendingModes = [];
    nav.replaced = [];
    nav.pushed = [];
    nav.historyCommit = null;
    nav.detailInstanceSeq = 0;
    nav.detailEvents = [];
    nav.detail = {
      open: false,
      recordId: null,
      instanceId: 0,
      draft: "",
      dirty: false,
      setDraft: null,
      editDraft: null,
      onOpenChange: null,
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        createElement(
          UnsavedChangesProvider,
          null,
          createElement(DirtyGuardBridge),
          createElement(RecordsExplorer, { records: RECORDS, today: "2026-03-01" }),
        ),
      );
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  it("keeps desktop and mobile links scoped to the selected types during a settings outage", async () => {
    const records = ["A,B", "C", "A%2CB,C"].map((type, index) => ({
      ...RECORDS[index],
      type,
      title: type,
    }));
    const refresh = vi.spyOn(nav.router, "refresh");
    try {
      await act(async () => {
        root.render(
          createElement(
            UnsavedChangesProvider,
            null,
            createElement(RecordsExplorer, {
              records,
              today: "2026-03-01",
              allowCorrections: null,
            }),
          ),
        );
      });
      await toggleFilter("A,B");
      await toggleFilter("C");
      expect(visibleRowTitles().sort()).toEqual(["A,B", "C"]);
      expect(filterInput("A%2CB,C")?.checked).toBe(false);
      for (const links of [rowLinks(), mobileRowLinks()]) {
        expect(links).toHaveLength(2);
        for (const link of links)
          expect(new URL(link.href).searchParams.get("type")).toBe("A%2CB,C");
      }
      await act(async () => button("Retry correction settings")!.click());
      expect(refresh).toHaveBeenCalledOnce();
      expect(visibleRowTitles().sort()).toEqual(["A,B", "C"]);
    } finally {
      refresh.mockRestore();
    }
  });

  it("discloses unavailable types and keeps their union from broadening to all records", async () => {
    await traverse("type=Gone%252Ctype%2CMinutes&typeEncoding=list");
    expect(visibleRowTitles()).toHaveLength(12);
    expect(container.textContent).toContain("Unavailable record types");
    expect(container.textContent).toContain("Gone,type");
    await traverse("type=Gone%252Ctype%2COld&typeEncoding=list");
    expect(visibleRowTitles()).toHaveLength(0);
    await clickButton("Clear filters");
    expect(container.textContent).not.toContain("Unavailable record types");
    expect(visibleRowTitles()).toHaveLength(25);
  });

  it("keeps type A when checking type B before a deferred first replace commits", async () => {
    nav.defer = true;

    await toggleFilter("Memo");
    expect(nav.replaced).toEqual(["/admin/records?type=Memo"]);
    expect(filterInput("Memo")?.checked).toBe(true);
    expect(filterInput("Minutes")?.checked).toBe(false);
    expect(visibleRowTitles()).toHaveLength(16);
    expect(visibleRowTitles().every((title) => title.startsWith("Alpha memo"))).toBe(true);

    await toggleFilter("Minutes");
    expect(nav.replaced).toEqual([
      "/admin/records?type=Memo",
      "/admin/records?type=Memo%2CMinutes&typeEncoding=list",
    ]);
    expect(filterInput("Memo")?.checked).toBe(true);
    expect(filterInput("Minutes")?.checked).toBe(true);
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nextLink()?.getAttribute("href")).toBe(
      "/admin/records?type=Memo%2CMinutes&typeEncoding=list&page=2",
    );
    expect(rowLinks()[0]?.getAttribute("href")).toContain("type=Memo%2CMinutes&typeEncoding=list");

    await acknowledgeNext();
    expect(filterInput("Memo")?.checked).toBe(true);
    expect(filterInput("Minutes")?.checked).toBe(true);

    await acknowledgeNext();
    expect(filterInput("Memo")?.checked).toBe(true);
    expect(filterInput("Minutes")?.checked).toBe(true);
    expect(nav.pending).toEqual([]);
  });

  it("preserves deferred type removal across delayed acks and re-selection", async () => {
    nav.defer = true;

    await toggleFilter("Memo");
    await toggleFilter("Minutes");
    await toggleFilter("Memo");

    expect(nav.replaced).toEqual([
      "/admin/records?type=Memo",
      "/admin/records?type=Memo%2CMinutes&typeEncoding=list",
      "/admin/records?type=Minutes",
    ]);
    expect(filterInput("Memo")?.checked).toBe(false);
    expect(filterInput("Minutes")?.checked).toBe(true);
    expect(visibleRowTitles()).toHaveLength(12);

    await acknowledgeNext();
    expect(filterInput("Memo")?.checked).toBe(false);
    expect(filterInput("Minutes")?.checked).toBe(true);
    await acknowledgeNext();
    expect(filterInput("Memo")?.checked).toBe(false);
    expect(filterInput("Minutes")?.checked).toBe(true);
    await acknowledgeNext();
    expect(filterInput("Memo")?.checked).toBe(false);
    expect(filterInput("Minutes")?.checked).toBe(true);

    await toggleFilter("Minutes");
    await toggleFilter("Resolution");
    expect(nav.replaced.slice(-2)).toEqual(["/admin/records", "/admin/records?type=Resolution"]);
    expect(filterInput("Minutes")?.checked).toBe(false);
    expect(filterInput("Resolution")?.checked).toBe(true);
    expect(visibleRowTitles()).toHaveLength(4);
    expect(visibleRowTitles().every((title) => title.startsWith("Beta resolution"))).toBe(true);

    await acknowledgeNext();
    expect(filterInput("Resolution")?.checked).toBe(true);
    await acknowledgeNext();
    expect(filterInput("Resolution")?.checked).toBe(true);
  });

  it("updates Next and row links immediately after a deferred search replace", async () => {
    nav.defer = true;

    await typeSearch("Alpha");
    await advance(299);
    expect(nav.replaced).toEqual([]);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");

    await advance(1);
    expect(nav.replaced).toEqual(["/admin/records?q=Alpha"]);
    expect(searchBox().value).toBe("Alpha");
    expect(visibleRowTitles()).toHaveLength(25);
    expect(visibleRowTitles().every((title) => title.startsWith("Alpha"))).toBe(true);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");
    const firstRow = rowLinks()[0]!;
    expect(firstRow.getAttribute("href")).toMatch(/^\/admin\/records\?q=Alpha&id=RS-ALPHA-\d{3}$/);
    const mobileRow = container.querySelector<HTMLAnchorElement>("a.adm-scroll-list__button")!;
    expect(mobileRow.getAttribute("href")).toBe(firstRow.getAttribute("href"));

    await act(async () => {
      nextLink()!.click();
    });
    expect(nav.pushed).toEqual(["/admin/records?q=Alpha&page=2"]);
    expect(visibleRowTitles()).toHaveLength(3);
    expect(searchBox().value).toBe("Alpha");
    expect(prevLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha");
    expect(rowLinks()[0]?.getAttribute("href")).toMatch(
      /^\/admin\/records\?q=Alpha&page=2&id=RS-ALPHA-\d{3}$/,
    );

    const page2Row = rowLinks()[0]!;
    const expectedRowHref = page2Row.getAttribute("href")!;
    await act(async () => {
      page2Row.click();
    });
    expect(nav.pushed.at(-1)).toBe(expectedRowHref);
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe(
      new URL(expectedRowHref, "https://synthetic.invalid").searchParams.get("id"),
    );
  });

  it("handles immediate ack across FilterMenu, search, PaginationBar and rows", async () => {
    nav.defer = false;

    await toggleFilter("Memo");
    expect(filterInput("Memo")?.checked).toBe(true);
    await toggleFilter("Minutes");
    expect(filterInput("Memo")?.checked).toBe(true);
    expect(filterInput("Minutes")?.checked).toBe(true);
    expect(nextLink()?.getAttribute("href")).toBe(
      "/admin/records?type=Memo%2CMinutes&typeEncoding=list&page=2",
    );

    await typeSearch("Alpha");
    await advance(300);
    expect(nav.replaced.at(-1)).toBe(
      "/admin/records?type=Memo%2CMinutes&typeEncoding=list&q=Alpha",
    );
    expect(nextLink()?.getAttribute("href")).toBe(
      "/admin/records?type=Memo%2CMinutes&typeEncoding=list&q=Alpha&page=2",
    );
    expect(rowLinks()[0]?.getAttribute("href")).toContain(
      "type=Memo%2CMinutes&typeEncoding=list&q=Alpha&id=",
    );

    await toggleFilter("Memo");
    expect(nav.replaced.at(-1)).toBe("/admin/records?type=Minutes&q=Alpha");
    expect(filterInput("Memo")?.checked).toBe(false);
    expect(filterInput("Minutes")?.checked).toBe(true);
    expect(nextLink()).toBeNull();
    expect(visibleRowTitles()).toHaveLength(12);
    expect(rowLinks()[0]?.getAttribute("href")).toContain("type=Minutes&q=Alpha&id=");
  });

  it("resets PaginationBar and row links from page 2 on deferred search", async () => {
    await act(async () => nav.publish("page=2"));
    expect(prevLink()?.getAttribute("href")).toBe("/admin/records");
    expect(nextLink()).toBeNull();

    nav.defer = true;
    await typeSearch("Alpha");
    await advance(300);

    expect(nav.replaced).toEqual(["/admin/records?q=Alpha"]);
    expect(prevLink()).toBeNull();
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");
    expect(rowLinks()[0]?.getAttribute("href")).not.toContain("page=2");
    expect(rowLinks()[0]?.getAttribute("href")).toContain("q=Alpha&id=");

    await typeSearch("Beta");
    await advance(300);
    expect(nav.replaced).toEqual(["/admin/records?q=Alpha", "/admin/records?q=Beta"]);
    expect(nextLink()).toBeNull();
    expect(prevLink()).toBeNull();
    expect(visibleRowTitles()).toHaveLength(4);
    expect(rowLinks()[0]?.getAttribute("href")).toBe("/admin/records?q=Beta&id=RS-BETA-004");
  });

  it("composes deferred filter, status, sort, search and foreign params plus Reset", async () => {
    await act(async () => nav.publish("foreign=keep"));
    nav.defer = true;

    await toggleFilter("Memo");
    await toggleFilter("Minutes");
    await toggleFilter("Draft");
    await chooseSort("Title A–Z");
    await typeSearch("Alpha");
    await advance(300);

    const lastHref = nav.replaced.at(-1)!;
    const params = new URL(lastHref, "https://synthetic.invalid").searchParams;
    expect(params.get("foreign")).toBe("keep");
    expect(params.get("type")).toBe("Memo,Minutes");
    expect(params.get("status")).toBe("Draft");
    expect(params.get("sort")).toBe("title");
    expect(params.get("q")).toBe("Alpha");
    expect(rowLinks()[0]?.getAttribute("href")).toContain("foreign=keep");
    expect(rowLinks()[0]?.getAttribute("href")).toContain("type=Memo%2CMinutes&typeEncoding=list");
    expect(rowLinks()[0]?.getAttribute("href")).toContain("status=Draft");
    expect(rowLinks()[0]?.getAttribute("href")).toContain("sort=title");
    expect(rowLinks()[0]?.getAttribute("href")).toContain("q=Alpha");

    await openFilterMenu();
    await clickButton("Reset", 1);
    const resetParams = new URL(nav.replaced.at(-1)!, "https://synthetic.invalid").searchParams;
    expect(resetParams.get("foreign")).toBe("keep");
    expect(resetParams.get("type")).toBeNull();
    expect(resetParams.get("status")).toBeNull();
    expect(resetParams.get("sort")).toBe("title");
    expect(resetParams.get("q")).toBe("Alpha");
    expect(filterInput("Memo")?.checked).toBe(false);
    expect(filterInput("Minutes")?.checked).toBe(false);
    expect(filterInput("All")?.checked).toBe(true);
    expect(nextLink()?.getAttribute("href")).toBe(
      "/admin/records?foreign=keep&sort=title&q=Alpha&page=2",
    );
  });

  it("reverts pending filters and search on Back and builds follow-up edits cleanly", async () => {
    nav.defer = true;

    await toggleFilter("Memo");
    await toggleFilter("Minutes");
    await typeSearch("Alpha");
    await advance(300);
    expect(nextLink()?.getAttribute("href")).toBe(
      "/admin/records?type=Memo%2CMinutes&typeEncoding=list&q=Alpha&page=2",
    );

    // Back lands on the same committed URL ("") while replaces are still unacked.
    await traverse("");
    expect(searchBox().value).toBe("");
    await openFilterMenu();
    expect(filterInput("Memo")?.checked).toBe(false);
    expect(filterInput("Minutes")?.checked).toBe(false);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");
    expect(rowLinks()[0]?.getAttribute("href")).not.toContain("type=");
    expect(rowLinks()[0]?.getAttribute("href")).not.toContain("q=Alpha");

    // Back to a populated history entry restores search, filters and links cleanly.
    await traverse("type=Memo&q=Alpha");
    expect(searchBox().value).toBe("Alpha");
    await openFilterMenu();
    expect(filterInput("Memo")?.checked).toBe(true);
    expect(filterInput("Minutes")?.checked).toBe(false);
    expect(visibleRowTitles()).toHaveLength(16);
    expect(rowLinks()[0]?.getAttribute("href")).toMatch(
      /^\/admin\/records\?type=Memo&q=Alpha&id=RS-ALPHA-\d{3}$/,
    );

    nav.replaced = [];
    await toggleFilter("Minutes");
    expect(nav.replaced).toEqual(["/admin/records?type=Memo%2CMinutes&q=Alpha&typeEncoding=list"]);
    expect(nextLink()?.getAttribute("href")).toBe(
      "/admin/records?type=Memo%2CMinutes&q=Alpha&typeEncoding=list&page=2",
    );
  });

  it("preserves empty-state focus rules and clears deferred filter and search state", async () => {
    nav.defer = true;

    await toggleFilter("Resolution");
    await typeSearch("no-such-record");
    await advance(300);
    expect(visibleRowTitles()).toHaveLength(0);
    expect(button("Clear filters")).toBeTruthy();

    const input = searchBox();
    await typeSearch("uncommitted");
    await advance(150);

    await clickButton("Clear filters", 0);
    expect(searchBox()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("");
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");
    expect(rowLinks()[0]?.getAttribute("href")).not.toContain("q=");
    expect(rowLinks()[0]?.getAttribute("href")).not.toContain("type=");
    await openFilterMenu();
    expect(filterInput("Resolution")?.checked).toBe(false);

    // Late pre-clear acks must not resurrect cleared filters or search.
    await acknowledgeNext();
    await acknowledgeNext();
    expect(input.value).toBe("");
    expect(filterInput("Resolution")?.checked).toBe(false);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");

    await advance(1000);
    expect(nav.replaced).toEqual([
      "/admin/records?type=Resolution",
      "/admin/records?type=Resolution&q=no-such-record",
      "/admin/records",
    ]);

    // Pointer Clear filters skips search focus; toolbar Clear all clears deferred filters too.
    await acknowledgeNext();
    nav.replaced = [];
    await toggleFilter("Resolution");
    await typeSearch("no-such-record");
    await advance(300);
    await clickButton("Clear filters", 1);
    expect(searchBox()).toBe(input);
    expect(document.activeElement).not.toBe(input);
    expect(input.value).toBe("");

    await acknowledgeNext();
    await acknowledgeNext();
    await acknowledgeNext();
    await toggleFilter("Memo");
    await typeSearch("Alpha");
    await advance(300);
    await clickButton("Clear all", 1);
    expect(searchBox()).toBe(input);
    expect(input.value).toBe("");
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");
    await openFilterMenu();
    expect(filterInput("Memo")?.checked).toBe(false);
  });

  it("drops id from links on deferred detail close without duplicate replaces", async () => {
    await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-001"));
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe("RS-ALPHA-001");

    nav.defer = true;
    await clickButton("Close detail", 1);

    expect(nav.replaced).toEqual(["/admin/records?q=Alpha"]);
    expect(nav.detail.open).toBe(false);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");
    expect(rowLinks()[0]?.getAttribute("href")).toMatch(
      /^\/admin\/records\?q=Alpha&id=RS-ALPHA-\d{3}$/,
    );
  });

  it("reopens same record when coalesced on desktop/mobile and handles second close", async () => {
    for (const mobile of [false, true]) {
      await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-028"));
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-ALPHA-028");

      nav.defer = true;
      nav.delivery = "coalesced";
      nav.replaced = [];
      nav.pushed = [];

      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);
      expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

      const row = rowLinkFor("RS-ALPHA-028", mobile);
      expect(row?.getAttribute("href")).toBe("/admin/records?q=Alpha&id=RS-ALPHA-028");
      await act(async () => {
        row!.click();
      });

      expect(nav.pushed).toEqual(["/admin/records?q=Alpha&id=RS-ALPHA-028"]);
      expect(nav.search).toBe("q=Alpha&id=RS-ALPHA-028");
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-ALPHA-028");
      expect(nextLink()?.getAttribute("href")).toBe(
        "/admin/records?q=Alpha&id=RS-ALPHA-028&page=2",
      );

      // Second close stays closed both while deferred and once committed.
      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);
      expect(nav.detail.recordId).toBeNull();
      expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

      await acknowledgeNext();
      expect(nav.search).toBe("q=Alpha");
      expect(nav.detail.open).toBe(false);
      expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

      // Follow-up reopen after committed second close still works.
      const reopenAgain = rowLinkFor("RS-ALPHA-028", mobile);
      await act(async () => {
        reopenAgain!.click();
      });
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-ALPHA-028");
      expect(nextLink()?.getAttribute("href")).toBe(
        "/admin/records?q=Alpha&id=RS-ALPHA-028&page=2",
      );

      nav.defer = false;
      await act(async () => nav.publish(""));
    }
  });

  it("reopens same record under ordered same-turn batched and separate-turn delivery", async () => {
    // Same-turn batched ordered delivery on desktop and mobile.
    for (const mobile of [false, true]) {
      await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-028"));
      nav.defer = true;
      nav.delivery = "ordered";
      nav.deferPush = false;

      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);

      const row = rowLinkFor("RS-ALPHA-028", mobile);
      await act(async () => {
        row!.click();
      });
      expect(nav.search).toBe("q=Alpha&id=RS-ALPHA-028");
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-ALPHA-028");
      expect(nextLink()?.getAttribute("href")).toBe(
        "/admin/records?q=Alpha&id=RS-ALPHA-028&page=2",
      );

      nav.defer = false;
      await act(async () => nav.publish(""));
    }

    // Separate-turn ordered delivery: intermediate close ack must not flash detail closed.
    await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-028"));
    nav.defer = true;
    nav.delivery = "ordered";
    nav.deferPush = true;

    await clickButton("Close detail", 1);
    expect(nav.detail.open).toBe(false);

    await act(async () => {
      rowLinkFor("RS-ALPHA-028", false)!.click();
    });
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe("RS-ALPHA-028");

    await acknowledgeNext();
    expect(nav.search).toBe("q=Alpha");
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe("RS-ALPHA-028");
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&id=RS-ALPHA-028&page=2");

    await acknowledgeNext();
    expect(nav.search).toBe("q=Alpha&id=RS-ALPHA-028");
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe("RS-ALPHA-028");
    expect(nav.pending).toEqual([]);
  });

  it("opens a different record id after deferred close on desktop and mobile", async () => {
    for (const mobile of [false, true]) {
      await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-028"));
      nav.defer = true;
      nav.delivery = "coalesced";

      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);

      const otherRow = rowLinkFor("RS-ALPHA-027", mobile);
      await act(async () => {
        otherRow!.click();
      });

      expect(nav.search).toBe("q=Alpha&id=RS-ALPHA-027");
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-ALPHA-027");
      expect(nextLink()?.getAttribute("href")).toBe(
        "/admin/records?q=Alpha&id=RS-ALPHA-027&page=2",
      );

      nav.defer = false;
      await act(async () => nav.publish(""));
    }
  });

  it("keeps detail closed on modified row clicks after deferred close", async () => {
    await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-028"));
    nav.defer = true;
    nav.delivery = "coalesced";

    await clickButton("Close detail", 1);
    expect(nav.detail.open).toBe(false);

    const modifiers: Array<MouseEventInit> = [
      { metaKey: true, button: 0 },
      { ctrlKey: true, button: 0 },
      { shiftKey: true, button: 0 },
      { altKey: true, button: 0 },
      { button: 1 },
    ];
    for (const mobile of [false, true]) {
      const row = rowLinkFor("RS-ALPHA-028", mobile)!;
      for (const init of modifiers) {
        await act(async () => {
          row.dispatchEvent(
            new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
          );
        });
      }
    }

    expect(nav.pushed).toEqual([]);
    expect(nav.detail.open).toBe(false);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

    // A normal unmodified click afterwards reopens as expected.
    await act(async () => {
      rowLinkFor("RS-ALPHA-028", false)!.click();
    });
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe("RS-ALPHA-028");
  });

  it("respects unsaved-changes guard Stay and Leave on desktop and mobile row links", async () => {
    for (const mobile of [false, true]) {
      await act(async () => {
        nav.publish("q=Alpha&id=RS-ALPHA-028");
        nav.setDirty(true);
      });
      nav.defer = true;
      nav.delivery = "coalesced";
      nav.pushed = [];

      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);

      await act(async () => {
        rowLinkFor("RS-ALPHA-028", mobile)!.click();
      });
      expect(container.querySelector("dialog[open]")?.textContent).toContain(
        "Leave without saving?",
      );
      expect(nav.pushed).toEqual([]);
      expect(nav.detail.open).toBe(false);
      expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

      await clickButton("Stay", 1);
      await advance(0);
      expect(container.querySelector("dialog[open]")).toBeNull();
      expect(nav.pushed).toEqual([]);
      expect(nav.detail.open).toBe(false);
      expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

      await act(async () => {
        rowLinkFor("RS-ALPHA-028", mobile)!.click();
      });
      expect(container.querySelector("dialog[open]")?.textContent).toContain(
        "Leave without saving?",
      );
      await clickButton("Leave", 1);
      await advance(0);

      expect(nav.pushed).toHaveLength(1);
      expect(nav.hrefToSearch(nav.pushed[0]!)).toBe("q=Alpha&id=RS-ALPHA-028");
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-ALPHA-028");
      expect(nextLink()?.getAttribute("href")).toBe(
        "/admin/records?q=Alpha&id=RS-ALPHA-028&page=2",
      );

      await act(async () => {
        nav.setDirty(false);
        nav.defer = false;
        nav.publish("");
      });
    }
  });

  it("reconciles Back navigation cleanly after deferred close and coalesced reopen", async () => {
    await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-028"));
    nav.defer = true;
    nav.delivery = "coalesced";

    await clickButton("Close detail", 1);
    await act(async () => {
      rowLinkFor("RS-ALPHA-028", false)!.click();
    });
    expect(nav.detail.open).toBe(true);

    // Back to list-only URL clears pending queue and keeps follow-up filters clean.
    await traverse("q=Alpha");
    expect(nav.detail.open).toBe(false);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

    nav.replaced = [];
    await toggleFilter("Memo");
    expect(nav.replaced).toEqual(["/admin/records?q=Alpha&type=Memo"]);
    expect(nav.detail.open).toBe(false);

    // Deferred close followed by Back to the committed detail URL restores the detail.
    nav.defer = false;
    await act(async () => nav.publish("q=Alpha&id=RS-ALPHA-028"));
    nav.defer = true;
    await clickButton("Close detail", 1);
    expect(nav.detail.open).toBe(false);

    await traverse("q=Alpha&id=RS-ALPHA-028");
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe("RS-ALPHA-028");
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&id=RS-ALPHA-028&page=2");
  });

  it("preserves accepted row selection, dialog instance and draft across deferred Next and ordered or coalesced delivery", async () => {
    // 1. Actual interaction after optimistic pagination (Next switches to page 2 rows, then row click).
    for (const mobile of [false, true]) {
      for (const delivery of ["ordered", "coalesced"] as const) {
        nav.defer = false;
        nav.deferPush = true;
        nav.delivery = delivery;
        nav.pending = [];
        nav.pushed = [];
        nav.detailEvents = [];

        await act(async () => {
          nextLink()!.click();
        });
        expect(nav.pushed).toEqual(["/admin/records?page=2"]);
        expect(visibleRowTitles()).toHaveLength(7);
        expect(nextLink()).toBeNull();
        expect(prevLink()?.getAttribute("href")).toBe("/admin/records");
        expect(rowLinkFor("RS-BETA-004", mobile)).toBeUndefined();

        const page2Row = rowLinkFor("RS-ALPHA-007", mobile);
        expect(page2Row?.getAttribute("href")).toBe("/admin/records?page=2&id=RS-ALPHA-007");
        await act(async () => {
          page2Row!.click();
        });
        const openedInstance = nav.detail.instanceId;
        await act(async () => {
          nav.detail.setDraft!("page 2 unsaved draft");
        });
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-ALPHA-007");
        expect(nav.detail.draft).toBe("page 2 unsaved draft");
        expect(prevLink()?.getAttribute("href")).toBe("/admin/records?id=RS-ALPHA-007");

        if (delivery === "ordered") {
          expect(nav.pending).toEqual([
            "/admin/records?page=2",
            "/admin/records?page=2&id=RS-ALPHA-007",
          ]);
          await acknowledgeNext();
          expect(nav.search).toBe("page=2");
          expect(nav.detail.open).toBe(true);
          expect(nav.detail.recordId).toBe("RS-ALPHA-007");
          expect(nav.detail.instanceId).toBe(openedInstance);
          expect(nav.detail.draft).toBe("page 2 unsaved draft");
          expect(nav.detailEvents).not.toContain(`unmount:${openedInstance}`);
          expect(prevLink()?.getAttribute("href")).toBe("/admin/records?id=RS-ALPHA-007");
        } else {
          expect(nav.pending).toEqual(["/admin/records?page=2&id=RS-ALPHA-007"]);
        }

        await acknowledgeNext();
        expect(nav.search).toBe("page=2&id=RS-ALPHA-007");
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-ALPHA-007");
        expect(nav.detail.instanceId).toBe(openedInstance);
        expect(nav.detail.draft).toBe("page 2 unsaved draft");
        expect(nav.detailEvents).not.toContain(`unmount:${openedInstance}`);
        expect(nav.pending).toEqual([]);

        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }

    // 2. Same-turn Next plus still-visible page 1 row activation before optimistic page 2 commits.
    for (const mobile of [false, true]) {
      for (const delivery of ["ordered", "coalesced"] as const) {
        nav.defer = false;
        nav.deferPush = true;
        nav.delivery = delivery;
        nav.pending = [];
        nav.pushed = [];
        nav.detailEvents = [];

        const next = nextLink()!;
        const stillVisibleRow = rowLinkFor("RS-BETA-004", mobile)!;
        expect(stillVisibleRow.getAttribute("href")).toBe("/admin/records?id=RS-BETA-004");
        await act(async () => {
          next.click();
          stillVisibleRow.click();
        });
        const openedInstance = nav.detail.instanceId;
        await act(async () => {
          nav.detail.setDraft!("same-turn draft");
        });
        expect(nav.pushed).toEqual(["/admin/records?page=2", "/admin/records?id=RS-BETA-004"]);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-BETA-004");
        expect(nav.detail.draft).toBe("same-turn draft");
        expect(nextLink()?.getAttribute("href")).toBe("/admin/records?id=RS-BETA-004&page=2");

        if (delivery === "ordered") {
          expect(nav.pending).toEqual(["/admin/records?page=2", "/admin/records?id=RS-BETA-004"]);
          await acknowledgeNext();
          expect(nav.search).toBe("page=2");
          expect(nav.detail.open).toBe(true);
          expect(nav.detail.recordId).toBe("RS-BETA-004");
          expect(nav.detail.instanceId).toBe(openedInstance);
          expect(nav.detail.draft).toBe("same-turn draft");
          expect(nav.detailEvents).not.toContain(`unmount:${openedInstance}`);
          expect(nextLink()?.getAttribute("href")).toBe("/admin/records?id=RS-BETA-004&page=2");
        } else {
          expect(nav.pending).toEqual(["/admin/records?id=RS-BETA-004"]);
        }

        await acknowledgeNext();
        expect(nav.search).toBe("id=RS-BETA-004");
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-BETA-004");
        expect(nav.detail.instanceId).toBe(openedInstance);
        expect(nav.detail.draft).toBe("same-turn draft");
        expect(nav.detailEvents).not.toContain(`unmount:${openedInstance}`);
        expect(nav.pending).toEqual([]);

        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }
  });

  it("preserves accepted row selection, dialog instance and draft across deferred Previous and ordered or coalesced delivery", async () => {
    for (const delivery of ["ordered", "coalesced"] as const) {
      await act(async () => nav.publish("page=2"));
      nav.defer = false;
      nav.deferPush = true;
      nav.delivery = delivery;
      nav.pending = [];
      nav.pushed = [];
      nav.detailEvents = [];

      // Actual interaction: Previous switches optimistically to page 1, then click visible page 1 row.
      await act(async () => {
        prevLink()!.click();
      });
      expect(nav.pushed).toEqual(["/admin/records"]);
      expect(visibleRowTitles()).toHaveLength(25);
      expect(prevLink()).toBeNull();
      expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");

      const page1Row = rowLinkFor("RS-BETA-004", false)!;
      expect(page1Row.getAttribute("href")).toBe("/admin/records?id=RS-BETA-004");
      await act(async () => {
        page1Row.click();
      });
      const openedInstance = nav.detail.instanceId;
      await act(async () => {
        nav.detail.setDraft!("page 1 after prev draft");
      });

      if (delivery === "ordered") {
        await acknowledgeNext();
        expect(nav.search).toBe("");
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-BETA-004");
        expect(nav.detail.instanceId).toBe(openedInstance);
        expect(nav.detail.draft).toBe("page 1 after prev draft");
        expect(nav.detailEvents).not.toContain(`unmount:${openedInstance}`);
      }

      await acknowledgeNext();
      expect(nav.search).toBe("id=RS-BETA-004");
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-BETA-004");
      expect(nav.detail.instanceId).toBe(openedInstance);
      expect(nav.detail.draft).toBe("page 1 after prev draft");
      expect(nav.pending).toEqual([]);

      // Same-turn Previous plus still-visible page 2 row activation.
      nav.deferPush = false;
      await act(async () => nav.publish("page=2"));
      nav.deferPush = true;
      nav.pending = [];
      nav.pushed = [];
      nav.detailEvents = [];

      const prev = prevLink()!;
      const stillVisiblePage2Row = rowLinkFor("RS-ALPHA-007", false)!;
      expect(stillVisiblePage2Row.getAttribute("href")).toBe(
        "/admin/records?page=2&id=RS-ALPHA-007",
      );
      await act(async () => {
        prev.click();
        stillVisiblePage2Row.click();
      });
      const sameTurnInstance = nav.detail.instanceId;
      await act(async () => {
        nav.detail.setDraft!("same-turn prev draft");
      });

      if (delivery === "ordered") {
        await acknowledgeNext();
        expect(nav.search).toBe("");
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-ALPHA-007");
        expect(nav.detail.instanceId).toBe(sameTurnInstance);
        expect(nav.detail.draft).toBe("same-turn prev draft");
        expect(nav.detailEvents).not.toContain(`unmount:${sameTurnInstance}`);
      }

      await acknowledgeNext();
      expect(nav.search).toBe("page=2&id=RS-ALPHA-007");
      expect(nav.detail.open).toBe(true);
      expect(nav.detail.recordId).toBe("RS-ALPHA-007");
      expect(nav.detail.instanceId).toBe(sameTurnInstance);
      expect(nav.detail.draft).toBe("same-turn prev draft");
      expect(nav.pending).toEqual([]);

      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }
  });

  it("handles mixed transitions, second close and independent page changes with deferred pagination", async () => {
    // Mixed: deferred search replace -> deferred Next -> deferred page-2 row -> separate ordered acks.
    nav.defer = true;
    nav.deferPush = true;
    nav.delivery = "ordered";

    await typeSearch("Alpha");
    await advance(300);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");

    await act(async () => {
      nextLink()!.click();
    });
    expect(visibleRowTitles()).toHaveLength(3);
    expect(prevLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha");
    const page2AlphaRow = rowLinks()[0]!;
    const expectedAlphaHref = page2AlphaRow.getAttribute("href")!;
    expect(expectedAlphaHref).toMatch(/^\/admin\/records\?q=Alpha&page=2&id=RS-ALPHA-\d{3}$/);
    const expectedAlphaId = new URL(
      expectedAlphaHref,
      "https://synthetic.invalid",
    ).searchParams.get("id")!;

    await act(async () => {
      page2AlphaRow.click();
    });
    const openedInstance = nav.detail.instanceId;
    await act(async () => {
      nav.detail.setDraft!("mixed transition draft");
    });

    await acknowledgeNext();
    expect(nav.search).toBe("q=Alpha");
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe(expectedAlphaId);
    expect(nav.detail.instanceId).toBe(openedInstance);
    expect(nav.detail.draft).toBe("mixed transition draft");

    await acknowledgeNext();
    expect(nav.search).toBe("q=Alpha&page=2");
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe(expectedAlphaId);
    expect(nav.detail.instanceId).toBe(openedInstance);
    expect(nav.detail.draft).toBe("mixed transition draft");

    await acknowledgeNext();
    expect(nav.search).toBe(`q=Alpha&page=2&id=${expectedAlphaId}`);
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.instanceId).toBe(openedInstance);
    expect(nav.detail.draft).toBe("mixed transition draft");
    expect(nav.pending).toEqual([]);

    // Second close on page 2 after coalesced reopen keeps page=2 and stays closed.
    nav.delivery = "coalesced";
    nav.deferPush = false;
    await clickButton("Close detail", 1);
    expect(nav.replaced.at(-1)).toBe("/admin/records?q=Alpha&page=2");
    expect(nav.detail.open).toBe(false);
    expect(prevLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha");

    await act(async () => {
      rowLinkFor(expectedAlphaId, false)!.click();
    });
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe(expectedAlphaId);

    await clickButton("Close detail", 1);
    expect(nav.replaced.at(-1)).toBe("/admin/records?q=Alpha&page=2");
    expect(nav.detail.open).toBe(false);
    await acknowledgeNext();
    expect(nav.search).toBe("q=Alpha&page=2");
    expect(nav.detail.open).toBe(false);
    expect(visibleRowTitles()).toHaveLength(3);
    expect(prevLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha");

    // Mixed: open detail on page 1 -> deferred Next -> deferred Close detail keeps page=2 and stays closed.
    nav.defer = false;
    nav.deferPush = false;
    await act(async () => nav.publish("id=RS-BETA-004"));
    nav.defer = true;
    nav.deferPush = true;
    nav.delivery = "ordered";
    nav.pending = [];
    nav.replaced = [];

    const openBeforeNext = nav.detail.instanceId;
    await act(async () => {
      nav.detail.setDraft!("keep across next");
    });
    await act(async () => {
      nextLink()!.click();
    });
    expect(visibleRowTitles()).toHaveLength(7);
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.instanceId).toBe(openBeforeNext);
    expect(nav.detail.draft).toBe("keep across next");

    await clickButton("Close detail", 1);
    expect(nav.replaced).toEqual(["/admin/records?page=2"]);
    expect(nav.detail.open).toBe(false);

    await acknowledgeNext();
    expect(nav.search).toBe("id=RS-BETA-004&page=2");
    expect(nav.detail.open).toBe(false);
    expect(visibleRowTitles()).toHaveLength(7);

    await acknowledgeNext();
    expect(nav.search).toBe("page=2");
    expect(nav.detail.open).toBe(false);
    expect(nav.pending).toEqual([]);

    // Mixed: deferred Next followed by filter replace resets page cleanly without stale page ack flash.
    nav.defer = false;
    nav.deferPush = false;
    await act(async () => nav.publish(""));
    nav.defer = true;
    nav.deferPush = true;
    nav.delivery = "ordered";
    nav.pending = [];

    await act(async () => {
      nextLink()!.click();
    });
    expect(visibleRowTitles()).toHaveLength(7);
    await toggleFilter("Memo");
    expect(visibleRowTitles()).toHaveLength(16);
    expect(nextLink()).toBeNull();
    expect(prevLink()).toBeNull();

    await acknowledgeNext();
    expect(nav.search).toBe("page=2");
    expect(visibleRowTitles()).toHaveLength(16);
    await acknowledgeNext();
    expect(nav.search).toBe("type=Memo");
    expect(visibleRowTitles()).toHaveLength(16);
    expect(nav.pending).toEqual([]);

    // Independent page changes: immediate Next/Previous and rapid deferred Next -> Previous.
    nav.defer = false;
    nav.deferPush = false;
    await act(async () => nav.publish(""));

    await act(async () => {
      nextLink()!.click();
    });
    expect(nav.search).toBe("page=2");
    expect(visibleRowTitles()).toHaveLength(7);
    await act(async () => {
      prevLink()!.click();
    });
    expect(nav.search).toBe("");
    expect(visibleRowTitles()).toHaveLength(25);

    nav.deferPush = true;
    nav.delivery = "ordered";
    nav.pending = [];
    await act(async () => {
      nextLink()!.click();
    });
    expect(visibleRowTitles()).toHaveLength(7);
    await act(async () => {
      prevLink()!.click();
    });
    expect(visibleRowTitles()).toHaveLength(25);
    await acknowledgeNext();
    expect(nav.search).toBe("page=2");
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");
    await acknowledgeNext();
    expect(nav.search).toBe("");
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nav.pending).toEqual([]);
  });

  it("ignores modified clicks on PaginationBar Next and Previous without changing page", async () => {
    const modifiers: Array<MouseEventInit> = [
      { metaKey: true, button: 0 },
      { ctrlKey: true, button: 0 },
      { shiftKey: true, button: 0 },
      { altKey: true, button: 0 },
      { button: 1 },
    ];

    // Modified clicks on Next do not push or change page optimistically.
    nav.deferPush = true;
    nav.delivery = "ordered";
    for (const init of modifiers) {
      await act(async () => {
        nextLink()!.dispatchEvent(
          new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
        );
      });
    }
    expect(nav.pushed).toEqual([]);
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");

    // Normal unmodified Next click afterwards works cleanly.
    await act(async () => {
      nextLink()!.click();
    });
    expect(nav.pushed).toEqual(["/admin/records?page=2"]);
    expect(visibleRowTitles()).toHaveLength(7);
    await acknowledgeNext();
    expect(nav.search).toBe("page=2");

    // Modified clicks on Previous do not push or change page optimistically.
    nav.pushed = [];
    for (const init of modifiers) {
      await act(async () => {
        prevLink()!.dispatchEvent(
          new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
        );
      });
    }
    expect(nav.pushed).toEqual([]);
    expect(visibleRowTitles()).toHaveLength(7);
    expect(prevLink()?.getAttribute("href")).toBe("/admin/records");

    // Normal unmodified Previous click afterwards works cleanly.
    await act(async () => {
      prevLink()!.click();
    });
    expect(nav.pushed).toEqual(["/admin/records"]);
    expect(visibleRowTitles()).toHaveLength(25);
    await acknowledgeNext();
    expect(nav.search).toBe("");
    expect(nav.pending).toEqual([]);
  });

  it("respects unsaved-changes Stay/Leave and Back for PaginationBar Next and Previous", async () => {
    // Unsaved-changes guard Stay and Leave on Next (preserving open detail instance & draft on Stay/Leave).
    await act(async () => {
      nav.publish("id=RS-BETA-004");
      nav.setDirty(true);
    });
    const detailInstance = nav.detail.instanceId;
    await act(async () => {
      nav.detail.setDraft!("dirty draft");
    });
    nav.deferPush = true;
    nav.delivery = "ordered";
    nav.pending = [];
    nav.pushed = [];
    nav.detailEvents = [];

    await act(async () => {
      nextLink()!.click();
    });
    expect(container.querySelector("dialog[open]")?.textContent).toContain("Leave without saving?");
    expect(nav.pushed).toEqual([]);
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nav.detail.instanceId).toBe(detailInstance);
    expect(nav.detail.draft).toBe("dirty draft");

    await clickButton("Stay", 1);
    await advance(0);
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(nav.pushed).toEqual([]);
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.instanceId).toBe(detailInstance);
    expect(nav.detail.draft).toBe("dirty draft");

    await act(async () => {
      nextLink()!.click();
    });
    await clickButton("Leave", 1);
    await advance(0);
    expect(nav.pushed).toHaveLength(1);
    expect(nav.hrefToSearch(nav.pushed[0]!)).toBe("id=RS-BETA-004&page=2");
    expect(visibleRowTitles()).toHaveLength(7);
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.instanceId).toBe(detailInstance);
    expect(nav.detail.draft).toBe("dirty draft");
    expect(nav.detailEvents).not.toContain(`unmount:${detailInstance}`);

    // Unsaved-changes guard Stay and Leave on Previous.
    await acknowledgeNext();
    expect(nav.search).toBe("id=RS-BETA-004&page=2");
    expect(nav.detail.instanceId).toBe(detailInstance);
    expect(nav.detail.draft).toBe("dirty draft");
    nav.pushed = [];
    await act(async () => {
      prevLink()!.click();
    });
    expect(container.querySelector("dialog[open]")?.textContent).toContain("Leave without saving?");
    expect(nav.pushed).toEqual([]);
    expect(visibleRowTitles()).toHaveLength(7);

    await clickButton("Stay", 1);
    await advance(0);
    expect(nav.pushed).toEqual([]);
    expect(visibleRowTitles()).toHaveLength(7);
    expect(nav.detail.instanceId).toBe(detailInstance);
    expect(nav.detail.draft).toBe("dirty draft");

    await act(async () => {
      prevLink()!.click();
    });
    await clickButton("Leave", 1);
    await advance(0);
    expect(nav.pushed).toHaveLength(1);
    expect(nav.hrefToSearch(nav.pushed[0]!)).toBe("id=RS-BETA-004");
    expect(visibleRowTitles()).toHaveLength(25);
    await acknowledgeNext();
    expect(nav.search).toBe("id=RS-BETA-004");
    expect(nav.detail.instanceId).toBe(detailInstance);
    expect(nav.detail.draft).toBe("dirty draft");

    // Back navigation clears pending deferred Next + row selection cleanly.
    await act(async () => {
      nav.setDirty(false);
      nav.deferPush = false;
      nav.publish("");
    });
    nav.defer = true;
    nav.deferPush = true;
    nav.delivery = "ordered";
    nav.pending = [];
    nav.replaced = [];

    await act(async () => {
      nextLink()!.click();
    });
    await act(async () => {
      rowLinkFor("RS-ALPHA-007", false)!.click();
    });
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.recordId).toBe("RS-ALPHA-007");

    await traverse("");
    expect(nav.detail.open).toBe(false);
    expect(visibleRowTitles()).toHaveLength(25);
    expect(nextLink()?.getAttribute("href")).toBe("/admin/records?page=2");
    expect(prevLink()).toBeNull();

    await toggleFilter("Memo");
    expect(nav.replaced).toEqual(["/admin/records?type=Memo"]);
    expect(nav.detail.open).toBe(false);
  });

  async function expectBackStayThenLeave({
    stack,
    detailUrl,
    detailKey,
    returnUrl,
    returnKey,
    historyLength,
    detailIndex,
    instanceId,
    draft,
    expectClosedAfterLeave = true,
  }: {
    stack: ReturnType<typeof installHistoryStack>;
    detailUrl: string;
    detailKey: string | undefined;
    returnUrl: string;
    returnKey?: string | undefined;
    historyLength: number;
    detailIndex: number;
    instanceId: number;
    draft: string;
    expectClosedAfterLeave?: boolean;
  }) {
    const stateKey = () => (dom.window.history.state as { key?: string } | null)?.key;
    await act(async () => {
      dom.window.history.go(-1);
    });
    expect(container.querySelector("dialog[open]")?.textContent).toContain("Leave without saving?");
    await advance(1600);
    expect(container.textContent).not.toContain("Browser history could not return to this form");
    expect(button("Leave")?.disabled).toBe(false);
    expect(dom.window.location.href).toBe(detailUrl);

    await clickButton("Stay", 1);
    await advance(2000);
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(dom.window.location.href).toBe(detailUrl);
    expect(stateKey()).toBe(detailKey);
    expect(dom.window.history.length).toBe(historyLength);
    expect(stack.index).toBe(detailIndex);
    expect(nav.detail.open).toBe(true);
    expect(nav.detail.instanceId).toBe(instanceId);
    expect(nav.detail.draft).toBe(draft);
    expect(nav.detailEvents).not.toContain(`unmount:${instanceId}`);

    const pushesBeforeLeave = nav.pushed.length;
    await act(async () => {
      dom.window.history.go(-1);
    });
    expect(button("Leave")?.disabled).toBe(false);
    await clickButton("Leave", 1);
    await advance(0);
    expect(dom.window.location.href).toBe(returnUrl);
    if (returnKey !== undefined) expect(stateKey()).toBe(returnKey);
    expect(dom.window.history.length).toBe(historyLength);
    expect(stack.index).toBe(detailIndex - 1);
    expect(nav.pushed.length).toBe(pushesBeforeLeave);
    if (expectClosedAfterLeave) expect(nav.detail.open).toBe(false);
    expect(container.querySelector("dialog[open]")).toBeNull();
  }

  it("syncs dirty Back guard target when deferred row detail commits after edit, on desktop and mobile", async () => {
    for (const mobile of [false, true]) {
      const listUrl = "https://synthetic.invalid/admin/records";
      const detailUrl = "https://synthetic.invalid/admin/records?id=RS-BETA-004";
      const stack = installHistoryStack(listUrl);
      try {
        nav.defer = false;
        nav.deferPush = true;
        nav.delivery = "ordered";
        nav.pending = [];
        nav.pendingModes = [];
        nav.pushed = [];
        nav.detailEvents = [];

        await act(async () => {
          rowLinkFor("RS-BETA-004", mobile)!.click();
        });
        const instanceId = nav.detail.instanceId;
        expect(nav.detail.open).toBe(true);
        expect(dom.window.location.href).toBe(listUrl);
        expect(dom.window.history.length).toBe(1);

        // Edit before push commits: real useUnsavedChangesGuard registers dirty while URL is still A.
        await editDetailDraft("unsaved edit before ack");
        expect(nav.detail.dirty).toBe(true);
        expect(nav.dirty).toBe(false);

        await acknowledgeNext();
        const detailKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(detailKey).toBeTruthy();

        await expectBackStayThenLeave({
          stack,
          detailUrl,
          detailKey,
          returnUrl: listUrl,
          historyLength: 2,
          detailIndex: 1,
          instanceId,
          draft: "unsaved edit before ack",
        });
      } finally {
        stack.restore();
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }
  });

  it("handles edit after ack and ignores canceled or modified row navigation", async () => {
    const listUrl = "https://synthetic.invalid/admin/records";
    const detailUrl = "https://synthetic.invalid/admin/records?id=RS-BETA-004";
    const stack = installHistoryStack(listUrl);
    try {
      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      nav.pushed = [];

      await act(async () => {
        rowLinkFor("RS-BETA-004", false)!.click();
      });
      const instanceId = nav.detail.instanceId;
      await acknowledgeNext();
      const detailKey = (dom.window.history.state as { key?: string } | null)?.key;
      await editDetailDraft("edit after ack");

      // Modified click and canceled dirty-guarded row click (Stay) keep dirty detail target intact.
      const suppressJsdomTabOpen = (event: globalThis.MouseEvent) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          event.preventDefault();
        }
      };
      dom.window.addEventListener("click", suppressJsdomTabOpen);
      try {
        await act(async () => {
          rowLinkFor("RS-BETA-003", false)!.dispatchEvent(
            new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
          );
        });
      } finally {
        dom.window.removeEventListener("click", suppressJsdomTabOpen);
      }
      await act(async () => {
        rowLinkFor("RS-BETA-003", false)!.click();
      });
      expect(container.querySelector("dialog[open]")?.textContent).toContain(
        "Leave without saving?",
      );
      await clickButton("Stay", 1);
      await advance(0);
      expect(nav.detail.recordId).toBe("RS-BETA-004");

      await expectBackStayThenLeave({
        stack,
        detailUrl,
        detailKey,
        returnUrl: listUrl,
        historyLength: 2,
        detailIndex: 1,
        instanceId,
        draft: "edit after ack",
      });

      // Deferred row click canceled by Close detail before ack does not sync on late row ack.
      nav.defer = true;
      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      await act(async () => {
        nav.setDirty(true);
      });
      await act(async () => {
        rowLinkFor("RS-BETA-004", false)!.click();
      });
      await clickButton("Leave", 1);
      await advance(0);
      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);
      await acknowledgeNext();
      expect(dom.window.location.href).toBe(detailUrl);
      expect(nav.detail.open).toBe(false);
      await acknowledgeNext();
      expect(dom.window.location.href).toBe(listUrl);
      await act(async () => {
        nav.setDirty(false);
      });
    } finally {
      stack.restore();
      nav.defer = false;
      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }
  });

  it("syncs dirty Back guard across same-record reopen (committed close, ordered, and coalesced)", async () => {
    const listUrl = "https://synthetic.invalid/admin/records?q=Alpha";
    const detailHref = "/admin/records?q=Alpha&id=RS-ALPHA-028";
    const detailUrl = `https://synthetic.invalid${detailHref}`;

    // A. Ordered deferred close -> reopen (edit before close ack and after close ack).
    for (const editAfterCloseAck of [false, true]) {
      const stack = installHistoryStack(listUrl);
      try {
        await act(async () => {
          stack.pushEntry(detailHref);
        });
        nav.defer = true;
        nav.deferPush = true;
        nav.delivery = "ordered";
        nav.pending = [];
        nav.pendingModes = [];

        await clickButton("Close detail", 1);
        await act(async () => {
          rowLinkFor("RS-ALPHA-028", false)!.click();
        });
        const instanceId = nav.detail.instanceId;
        if (!editAfterCloseAck) await editDetailDraft("ordered reopen draft");
        await acknowledgeNext();
        expect(dom.window.location.href).toBe(listUrl);
        if (editAfterCloseAck) await editDetailDraft("ordered reopen draft");
        await acknowledgeNext();
        const reopenedKey = (dom.window.history.state as { key?: string } | null)?.key;

        await expectBackStayThenLeave({
          stack,
          detailUrl,
          detailKey: reopenedKey,
          returnUrl: listUrl,
          historyLength: 3,
          detailIndex: 2,
          instanceId,
          draft: "ordered reopen draft",
        });
      } finally {
        stack.restore();
        nav.defer = false;
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }

    // B. Coalesced deferred close -> deferred reopen (same URL, distinct pushed state key).
    const coalescedStack = installHistoryStack(listUrl);
    try {
      await act(async () => {
        coalescedStack.pushEntry(detailHref);
      });
      const firstKey = (dom.window.history.state as { key?: string } | null)?.key;
      nav.defer = true;
      nav.deferPush = true;
      nav.delivery = "coalesced";
      nav.pending = [];
      nav.pendingModes = [];

      await clickButton("Close detail", 1);
      await act(async () => {
        rowLinkFor("RS-ALPHA-028", false)!.click();
      });
      const instanceId = nav.detail.instanceId;
      await editDetailDraft("coalesced reopen draft");
      await acknowledgeNext();
      const secondKey = (dom.window.history.state as { key?: string } | null)?.key;
      expect(secondKey).not.toBe(firstKey);

      await expectBackStayThenLeave({
        stack: coalescedStack,
        detailUrl,
        detailKey: secondKey,
        returnUrl: detailUrl,
        returnKey: firstKey,
        historyLength: 3,
        detailIndex: 2,
        instanceId,
        draft: "coalesced reopen draft",
        expectClosedAfterLeave: false,
      });
    } finally {
      coalescedStack.restore();
      nav.defer = false;
      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }

    // C. Committed close -> deferred reopen of same record.
    const committedStack = installHistoryStack(listUrl);
    try {
      await act(async () => {
        committedStack.pushEntry(detailHref);
      });
      nav.defer = false;
      nav.deferPush = false;
      await clickButton("Close detail", 1);
      expect(dom.window.location.href).toBe(listUrl);

      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      await act(async () => {
        rowLinkFor("RS-ALPHA-028", false)!.click();
      });
      const instanceId = nav.detail.instanceId;
      await editDetailDraft("reopen after committed close");
      await acknowledgeNext();
      const detailKey = (dom.window.history.state as { key?: string } | null)?.key;

      await expectBackStayThenLeave({
        stack: committedStack,
        detailUrl,
        detailKey,
        returnUrl: listUrl,
        historyLength: 3,
        detailIndex: 2,
        instanceId,
        draft: "reopen after committed close",
      });
    } finally {
      committedStack.restore();
      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }
  });

  it("syncs dirty Back guard across ordered intermediate pagination and coalesced delivery", async () => {
    const listUrl = "https://synthetic.invalid/admin/records";
    const page2Url = "https://synthetic.invalid/admin/records?page=2";
    const detailUrl = "https://synthetic.invalid/admin/records?page=2&id=RS-ALPHA-007";

    for (const editAfterPageAck of [false, true]) {
      const stack = installHistoryStack(listUrl);
      try {
        nav.defer = false;
        nav.deferPush = true;
        nav.delivery = "ordered";
        nav.pending = [];
        nav.pendingModes = [];

        await act(async () => {
          nextLink()!.click();
        });
        await act(async () => {
          rowLinkFor("RS-ALPHA-007", false)!.click();
        });
        const instanceId = nav.detail.instanceId;
        if (!editAfterPageAck) await editDetailDraft("ordered page2 draft");
        await acknowledgeNext();
        expect(dom.window.location.href).toBe(page2Url);
        if (editAfterPageAck) await editDetailDraft("ordered page2 draft");
        await acknowledgeNext();
        const detailKey = (dom.window.history.state as { key?: string } | null)?.key;

        await expectBackStayThenLeave({
          stack,
          detailUrl,
          detailKey,
          returnUrl: page2Url,
          historyLength: 3,
          detailIndex: 2,
          instanceId,
          draft: "ordered page2 draft",
        });
      } finally {
        stack.restore();
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }

    const coalescedStack = installHistoryStack(listUrl);
    try {
      nav.defer = false;
      nav.deferPush = true;
      nav.delivery = "coalesced";
      nav.pending = [];
      nav.pendingModes = [];

      await act(async () => {
        nextLink()!.click();
      });
      await act(async () => {
        rowLinkFor("RS-ALPHA-007", false)!.click();
      });
      const instanceId = nav.detail.instanceId;
      await editDetailDraft("coalesced page2 draft");
      await acknowledgeNext();
      const detailKey = (dom.window.history.state as { key?: string } | null)?.key;

      await expectBackStayThenLeave({
        stack: coalescedStack,
        detailUrl,
        detailKey,
        returnUrl: listUrl,
        historyLength: 2,
        detailIndex: 1,
        instanceId,
        draft: "coalesced page2 draft",
      });
    } finally {
      coalescedStack.restore();
      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }
  });

  it("preserves acknowledged intermediate pagination P on Back/Stay before deferred row B lands", async () => {
    const listUrl = "https://synthetic.invalid/admin/records";
    const page2Url = "https://synthetic.invalid/admin/records?page=2";
    const detailHref = "/admin/records?page=2&id=RS-ALPHA-007";
    const detailUrl = `https://synthetic.invalid${detailHref}`;
    const stateKey = () => (dom.window.history.state as { key?: string } | null)?.key;

    // A. Ordered Next P -> Row B with Back/Stay >1500ms after P commits and before B lands
    // (covers edit before P lands and edit-after-P control).
    for (const editAfterPageAck of [false, true]) {
      const stack = installHistoryStack(listUrl);
      try {
        const listKey = stateKey();
        expect(listKey).toBeTruthy();
        nav.defer = false;
        nav.deferPush = true;
        nav.delivery = "ordered";
        nav.pending = [];
        nav.pendingModes = [];
        nav.pushed = [];
        nav.detailEvents = [];

        await act(async () => {
          nextLink()!.click();
        });
        await act(async () => {
          rowLinkFor("RS-ALPHA-007", false)!.click();
        });
        const instanceId = nav.detail.instanceId;
        const draft = editAfterPageAck ? "draft edited after P" : "draft edited before P";
        expect(nav.pending).toEqual(["/admin/records?page=2", detailHref]);
        expect(nav.detail.open).toBe(true);
        expect(dom.window.location.href).toBe(listUrl);

        if (!editAfterPageAck) {
          await editDetailDraft(draft);
          expect(nav.detail.dirty).toBe(true);
        }

        // Acknowledge P only; B remains deferred.
        await acknowledgeNext();
        const page2Key = stateKey();
        expect(page2Key).toBeTruthy();
        expect(page2Key).not.toBe(listKey);
        expect(dom.window.location.href).toBe(page2Url);
        expect(dom.window.history.length).toBe(2);
        expect(stack.index).toBe(1);
        expect(nav.pending).toEqual([detailHref]);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(instanceId);

        if (editAfterPageAck) {
          await editDetailDraft(draft);
          expect(nav.detail.dirty).toBe(true);
        }

        // Back while B remains deferred for >1500ms, then Stay.
        await act(async () => {
          dom.window.history.go(-1);
        });
        expect(container.querySelector("dialog[open]")?.textContent).toContain(
          "Leave without saving?",
        );
        await advance(1600);
        expect(container.textContent).not.toContain(
          "Browser history could not return to this form",
        );
        expect(button("Leave")?.disabled).toBe(false);
        expect(dom.window.location.href).toBe(page2Url);
        expect(stateKey()).toBe(page2Key);

        await clickButton("Stay", 1);
        await advance(2000);
        expect(container.querySelector("dialog[open]")).toBeNull();
        expect(container.textContent).not.toContain(
          "Browser history could not return to this form",
        );
        expect(dom.window.location.href).toBe(page2Url);
        expect(stateKey()).toBe(page2Key);
        expect(dom.window.history.length).toBe(2);
        expect(stack.index).toBe(1);
        expect(stack.entries.map((entry) => entry.href)).toEqual([listUrl, page2Url]);
        expect((stack.entries[0]?.state as { key?: string } | null)?.key).toBe(listKey);
        expect((stack.entries[1]?.state as { key?: string } | null)?.key).toBe(page2Key);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-ALPHA-007");
        expect(nav.detail.instanceId).toBe(instanceId);
        expect(nav.detail.draft).toBe(draft);
        expect(nav.detailEvents).not.toContain(`unmount:${instanceId}`);

        // Deliver B after Stay: same draft/instance preserved and Back/Stay -> Back/Leave returns to P.
        await acknowledgeNext();
        const detailKey = stateKey();
        expect(detailKey).toBeTruthy();
        expect(detailKey).not.toBe(page2Key);
        expect(nav.pending).toEqual([]);
        expect(dom.window.location.href).toBe(detailUrl);
        expect(dom.window.history.length).toBe(3);
        expect(stack.index).toBe(2);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(instanceId);
        expect(nav.detail.draft).toBe(draft);
        expect(nav.detailEvents).not.toContain(`unmount:${instanceId}`);

        await expectBackStayThenLeave({
          stack,
          detailUrl,
          detailKey,
          returnUrl: page2Url,
          returnKey: page2Key,
          historyLength: 3,
          detailIndex: 2,
          instanceId,
          draft,
        });
      } finally {
        stack.restore();
        nav.defer = false;
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }

    // B. Coalesced control: deferred Next P + Row B coalesces to single push B; Back returns to A.
    const coalescedStack = installHistoryStack(listUrl);
    try {
      const listKey = stateKey();
      nav.defer = false;
      nav.deferPush = true;
      nav.delivery = "coalesced";
      nav.pending = [];
      nav.pendingModes = [];
      nav.detailEvents = [];

      await act(async () => {
        nextLink()!.click();
      });
      await act(async () => {
        rowLinkFor("RS-ALPHA-007", false)!.click();
      });
      const instanceId = nav.detail.instanceId;
      await editDetailDraft("coalesced P-B draft");
      await acknowledgeNext();
      const detailKey = stateKey();
      expect(detailKey).toBeTruthy();
      expect(detailKey).not.toBe(listKey);

      await expectBackStayThenLeave({
        stack: coalescedStack,
        detailUrl,
        detailKey,
        returnUrl: listUrl,
        returnKey: listKey,
        historyLength: 2,
        detailIndex: 1,
        instanceId,
        draft: "coalesced P-B draft",
      });
    } finally {
      coalescedStack.restore();
      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }

    // C. Modified click and canceled navigation controls around intermediate pagination P.
    const controlStack = installHistoryStack(listUrl);
    try {
      nav.defer = true;
      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      nav.pushed = [];
      nav.detailEvents = [];

      // Modified click on Next does not push or queue intermediate P.
      const suppressJsdomTabOpen = (event: globalThis.MouseEvent) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          event.preventDefault();
        }
      };
      dom.window.addEventListener("click", suppressJsdomTabOpen);
      try {
        await act(async () => {
          nextLink()!.dispatchEvent(
            new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
          );
        });
      } finally {
        dom.window.removeEventListener("click", suppressJsdomTabOpen);
      }
      expect(nav.pushed).toEqual([]);
      expect(nav.pending).toEqual([]);

      // Defer Next P + Row B, edit B, ack P, then verify modified and dirty-canceled row clicks preserve P & B.
      await act(async () => {
        nextLink()!.click();
      });
      await act(async () => {
        rowLinkFor("RS-ALPHA-007", false)!.click();
      });
      const instanceId = nav.detail.instanceId;
      await editDetailDraft("control P-B draft");
      await acknowledgeNext();
      const page2Key = stateKey();
      expect(dom.window.location.href).toBe(page2Url);

      dom.window.addEventListener("click", suppressJsdomTabOpen);
      try {
        await act(async () => {
          rowLinkFor("RS-ALPHA-006", false)!.dispatchEvent(
            new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
          );
        });
      } finally {
        dom.window.removeEventListener("click", suppressJsdomTabOpen);
      }
      expect(nav.pending).toEqual([detailHref]);
      expect(nav.detail.recordId).toBe("RS-ALPHA-007");

      // Dirty-guarded click on another row followed by Stay cancels navigation and preserves P + pending B.
      await act(async () => {
        rowLinkFor("RS-ALPHA-006", false)!.click();
      });
      expect(container.querySelector("dialog[open]")?.textContent).toContain(
        "Leave without saving?",
      );
      await clickButton("Stay", 1);
      await advance(0);
      expect(nav.pending).toEqual([detailHref]);
      expect(dom.window.location.href).toBe(page2Url);
      expect(stateKey()).toBe(page2Key);
      expect(nav.detail.instanceId).toBe(instanceId);
      expect(nav.detail.draft).toBe("control P-B draft");

      await acknowledgeNext();
      const detailKey = stateKey();
      await expectBackStayThenLeave({
        stack: controlStack,
        detailUrl,
        detailKey,
        returnUrl: page2Url,
        returnKey: page2Key,
        historyLength: 3,
        detailIndex: 2,
        instanceId,
        draft: "control P-B draft",
      });

      // Canceled accepted detail (Close detail before P acks) does not sync external dirty guard when P commits.
      await act(async () => {
        nav.defer = false;
        nav.deferPush = false;
        dom.window.history.go(-1);
      });
      expect(dom.window.location.href).toBe(listUrl);
      nav.defer = true;
      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      await act(async () => {
        nav.setDirty(true);
      });
      await act(async () => {
        nextLink()!.click();
      });
      await clickButton("Leave", 1);
      await advance(0);
      await act(async () => {
        rowLinkFor("RS-ALPHA-007", false)!.click();
      });
      await clickButton("Leave", 1);
      await advance(0);
      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);
      await acknowledgeNext();
      expect(dom.window.location.href).toBe(page2Url);
      expect(nav.detail.open).toBe(false);
      await act(async () => {
        dom.window.history.go(-1);
      });
      await advance(1500);
      expect(container.textContent).toContain("Browser history could not return to this form");
      expect(dom.window.location.href).toBe(listUrl);
      await clickButton("Stay", 1);
      await advance(0);
    } finally {
      controlStack.restore();
      nav.defer = false;
      nav.deferPush = false;
      await act(async () => {
        nav.setDirty(false);
        nav.publish("");
      });
    }
  });

  it("excludes unrelated navigation and popstate from accepted-detail dirty sync", async () => {
    const listUrl = "https://synthetic.invalid/admin/records";
    const detailBUrl = "https://synthetic.invalid/admin/records?id=RS-BETA-004";
    const unrelatedHref = "/admin/records?q=Other";
    const stack = installHistoryStack(listUrl);
    try {
      // 1. Unrelated commit while accepted row B is pending discards tracking and never syncs.
      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      await act(async () => {
        nav.setDirty(true);
      });
      await act(async () => {
        rowLinkFor("RS-BETA-004", false)!.click();
      });
      await clickButton("Leave", 1);
      await advance(0);
      await act(async () => {
        nav.commit(unrelatedHref, "push");
      });
      expect(nav.detail.open).toBe(false);
      await act(async () => {
        dom.window.history.go(-1);
      });
      await advance(1500);
      expect(container.textContent).toContain("Browser history could not return to this form");
      expect(dom.window.location.href).toBe(listUrl);
      await clickButton("Stay", 1);
      await advance(0);

      // 2. Unnotified URL change after detail is already committed & dirty preserves strict mismatch.
      await act(async () => {
        nav.setDirty(false);
        nav.deferPush = false;
        stack.pushEntry("/admin/records?id=RS-BETA-004");
      });
      await editDetailDraft("strict mismatch check");
      dom.window.history.replaceState(
        { key: "unnotified-key" },
        "",
        "https://synthetic.invalid/admin/records?id=RS-BETA-004&foreign=drift",
      );
      await act(async () => {
        dom.window.history.go(-1);
      });
      await advance(1500);
      expect(container.textContent).toContain("Browser history could not return to this form");
      expect(dom.window.location.href).toBe(detailBUrl);
      await clickButton("Stay", 1);
      await advance(0);

      // 3. Clean popstate clears pending accepted-detail tracking even if popstate lands on B.
      await editDetailDraft("");
      await act(async () => {
        dom.window.history.go(-1);
      });
      nav.deferPush = true;
      nav.pending = [];
      nav.pendingModes = [];
      await act(async () => {
        rowLinkFor("RS-BETA-004", false)!.click();
      });
      await act(async () => {
        dom.window.history.forward();
      });
      expect(dom.window.location.href).toBe(detailBUrl);
      expect(nav.detail.open).toBe(true);
    } finally {
      stack.restore();
      nav.deferPush = false;
      await act(async () => {
        nav.setDirty(false);
        nav.publish("");
      });
    }
  });

  it("syncs dirty Back guard when committed list A defers open B, close A, reopen B and coalesces to one B", async () => {
    const listHref = "/admin/records?q=Alpha";
    const listUrl = `https://synthetic.invalid${listHref}`;
    const detailHref = "/admin/records?q=Alpha&id=RS-ALPHA-028";
    const detailUrl = `https://synthetic.invalid${detailHref}`;

    for (const mobile of [false, true]) {
      const stack = installHistoryStack(listUrl);
      try {
        await act(async () => {
          nav.publish("q=Alpha");
        });
        const listKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(listKey).toBeTruthy();

        nav.defer = true;
        nav.deferPush = true;
        nav.delivery = "coalesced";
        nav.pending = [];
        nav.pendingModes = [];
        nav.replaced = [];
        nav.pushed = [];
        nav.detailEvents = [];

        // Defer open B -> defer close to A -> defer reopen B before any commit.
        await act(async () => {
          rowLinkFor("RS-ALPHA-028", mobile)!.click();
        });
        const firstInstance = nav.detail.instanceId;
        expect(nav.detail.open).toBe(true);
        expect(dom.window.location.href).toBe(listUrl);

        await clickButton("Close detail", 1);
        expect(nav.detail.open).toBe(false);
        expect(dom.window.location.href).toBe(listUrl);

        await act(async () => {
          rowLinkFor("RS-ALPHA-028", mobile)!.click();
        });
        const reopenedInstance = nav.detail.instanceId;
        expect(reopenedInstance).toBeGreaterThan(firstInstance);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-ALPHA-028");
        expect(nav.pending).toEqual([detailHref]);
        expect(nav.pendingModes).toEqual(["push"]);
        expect(dom.window.location.href).toBe(listUrl);
        expect(dom.window.history.length).toBe(1);

        // Edit before the coalesced commit arrives; guard initially anchors to A.
        await editDetailDraft("coalesced reopen from list draft");
        expect(nav.detail.dirty).toBe(true);

        await acknowledgeNext();
        const detailKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(detailKey).toBeTruthy();
        expect(detailKey).not.toBe(listKey);
        expect(nav.pending).toEqual([]);
        expect(dom.window.location.href).toBe(detailUrl);
        expect(dom.window.history.length).toBe(2);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(reopenedInstance);
        expect(nav.detail.draft).toBe("coalesced reopen from list draft");
        expect(searchBox().value).toBe("Alpha");

        await expectBackStayThenLeave({
          stack,
          detailUrl,
          detailKey,
          returnUrl: listUrl,
          returnKey: listKey,
          historyLength: 2,
          detailIndex: 1,
          instanceId: reopenedInstance,
          draft: "coalesced reopen from list draft",
        });
        expect(searchBox().value).toBe("Alpha");
        expect(nextLink()?.getAttribute("href")).toBe("/admin/records?q=Alpha&page=2");
      } finally {
        stack.restore();
        nav.defer = false;
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }
  });

  it("syncs dirty Back guard across ordered B, A, B delivery from committed list A", async () => {
    const listHref = "/admin/records?q=Alpha";
    const listUrl = `https://synthetic.invalid${listHref}`;
    const detailHref = "/admin/records?q=Alpha&id=RS-ALPHA-028";
    const detailUrl = `https://synthetic.invalid${detailHref}`;

    for (const editTiming of [
      "before-all",
      "after-first-b",
      "after-close-a",
      "after-final-b",
    ] as const) {
      const stack = installHistoryStack(listUrl);
      try {
        await act(async () => {
          nav.publish("q=Alpha");
        });
        const initialListKey = (dom.window.history.state as { key?: string } | null)?.key;

        nav.defer = true;
        nav.deferPush = true;
        nav.delivery = "ordered";
        nav.pending = [];
        nav.pendingModes = [];
        nav.replaced = [];
        nav.pushed = [];
        nav.detailEvents = [];

        await act(async () => {
          rowLinkFor("RS-ALPHA-028", false)!.click();
        });
        await clickButton("Close detail", 1);
        await act(async () => {
          rowLinkFor("RS-ALPHA-028", false)!.click();
        });
        const reopenedInstance = nav.detail.instanceId;
        const draft = `ordered B-A-B ${editTiming}`;
        expect(nav.pending).toEqual([detailHref, listHref, detailHref]);
        expect(nav.pendingModes).toEqual(["push", "replace", "push"]);

        if (editTiming === "before-all") await editDetailDraft(draft);

        // Commit 1: first push B.
        await acknowledgeNext();
        const firstBKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(dom.window.location.href).toBe(detailUrl);
        expect(dom.window.history.length).toBe(2);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(reopenedInstance);
        expect(nav.detailEvents).not.toContain(`unmount:${reopenedInstance}`);
        if (editTiming === "before-all") expect(nav.detail.draft).toBe(draft);
        if (editTiming === "after-first-b") await editDetailDraft(draft);

        // Commit 2: intermediate close replace A must not unmount dialog or drop draft.
        await acknowledgeNext();
        const closedAKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(closedAKey).toBeTruthy();
        expect(closedAKey).not.toBe(initialListKey);
        expect(dom.window.location.href).toBe(listUrl);
        expect(dom.window.history.length).toBe(2);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(reopenedInstance);
        expect(nav.detailEvents).not.toContain(`unmount:${reopenedInstance}`);
        if (editTiming === "before-all" || editTiming === "after-first-b") {
          expect(nav.detail.draft).toBe(draft);
        }
        if (editTiming === "after-close-a") await editDetailDraft(draft);

        // Commit 3: final push B.
        await acknowledgeNext();
        const finalBKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(finalBKey).toBeTruthy();
        expect(finalBKey).not.toBe(firstBKey);
        expect(nav.pending).toEqual([]);
        expect(dom.window.location.href).toBe(detailUrl);
        expect(dom.window.history.length).toBe(3);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(reopenedInstance);
        expect(nav.detailEvents).not.toContain(`unmount:${reopenedInstance}`);
        if (editTiming === "after-final-b") await editDetailDraft(draft);
        expect(nav.detail.draft).toBe(draft);
        expect(searchBox().value).toBe("Alpha");

        await expectBackStayThenLeave({
          stack,
          detailUrl,
          detailKey: finalBKey,
          returnUrl: listUrl,
          returnKey: closedAKey,
          historyLength: 3,
          detailIndex: 2,
          instanceId: reopenedInstance,
          draft,
        });
        expect(searchBox().value).toBe("Alpha");
      } finally {
        stack.restore();
        nav.defer = false;
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }
  });

  it("syncs dirty Back guard when real 300ms toolbar debounce replaces while row push is deferred", async () => {
    const listUrl = "https://synthetic.invalid/admin/records";
    const rowOnlyHref = "/admin/records?id=RS-ALPHA-028";
    const rowOnlyUrl = `https://synthetic.invalid${rowOnlyHref}`;
    const debouncedHref = "/admin/records?id=RS-ALPHA-028&q=Alpha";
    const debouncedUrl = `https://synthetic.invalid${debouncedHref}`;

    // A. Ordered commits [push(B1), replace(B2)] across all edit timings.
    for (const editTiming of [
      "before-debounce",
      "after-debounce-before-ack",
      "between-acks",
      "after-ack",
    ] as const) {
      const stack = installHistoryStack(listUrl);
      try {
        const listKey = (dom.window.history.state as { key?: string } | null)?.key;
        nav.defer = true;
        nav.deferPush = true;
        nav.delivery = "ordered";
        nav.pending = [];
        nav.pendingModes = [];
        nav.replaced = [];
        nav.pushed = [];
        nav.detailEvents = [];

        await typeSearch("Alpha");
        await advance(100);
        expect(nav.replaced).toEqual([]);

        await act(async () => {
          rowLinkFor("RS-ALPHA-028", false)!.click();
        });
        const instanceId = nav.detail.instanceId;
        const draft = `ordered debounce ${editTiming}`;
        expect(nav.pushed).toEqual([rowOnlyHref]);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.recordId).toBe("RS-ALPHA-028");
        expect(dom.window.location.href).toBe(listUrl);

        if (editTiming === "before-debounce") await editDetailDraft(draft);

        // Verify real 300ms toolbar debounce was not reset by row activation.
        await advance(199);
        expect(nav.replaced).toEqual([]);
        await advance(1);
        expect(nav.replaced).toEqual([debouncedHref]);
        expect(nav.pending).toEqual([rowOnlyHref, debouncedHref]);
        expect(nav.pendingModes).toEqual(["push", "replace"]);
        expect(searchBox().value).toBe("Alpha");
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(instanceId);
        expect(nav.detailEvents).not.toContain(`unmount:${instanceId}`);

        if (editTiming === "after-debounce-before-ack") await editDetailDraft(draft);

        // Commit 1: deferred row push B1.
        await acknowledgeNext();
        expect(dom.window.location.href).toBe(rowOnlyUrl);
        expect(dom.window.history.length).toBe(2);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(instanceId);
        expect(nav.detailEvents).not.toContain(`unmount:${instanceId}`);

        if (editTiming === "between-acks") await editDetailDraft(draft);

        // Commit 2: debounced replacement B2 preserving id and query.
        await acknowledgeNext();
        const finalKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(finalKey).toBeTruthy();
        expect(nav.pending).toEqual([]);
        expect(dom.window.location.href).toBe(debouncedUrl);
        expect(dom.window.history.length).toBe(2);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(instanceId);
        expect(nav.detailEvents).not.toContain(`unmount:${instanceId}`);
        expect(searchBox().value).toBe("Alpha");

        if (editTiming === "after-ack") await editDetailDraft(draft);
        expect(nav.detail.draft).toBe(draft);

        await expectBackStayThenLeave({
          stack,
          detailUrl: debouncedUrl,
          detailKey: finalKey,
          returnUrl: listUrl,
          returnKey: listKey,
          historyLength: 2,
          detailIndex: 1,
          instanceId,
          draft,
        });
        expect(searchBox().value).toBe("");
      } finally {
        stack.restore();
        nav.defer = false;
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }

    // B. Coalesced commit [push(B1), replace(B2)] -> single push(B2) across edit timings (desktop & mobile).
    for (const [mobile, editTiming] of [
      [false, "before-debounce"],
      [false, "after-debounce-before-ack"],
      [false, "after-ack"],
      [true, "before-debounce"],
    ] as const) {
      const stack = installHistoryStack(listUrl);
      try {
        const listKey = (dom.window.history.state as { key?: string } | null)?.key;
        nav.defer = true;
        nav.deferPush = true;
        nav.delivery = "coalesced";
        nav.pending = [];
        nav.pendingModes = [];
        nav.replaced = [];
        nav.pushed = [];
        nav.detailEvents = [];

        await typeSearch("Alpha");
        await advance(100);

        await act(async () => {
          rowLinkFor("RS-ALPHA-028", mobile)!.click();
        });
        const instanceId = nav.detail.instanceId;
        const draft = `coalesced debounce ${mobile ? "mobile" : "desktop"} ${editTiming}`;
        if (editTiming === "before-debounce") await editDetailDraft(draft);

        await advance(199);
        expect(nav.replaced).toEqual([]);
        await advance(1);
        expect(nav.replaced).toEqual([debouncedHref]);
        expect(nav.pending).toEqual([debouncedHref]);
        expect(nav.pendingModes).toEqual(["push"]);
        expect(nav.detail.instanceId).toBe(instanceId);

        if (editTiming === "after-debounce-before-ack") await editDetailDraft(draft);

        await acknowledgeNext();
        const finalKey = (dom.window.history.state as { key?: string } | null)?.key;
        expect(finalKey).toBeTruthy();
        expect(nav.pending).toEqual([]);
        expect(dom.window.location.href).toBe(debouncedUrl);
        expect(dom.window.history.length).toBe(2);
        expect(nav.detail.open).toBe(true);
        expect(nav.detail.instanceId).toBe(instanceId);
        expect(searchBox().value).toBe("Alpha");

        if (editTiming === "after-ack") await editDetailDraft(draft);
        expect(nav.detail.draft).toBe(draft);

        await expectBackStayThenLeave({
          stack,
          detailUrl: debouncedUrl,
          detailKey: finalKey,
          returnUrl: listUrl,
          returnKey: listKey,
          historyLength: 2,
          detailIndex: 1,
          instanceId,
          draft,
        });
        expect(searchBox().value).toBe("");
      } finally {
        stack.restore();
        nav.defer = false;
        nav.deferPush = false;
        await act(async () => nav.publish(""));
      }
    }

    // C. Row push commits and user edits BEFORE real 300ms debounce replaces committed detail preserving id.
    const committedPushStack = installHistoryStack(listUrl);
    try {
      const listKey = (dom.window.history.state as { key?: string } | null)?.key;
      nav.defer = true;
      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      nav.replaced = [];
      nav.pushed = [];
      nav.detailEvents = [];

      await typeSearch("Alpha");
      await advance(100);
      await act(async () => {
        rowLinkFor("RS-ALPHA-028", false)!.click();
      });
      const instanceId = nav.detail.instanceId;
      await acknowledgeNext();
      expect(dom.window.location.href).toBe(rowOnlyUrl);
      await editDetailDraft("edited before debounce replace");

      await advance(200);
      expect(nav.replaced).toEqual([debouncedHref]);
      await acknowledgeNext();
      const replacedKey = (dom.window.history.state as { key?: string } | null)?.key;
      expect(dom.window.location.href).toBe(debouncedUrl);
      expect(nav.detail.instanceId).toBe(instanceId);
      expect(nav.detail.draft).toBe("edited before debounce replace");

      await expectBackStayThenLeave({
        stack: committedPushStack,
        detailUrl: debouncedUrl,
        detailKey: replacedKey,
        returnUrl: listUrl,
        returnKey: listKey,
        historyLength: 2,
        detailIndex: 1,
        instanceId,
        draft: "edited before debounce replace",
      });
    } finally {
      committedPushStack.restore();
      nav.defer = false;
      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }

    // D. Close detail after debounce replacement cancels tracking; modified click before debounce keeps detail closed.
    const cancelStack = installHistoryStack(listUrl);
    try {
      nav.defer = true;
      nav.deferPush = true;
      nav.delivery = "ordered";
      nav.pending = [];
      nav.pendingModes = [];
      nav.replaced = [];
      nav.pushed = [];

      await typeSearch("Alpha");
      await advance(100);
      const suppressJsdomTabOpen = (event: globalThis.MouseEvent) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          event.preventDefault();
        }
      };
      dom.window.addEventListener("click", suppressJsdomTabOpen);
      try {
        await act(async () => {
          rowLinkFor("RS-ALPHA-028", false)!.dispatchEvent(
            new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
          );
        });
      } finally {
        dom.window.removeEventListener("click", suppressJsdomTabOpen);
      }
      expect(nav.pushed).toEqual([]);
      expect(nav.detail.open).toBe(false);

      await act(async () => {
        rowLinkFor("RS-ALPHA-028", false)!.click();
      });
      await advance(200);
      expect(nav.replaced).toEqual([debouncedHref]);

      await clickButton("Close detail", 1);
      expect(nav.detail.open).toBe(false);
      expect(nav.replaced.at(-1)).toBe("/admin/records?q=Alpha");
      await acknowledgeNext();
      expect(dom.window.location.href).toBe(rowOnlyUrl);
      expect(nav.detail.open).toBe(false);
      await acknowledgeNext();
      expect(dom.window.location.href).toBe(debouncedUrl);
      expect(nav.detail.open).toBe(false);
      await acknowledgeNext();
      expect(dom.window.location.href).toBe("https://synthetic.invalid/admin/records?q=Alpha");
      expect(nav.detail.open).toBe(false);
    } finally {
      cancelStack.restore();
      nav.defer = false;
      nav.deferPush = false;
      await act(async () => nav.publish(""));
    }
  });
});
