import { act, createElement, useSyncExternalStore, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminRecord } from "@/domain/admin-data";

const nav = vi.hoisted(() => {
  const state = {
    search: "status=Public",
    defer: false,
    pending: null as string | null,
    replaced: [] as string[],
    subscribers: new Set<() => void>(),
    publish(search: string) {
      state.search = search;
      for (const notify of state.subscribers) notify();
    },
    router: {
      replace(href: string) {
        state.replaced.push(href);
        if (state.defer) state.pending = href;
        else state.publish(new URL(href, "https://synthetic.invalid").searchParams.toString());
      },
      refresh() {},
    },
  };
  return state;
});

vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (notify) => {
          nav.subscribers.add(notify);
          return () => nav.subscribers.delete(notify);
        },
        () => nav.search,
      ),
    ),
}));
vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children?: ReactNode }) =>
    createElement("a", props, children),
}));
vi.mock("@/components/admin/ui/guarded-link", () => ({
  GuardedLink: ({ children, ...props }: { children?: ReactNode }) =>
    createElement("a", props, children),
}));
vi.mock("@/components/admin/ui/popover", () => ({
  Popover: () => null,
  usePopoverClose: () => () => undefined,
}));
vi.mock("@/components/admin/ui", async () => ({
  ...(await import("@/components/admin/ui/page-toolbar")),
  ...(await import("@/components/admin/ui/buttons")),
  EmptyState: ({ title, children }: { title: string; children?: ReactNode }) =>
    createElement("div", null, title, children),
  ScrollTable: ({ rows, emptyState }: { rows: readonly AdminRecord[]; emptyState: ReactNode }) =>
    rows.length > 0
      ? createElement(
          "ul",
          null,
          rows.map((row) => createElement("li", { key: row.id }, row.title)),
        )
      : emptyState,
  Surface: ({ children }: { children?: ReactNode }) => createElement("section", null, children),
  FilterMenu: () => null,
  PaginationBar: () => null,
  SortMenu: () => null,
  StatusChip: () => null,
  usePageTitle: () => undefined,
}));
vi.mock("@/components/admin/settings/lists-context", () => ({
  useOptionSettings: () => undefined,
}));
vi.mock("@/domain/site-settings", () => ({
  allOptions: () => [],
  optionValues: () => [],
  optionLabel: (_settings: unknown, _list: string, value: string) => value,
}));
vi.mock("@/components/admin/records/record-detail-dialog", () => ({
  RecordDetailDialog: () => null,
}));
vi.mock("@/components/admin/records/record-form-dialog", () => ({
  RecordFormDialog: () => null,
}));

const record: AdminRecord = {
  id: "RS-FICTIONAL-001",
  title: "Fictional budget",
  type: "Memo",
  status: "Draft",
  docDate: "2026-01-01",
};

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("Records search reset from Clear actions", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let RecordsExplorer: typeof import("@/components/admin/records/records-explorer").RecordsExplorer;

  const searchBox = () => container.querySelector<HTMLInputElement>('input[type="search"]')!;
  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (element) => element.textContent === label,
    );
  const queries = () =>
    nav.replaced.map((href) => new URL(href, "https://synthetic.invalid").searchParams.get("q"));

  async function type(value: string) {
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
  async function click(label: string, detail: number) {
    const target = button(label);
    expect(target).toBeTruthy();
    target!.focus();
    await act(async () => {
      target!.dispatchEvent(
        new dom.window.MouseEvent("click", { detail, bubbles: true, cancelable: true }),
      );
    });
  }
  async function acknowledge() {
    const href = nav.pending!;
    nav.pending = null;
    await act(async () => {
      nav.publish(new URL(href, "https://synthetic.invalid").searchParams.toString());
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
    for (const key of [
      "window",
      "document",
      "navigator",
      "Node",
      "HTMLElement",
      "HTMLInputElement",
      "Event",
      "MouseEvent",
      "PopStateEvent",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? win : win[key]);
    }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    ({ createRoot } = await import("react-dom/client"));
    ({ RecordsExplorer } = await import("@/components/admin/records/records-explorer"));
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    dom.window.setTimeout = ((...args: Parameters<typeof setTimeout>) =>
      globalThis.setTimeout(...args)) as typeof dom.window.setTimeout;
    dom.window.clearTimeout = ((id?: number) =>
      globalThis.clearTimeout(id)) as typeof dom.window.clearTimeout;
    nav.search = "status=Public";
    nav.defer = false;
    nav.pending = null;
    nav.replaced = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(RecordsExplorer, { records: [record], today: "2026-01-02" }));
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

  for (const [mode, detail] of [
    ["keyboard", 0],
    ["pointer", 1],
  ] as const) {
    it(`empty-state Clear via ${mode} drops an uncommitted draft on the same input`, async () => {
      const input = searchBox();
      await type("retired draft");
      await advance(299);
      expect(nav.replaced).toEqual([]);

      await click("Clear filters", detail);
      expect(searchBox()).toBe(input);
      expect(input.value).toBe("");
      if (detail === 0) expect(document.activeElement).toBe(input);
      else expect(document.activeElement).not.toBe(input);

      await advance(1000);
      expect(nav.replaced).toEqual(["/admin/records"]);
      expect(input.value).toBe("");
      expect(container.textContent).toContain(record.title);
    });
  }

  it("keeps typing that lands before a delayed clear acknowledgement", async () => {
    await act(async () => nav.publish("status=Public&q=old"));
    const input = searchBox();
    expect(input.value).toBe("old");
    nav.defer = true;

    await type("retired draft");
    await advance(299);
    await click("Clear filters", 0);
    expect(nav.pending).toBe("/admin/records");
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);

    await type("Fictional");
    nav.defer = false;
    await acknowledge();
    expect(searchBox()).toBe(input);
    expect(input.value).toBe("Fictional");

    await advance(1000);
    expect(queries()).toEqual([null, "Fictional"]);
    expect(input.value).toBe("Fictional");
  });

  it("keeps a draft committed before the clear acknowledgement arrives", async () => {
    await act(async () => nav.publish("status=Public&q=old"));
    nav.defer = true;
    await click("Clear filters", 0);
    await type("Fictional");
    await advance(300);
    expect(queries()).toEqual([null, "Fictional"]);
    expect(nav.replaced).toEqual(["/admin/records", "/admin/records?q=Fictional"]);

    await act(async () => nav.publish(""));
    expect(searchBox().value).toBe("Fictional");
    await act(async () => nav.publish("q=Fictional"));
    expect(searchBox().value).toBe("Fictional");
    await advance(1000);
    expect(queries()).toEqual([null, "Fictional"]);
    expect(nav.replaced).toEqual(["/admin/records", "/admin/records?q=Fictional"]);
  });

  it("commits re-typed or cleared queries before clear ack", async () => {
    await act(async () => nav.publish("status=Public&q=old"));
    nav.defer = true;
    await click("Clear filters", 0);
    await type("old");
    await advance(300);
    expect(nav.replaced).toEqual(["/admin/records", "/admin/records?q=old"]);

    await type("");
    await advance(300);
    expect(nav.replaced).toEqual(["/admin/records", "/admin/records?q=old", "/admin/records"]);

    await act(async () => nav.publish(""));
    expect(searchBox().value).toBe("");
    await act(async () => nav.publish("q=old"));
    expect(searchBox().value).toBe("");
    await act(async () => nav.publish(""));
    expect(searchBox().value).toBe("");
    await advance(1000);
    expect(nav.replaced).toEqual(["/admin/records", "/admin/records?q=old", "/admin/records"]);
  });

  it("keeps post-clear typing when an earlier search ack is late", async () => {
    nav.defer = true;
    await type("alpha");
    await advance(300);
    expect(nav.replaced).toEqual(["/admin/records?status=Public&q=alpha"]);

    await click("Clear filters", 0);
    expect(searchBox().value).toBe("");
    await type("beta");

    await act(async () => nav.publish("status=Public&q=alpha"));
    expect(searchBox().value).toBe("beta");
    await act(async () => nav.publish(""));
    expect(searchBox().value).toBe("beta");

    await advance(300);
    expect(nav.replaced).toEqual([
      "/admin/records?status=Public&q=alpha",
      "/admin/records",
      "/admin/records?q=beta",
    ]);
  });

  it("removing the Search chip drops a draft while deferred", async () => {
    await act(async () => nav.publish("status=Public&q=old"));
    nav.defer = true;
    await type("retired draft");
    await advance(299);

    const removeSearch = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove filter Search: “old”"]',
    );
    expect(removeSearch).toBeTruthy();
    await act(async () => {
      removeSearch!.click();
    });
    expect(searchBox().value).toBe("");

    await advance(1000);
    expect(nav.replaced).toEqual(["/admin/records?status=Public"]);
  });

  it("toolbar Clear all drops the draft without remounting the input", async () => {
    const input = searchBox();
    await type("retired draft");
    await advance(299);
    await click("Clear all", 1);
    expect(searchBox()).toBe(input);
    expect(input.value).toBe("");
    await advance(1000);
    expect(nav.replaced).toEqual(["/admin/records"]);
  });

  it("toolbar callers without resetEpoch keep the remounting Clear all", async () => {
    const { PageToolbar } = await import("@/components/admin/ui/page-toolbar");
    const changes: string[] = [];
    const cleared: number[] = [];
    await act(async () => {
      root.render(
        createElement(PageToolbar, {
          search: {
            label: "Search items",
            placeholder: "Search",
            value: "",
            debounceMs: 300,
            onChange: (value: string) => changes.push(value),
          },
          activeFilters: [{ key: "status", label: "Status: Open", onRemove: () => undefined }],
          onClearAll: () => cleared.push(1),
        }),
      );
    });
    const input = searchBox();
    await type("retired draft");
    await advance(299);
    await click("Clear all", 1);
    expect(cleared).toHaveLength(1);
    expect(searchBox()).not.toBe(input);
    expect(searchBox().value).toBe("");
    await advance(1000);
    expect(changes).toEqual([]);
  });

  it("typing alone still commits once at 300ms and keeps other filters", async () => {
    await type("Fictional");
    await advance(299);
    expect(nav.replaced).toEqual([]);
    await advance(1);
    expect(nav.replaced).toHaveLength(1);
    const params = new URL(nav.replaced[0]!, "https://synthetic.invalid").searchParams;
    expect(params.get("q")).toBe("Fictional");
    expect(params.get("status")).toBe("Public");
  });

  it("drops stale coalesced acks on history traversal and keeps restored filters", async () => {
    await act(async () => nav.publish("status=Public&q=previous"));
    const input = searchBox();
    nav.defer = true;

    await click("Clear all", 1);
    await type("old");
    await advance(300);
    await type("");
    await advance(300);
    expect(nav.replaced).toEqual(["/admin/records", "/admin/records?q=old", "/admin/records"]);

    await act(async () => nav.publish(""));
    expect(input.value).toBe("");

    input.focus();
    await traverse("q=old");
    expect(searchBox()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("old");
    await advance(1000);
    expect(nav.replaced).toEqual(["/admin/records", "/admin/records?q=old", "/admin/records"]);

    await traverse("status=Draft&q=old");
    expect(input.value).toBe("old");
    nav.defer = false;
    nav.replaced = [];
    await type("Fictional");
    await advance(300);
    expect(nav.replaced).toEqual(["/admin/records?status=Draft&q=Fictional"]);
  });

  it("restores pending query history so a follow-up filter edit keeps q", async () => {
    await act(async () => nav.publish("status=Public&q=previous"));
    nav.defer = true;

    const removeSearch = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove filter Search: “previous”"]',
    );
    expect(removeSearch).toBeTruthy();
    await act(async () => {
      removeSearch!.click();
    });
    await type("old");
    await advance(300);
    await type("");
    await advance(300);
    await act(async () => nav.publish("status=Public"));

    await traverse("status=Public&q=old");
    expect(searchBox().value).toBe("old");

    nav.defer = false;
    nav.replaced = [];
    const removeStatus = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove filter Status: Public"]',
    );
    expect(removeStatus).toBeTruthy();
    await act(async () => {
      removeStatus!.click();
    });
    expect(nav.replaced).toEqual(["/admin/records?q=old"]);
  });

  it("cancels pending debounce on same-query status or page traversal", async () => {
    const pagedRecords: AdminRecord[] = Array.from({ length: 26 }, (_, idx) => ({
      id: `RS-FICTIONAL-${String(idx + 1).padStart(3, "0")}`,
      title: `Old fictional budget ${idx + 1}`,
      type: "Memo",
      status: "Draft",
      docDate: "2026-01-01",
    }));
    await act(async () => {
      root.render(createElement(RecordsExplorer, { records: pagedRecords, today: "2026-01-02" }));
    });

    await act(async () => nav.publish("status=Public&q=old"));
    const input = searchBox();
    input.focus();
    nav.replaced = [];

    await type("draft");
    await advance(150);
    await traverse("status=Draft&q=old");
    expect(searchBox()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("old");
    await advance(1000);
    expect(nav.replaced).toEqual([]);

    await type("draft2");
    await advance(150);
    await traverse("status=Draft&q=old&page=2");
    expect(searchBox()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("old");
    await advance(1000);
    expect(nav.replaced).toEqual([]);

    await type("Fictional");
    await advance(300);
    expect(nav.replaced).toEqual(["/admin/records?status=Draft&q=Fictional"]);
  });

  it("cancels pending debounce on popstate for callers without resetEpoch", async () => {
    const { PageToolbar } = await import("@/components/admin/ui/page-toolbar");
    const changes: string[] = [];
    await act(async () => {
      root.render(
        createElement(PageToolbar, {
          search: {
            label: "Search items",
            placeholder: "Search",
            value: "old",
            debounceMs: 300,
            onChange: (value: string) => changes.push(value),
          },
        }),
      );
    });
    const input = searchBox();
    input.focus();
    await type("draft");
    await advance(150);
    await act(async () => {
      window.dispatchEvent(new dom.window.PopStateEvent("popstate"));
    });
    expect(searchBox()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("old");
    await advance(1000);
    expect(changes).toEqual([]);
  });
});
