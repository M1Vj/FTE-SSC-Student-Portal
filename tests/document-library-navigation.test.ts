import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { publicPublication } from "@/domain/amount-masking";
import {
  CURRENT_PUBLICATION as RAW_CURRENT_PUBLICATION,
  PUBLIC_TERMS,
} from "@/domain/public-board-fixture";
import { DEFAULT_SITE_SETTINGS, type SiteSettings } from "@/domain/site-settings";
import { WITHHELD_DOCUMENT_MESSAGE } from "@/domain/withheld-documents";
import { PublicCopyProvider } from "@/components/public/public-copy";
import { ToastProvider } from "@/components/ui/toast";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";
import {
  DocumentsLibrary,
  documentItemsForView,
  libraryItemsForPublication,
  parseDocumentHash,
  sortLibraryDocuments,
} from "@/components/public/documents-library";
import {
  computeSortPopoverPosition,
  decodeCustomDocumentTypeScope,
  nextDocumentSortFocusIndex,
  parseDocumentDate,
  resolveEffectiveDocumentScope,
} from "@/components/public/documents-library-helpers";

const CURRENT_TERM = { ...PUBLIC_TERMS[0], isCurrent: true };
const SECOND_TERM = { ...PUBLIC_TERMS[1], isCurrent: false };

describe("document library pure parsing, geometry, sorting, and SSR contracts", () => {
  it("positions body-portaled sort menu across desktop, flipped, 390px phone, tall phone, and landscape viewports", () => {
    expect(
      computeSortPopoverPosition({
        triggerRect: { top: 312, bottom: 356, right: 1280 },
        hostOffset: { x: 0, y: 0 },
        viewport: { width: 1440, height: 900 },
        popoverHeight: 310,
      }),
    ).toEqual({ top: 364, left: 1024, maxHeight: 876 });

    expect(
      computeSortPopoverPosition({
        triggerRect: { top: 760, bottom: 804, right: 1200 },
        hostOffset: { x: 0, y: 0 },
        viewport: { width: 1440, height: 900 },
        popoverHeight: 310,
      }).top,
    ).toBe(442);

    const phone = computeSortPopoverPosition({
      triggerRect: { top: 300, bottom: 344, right: 376 },
      hostOffset: { x: 0, y: 0 },
      viewport: { width: 390, height: 640 },
      popoverHeight: 320,
    });
    expect(phone.top).toBeGreaterThanOrEqual(12);
    expect(phone.top + 320).toBeLessThanOrEqual(640 - 12);
    expect(phone.left).toBeGreaterThanOrEqual(12);
    expect(phone.left + 256).toBeLessThanOrEqual(390 - 12);
    expect(phone.maxHeight).toBe(616);

    const tallPhone = computeSortPopoverPosition({
      triggerRect: { top: 120, bottom: 164, right: 376 },
      hostOffset: { x: 0, y: 0 },
      viewport: { width: 390, height: 480 },
      popoverHeight: 520,
    });
    expect(tallPhone).toEqual({ top: 12, left: 120, maxHeight: 456 });

    const shortLandscape = computeSortPopoverPosition({
      triggerRect: { top: 140, bottom: 184, right: 640 },
      hostOffset: { x: 0, y: 0 },
      viewport: { width: 667, height: 320 },
      popoverHeight: 340,
    });
    expect(shortLandscape).toEqual({ top: 12, left: 384, maxHeight: 296 });

    expect(nextDocumentSortFocusIndex("ArrowDown", 4, 5)).toBe(0);
    expect(nextDocumentSortFocusIndex("ArrowUp", 0, 5)).toBe(4);
    expect(nextDocumentSortFocusIndex("Home", 3, 5)).toBe(0);
    expect(nextDocumentSortFocusIndex("End", 1, 5)).toBe(4);
  });

  it("normalizes #type:Project and built-in aliases while preserving valid encoded custom types", () => {
    expect(parseDocumentHash("#type:Project")).toEqual({
      kind: "records",
      prefix: "records",
      scope: "projects",
    });
    expect(parseDocumentHash("#type:%50roject")).toEqual({
      kind: "records",
      prefix: "records",
      scope: "projects",
    });
    expect(parseDocumentHash("#type:Executive%20Order")).toEqual({
      kind: "records",
      prefix: "records",
      scope: "executive-orders",
    });
    expect(parseDocumentHash("#type:Budget%20%26%20Finance")).toEqual({
      kind: "records",
      prefix: "records",
      scope: "type:Budget%20%26%20Finance",
    });
    expect(parseDocumentHash("#type:Budget%20&%20Finance")).toEqual({
      kind: "records",
      prefix: "records",
      scope: "type:Budget%20%26%20Finance",
    });
    expect(parseDocumentHash("#type:")).toBeNull();
    expect(parseDocumentHash("#type:%20")).toBeNull();
    expect(parseDocumentHash("#type:%E0%A4%A")).toBeNull();
    expect(parseDocumentHash("#type:constructor")?.scope).toBe("type:constructor");
    expect(parseDocumentHash("#type:toString")?.scope).toBe("type:toString");
    for (const name of ["constructor", "toString", "__proto__", "valueOf"]) {
      expect(parseDocumentHash("#" + name)).toBeNull();
    }
    expect(decodeCustomDocumentTypeScope("type:%E0%A4%A")).toBeNull();

    const available = [
      { value: "all" },
      { value: "projects" },
      { value: "executive-orders" },
      { value: "type:Budget%20%26%20Finance" },
    ];
    expect(resolveEffectiveDocumentScope("type:Project", available, "all")).toBe("projects");
    expect(resolveEffectiveDocumentScope("type:%50roject", available, "all")).toBe("projects");
    expect(resolveEffectiveDocumentScope("type:Executive%20Order", available, "all")).toBe(
      "executive-orders",
    );
    expect(resolveEffectiveDocumentScope("type:Budget%20&%20Finance", available, "all")).toBe(
      "type:Budget%20%26%20Finance",
    );
    expect(resolveEffectiveDocumentScope("type:Missing", available, "all")).toBe("all");

    const items = libraryItemsForPublication(publicPublication(RAW_CURRENT_PUBLICATION, "off"));
    expect(() => documentItemsForView(items, "", "type:%E0%A4%A")).not.toThrow();
    expect(documentItemsForView(items, "", "type:%E0%A4%A")).toEqual([]);
  });

  it("sorts lowercase and full month names consistently in UTC with deterministic tie-breaks", () => {
    const expectedUtc = Date.UTC(2026, 8, 15);
    expect(parseDocumentDate("15 Sep 2026")).toBe(expectedUtc);
    expect(parseDocumentDate("15 sep 2026")).toBe(expectedUtc);
    expect(parseDocumentDate("15 Sept 2026")).toBe(expectedUtc);
    expect(parseDocumentDate("15 September 2026")).toBe(expectedUtc);
    expect(parseDocumentDate("2026-09-15")).toBe(expectedUtc);
    expect(parseDocumentDate("invalid")).toBe(0);

    const sorted = sortLibraryDocuments(
      [
        {
          kind: "reports",
          prefix: "reports",
          id: "SAME-1",
          title: "Same title",
          type: "Report",
          date: "15 sep 2026",
          status: "Published",
        },
        {
          kind: "records",
          prefix: "records",
          id: "SAME-1",
          title: "Same title",
          type: "Executive Order",
          date: "15 September 2026",
          status: "Published",
        },
        {
          kind: "records",
          prefix: "records",
          id: "FEB-1",
          title: "Earlier record",
          type: "Minutes",
          date: "10 Feb 2026",
          status: "Published",
        },
      ],
      "date-desc",
    );
    expect(sorted.map((item) => `${item.prefix}-${item.id}`)).toEqual([
      "records-SAME-1",
      "reports-SAME-1",
      "records-FEB-1",
    ]);
  });

  it("announces masked amounts accessibly, omits duplicate type:Project option, and marks external files available", () => {
    const maskedPublication = publicPublication(RAW_CURRENT_PUBLICATION, "leading");
    const externalUrl = "https://external.example.invalid/records/approved-minutes.pdf";
    const publication = {
      ...maskedPublication,
      records: [
        ...maskedPublication.records,
        {
          ...maskedPublication.records[0]!,
          id: "EXT-2026-01",
          title: "External verified minutes",
          type: "Project",
          filePath: externalUrl,
        },
      ],
    };
    const settings = structuredClone(DEFAULT_SITE_SETTINGS);
    settings.optionLists!.documentTypes.push({
      value: "Project",
      label: "Project",
      archived: false,
    });

    const markup = renderToStaticMarkup(
      createElement(
        PublicCopyProvider,
        { settings },
        createElement(DocumentsLibrary, { publication, term: CURRENT_TERM }),
      ),
    );

    const receipt = publication.expenses[0]!;
    const receiptRow = markup
      .split(`data-document-id="${receipt.receipt}"`)[1]
      ?.split("</article>")[0];
    expect(receiptRow).toContain(receipt.amountCents.accessible);
    expect(receiptRow).not.toContain(receipt.amountCents.text);

    const externalRow = markup.split('data-document-id="EXT-2026-01"')[1]?.split("</article>")[0];
    expect(externalRow).toContain('data-document-file="available"');
    expect(markup).not.toContain('value="type:Project"');
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("mounted document library navigation and lifecycle", () => {
  let dom: { window: Window & typeof globalThis };
  let createRoot: typeof import("react-dom/client").createRoot;
  let root: Root | null = null;
  let container: HTMLDivElement;
  let outsideButton: HTMLButtonElement;
  let fetchStub: ReturnType<typeof vi.fn>;

  function setViewport(width: number, height: number) {
    Object.defineProperty(dom.window, "innerWidth", {
      configurable: true,
      writable: true,
      value: width,
    });
    Object.defineProperty(dom.window, "innerHeight", {
      configurable: true,
      writable: true,
      value: height,
    });
    vi.stubGlobal("innerWidth", width);
    vi.stubGlobal("innerHeight", height);
  }

  function rect(left: number, top: number, right: number, bottom: number): DOMRect {
    return {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
      x: left,
      y: top,
      toJSON: () => ({}),
    } as DOMRect;
  }

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLSelectElement",
      "HTMLDialogElement",
      "Node",
      "Event",
      "FocusEvent",
      "MouseEvent",
      "KeyboardEvent",
      "MutationObserver",
      "CustomEvent",
      "HashChangeEvent",
      "PopStateEvent",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("CSS", { supports: () => false });
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    setViewport(1440, 900);
    const requestFrame = (callback: FrameRequestCallback) =>
      Number(globalThis.setTimeout(() => callback(0), 0));
    const cancelFrame = (id: number) => globalThis.clearTimeout(id);
    dom.window.requestAnimationFrame = requestFrame;
    dom.window.cancelAnimationFrame = cancelFrame;
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);
    dom.window.scrollTo = () => {};
    dom.window.HTMLElement.prototype.scrollIntoView = () => {};
    dom.window.matchMedia = () =>
      ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    vi.stubGlobal("matchMedia", dom.window.matchMedia);
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new dom.window.Event("close"));
    };
    dom.window.HTMLElement.prototype.animate = (() => ({
      finished: Promise.resolve(),
      cancel() {},
    })) as unknown as typeof HTMLElement.prototype.animate;
    dom.window.HTMLElement.prototype.getAnimations = () => [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    ({ createRoot } = await import("react-dom/client"));
  });

  beforeEach(() => {
    setViewport(1440, 900);
    container = document.createElement("div");
    outsideButton = document.createElement("button");
    outsideButton.type = "button";
    outsideButton.textContent = "Outside control";
    document.body.append(container, outsideButton);
    root = createRoot(container);
    fetchStub = vi.fn(() => {
      throw new Error("Unexpected fetch in local mounted navigation test");
    });
    vi.stubGlobal("fetch", fetchStub);
    window.history.replaceState(null, "", "/");
  });

  afterEach(async () => {
    if (root) {
      await act(async () => root!.unmount());
    }
    root = null;
    container.remove();
    outsideButton.remove();
    vi.useRealTimers();
  });

  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  async function settle(ms = 35) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async function mountLibrary(
    publication = publicPublication(RAW_CURRENT_PUBLICATION, "off"),
    term = CURRENT_TERM,
    settings: SiteSettings = DEFAULT_SITE_SETTINGS,
  ) {
    await act(async () => {
      root!.render(
        createElement(
          PublicCopyProvider,
          { settings },
          createElement(
            ToastProvider,
            null,
            createElement(DocumentsLibrary, { publication, term }),
          ),
        ),
      );
    });
    await settle();
  }

  async function waitForNavigation(action: () => void) {
    const events: string[] = [];
    let resolveEvent!: () => void;
    const seen = new Promise<void>((resolve) => {
      resolveEvent = resolve;
    });
    const onPopState = () => {
      events.push(`popstate:${window.location.hash}`);
      resolveEvent();
    };
    const onHashChange = () => {
      events.push(`hashchange:${window.location.hash}`);
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("hashchange", onHashChange);
    try {
      await act(async () => {
        action();
        await Promise.race([seen, new Promise((resolve) => setTimeout(resolve, 100))]);
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
    } finally {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("hashchange", onHashChange);
    }
    return events;
  }

  it("maps #type:Project bookmarks to projects and preserves valid legacy and encoded custom links", async () => {
    const base = publicPublication(RAW_CURRENT_PUBLICATION, "off");
    const publication = {
      ...base,
      records: [
        ...base.records,
        {
          ...base.records[0]!,
          id: "BUD-2026-01",
          title: "Budget and finance guidelines",
          type: "Budget & Finance",
        },
        {
          ...base.records[0]!,
          id: "LEG-2026-01",
          title: "Legacy special bulletin",
          type: "Special Bulletin",
        },
        ...["constructor", "toString"].map((type) => ({
          ...base.records[0]!,
          id: "CUSTOM-" + type,
          title: "Custom record " + type,
          type,
        })),
      ],
    };
    const settings = structuredClone(DEFAULT_SITE_SETTINGS);
    settings.optionLists!.documentTypes.push(
      { value: "Project", label: "Project", archived: false },
      { value: "Budget & Finance", label: "Budget & finance", archived: false },
    );

    const projectCount = publication.records.filter((record) => record.type === "Project").length;
    const resolutionCount = publication.records.filter(
      (record) => record.type === "Resolution",
    ).length;

    // Direct initial arrival on an existing #type:Project bookmark maps to projects.
    window.history.replaceState(null, "", "/#type:Project");
    await mountLibrary(publication, CURRENT_TERM, settings);

    const scopeSelect = container.querySelector<HTMLSelectElement>("#public-documents-scope")!;
    const rows = () => [...container.querySelectorAll<HTMLElement>("[data-public-document]")];

    expect([...scopeSelect.options].some((option) => option.value === "type:Project")).toBe(false);
    expect(scopeSelect.value).toBe("projects");
    expect(rows()).toHaveLength(projectCount);

    // Switching back to All reveals the full catalog, then navigating to #type:Project maps again.
    await act(async () => {
      scopeSelect.value = "all";
      scopeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const totalCount = rows().length;
    expect(projectCount).toBeLessThan(totalCount);

    await waitForNavigation(() => {
      window.location.hash = "#type:Project";
    });
    expect(scopeSelect.value).toBe("projects");
    expect(rows()).toHaveLength(projectCount);

    for (const [hash, value] of [
      ["#type:Executive%20Order", "executive-orders"],
      ["#type:Minutes", "minutes"],
      ["#type:Memorandum", "memoranda"],
    ] as const) {
      await waitForNavigation(() => {
        window.location.hash = hash;
      });
      expect(scopeSelect.value).toBe(value);
    }

    // A plain fragment must not turn an explicit custom filter into an invalid scope.
    for (const type of ["constructor", "toString"]) {
      await waitForNavigation(() => {
        window.location.hash = "#type:" + type;
      });
      expect(scopeSelect.value).toBe("type:" + type);
      expect(rows().map((row) => row.dataset.documentId)).toEqual(["CUSTOM-" + type]);
      await waitForNavigation(() => {
        window.location.hash = "#" + type;
      });
      expect(scopeSelect.value).toBe("type:" + type);
      expect(rows()).toHaveLength(1);
    }

    // Valid encoded custom option ("Budget & Finance") stays filtered and synced.
    await waitForNavigation(() => {
      window.location.hash = "#type:Budget%20%26%20Finance";
    });
    expect(scopeSelect.value).toBe("type:Budget%20%26%20Finance");
    expect(rows().map((row) => row.dataset.documentId)).toEqual(["BUD-2026-01"]);

    // Differently encoded variant of the same custom type also maps cleanly.
    await waitForNavigation(() => {
      window.location.hash = "#type:Budget%20&%20Finance";
    });
    expect(scopeSelect.value).toBe("type:Budget%20%26%20Finance");
    expect(rows().map((row) => row.dataset.documentId)).toEqual(["BUD-2026-01"]);

    // Valid legacy record types present in publication.records (even unconfigured in settings).
    await waitForNavigation(() => {
      window.location.hash = "#type:Resolution";
    });
    expect(scopeSelect.value).toBe("type:Resolution");
    expect(rows()).toHaveLength(resolutionCount);

    await waitForNavigation(() => {
      window.location.hash = "#type:Special%20Bulletin";
    });
    expect(scopeSelect.value).toBe("type:Special%20Bulletin");
    expect(rows().map((row) => row.dataset.documentId)).toEqual(["LEG-2026-01"]);

    // Returning to All documents via <select> clears the transient legacy option cleanly.
    await act(async () => {
      scopeSelect.value = "all";
      scopeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(scopeSelect.value).toBe("all");
    expect(rows()).toHaveLength(totalCount);
    expect(
      [...scopeSelect.options].some((option) => option.value === "type:Special%20Bulletin"),
    ).toBe(false);

    // Unavailable custom type falls back to all so <select> is not trapped at 0 rows.
    await waitForNavigation(() => {
      window.location.hash = "#type:NonExistentCustomType";
    });
    expect(scopeSelect.value).toBe("all");
    expect(rows()).toHaveLength(totalCount);
  });

  it("navigates real Back and Forward out of deep-linked preview and unavailable banner to non-doc and empty hashes", async () => {
    const base = publicPublication(RAW_CURRENT_PUBLICATION, "off");
    const targetReport = {
      ...base.reports[0]!,
      id: "RPT-NAV-2026",
      title: "Navigation lifecycle report",
      filePath: undefined,
    };
    const publication = {
      ...base,
      reports: [targetReport, ...base.reports],
    };
    await mountLibrary(publication);

    const dialog = () =>
      container.querySelector<HTMLDialogElement>("dialog.public-document-viewer-dialog");
    const unavailable = () => container.querySelector("#document-unavailable");

    // 1. Empty hash "/" -> deep-linked preview -> history.back() to "" -> history.forward() reopens.
    expect(window.location.hash).toBe("");
    const openEvents = await waitForNavigation(() => {
      window.location.hash = "#reports-RPT-NAV-2026";
    });
    expect(openEvents.some((entry) => entry.startsWith("hashchange:"))).toBe(true);
    expect(dialog()?.open).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");

    const backToEmptyEvents = await waitForNavigation(() => window.history.back());
    expect(window.location.hash).toBe("");
    expect(backToEmptyEvents).toContain("popstate:");
    expect(dialog()).toBeNull();
    expect(document.body.style.overflow).toBe("");

    const fwdPreviewEvents = await waitForNavigation(() => window.history.forward());
    expect(window.location.hash).toBe("#reports-RPT-NAV-2026");
    expect(fwdPreviewEvents).toContain("popstate:#reports-RPT-NAV-2026");
    expect(dialog()?.open).toBe(true);

    // 2. Non-doc hash "#funds" -> deep-linked preview -> history.back() to "#funds" -> history.forward().
    await waitForNavigation(() => {
      window.location.hash = "#funds";
    });
    expect(dialog()).toBeNull();
    await waitForNavigation(() => {
      window.location.hash = "#reports-RPT-NAV-2026";
    });
    expect(dialog()?.open).toBe(true);

    const backToFundsEvents = await waitForNavigation(() => window.history.back());
    expect(window.location.hash).toBe("#funds");
    expect(backToFundsEvents).toContain("popstate:#funds");
    expect(dialog()).toBeNull();

    await waitForNavigation(() => window.history.forward());
    expect(window.location.hash).toBe("#reports-RPT-NAV-2026");
    expect(dialog()?.open).toBe(true);

    // 3. Empty hash "/" -> unavailable banner -> history.back() to "" -> history.forward() reopens.
    await waitForNavigation(() => {
      window.history.pushState(null, "", "/");
      window.location.hash = "#records-missing-empty-nav";
    });
    expect(unavailable()).not.toBeNull();

    const backUnavailableEmpty = await waitForNavigation(() => window.history.back());
    expect(window.location.hash).toBe("");
    expect(backUnavailableEmpty).toContain("popstate:");
    expect(unavailable()).toBeNull();

    await waitForNavigation(() => window.history.forward());
    expect(window.location.hash).toBe("#records-missing-empty-nav");
    expect(unavailable()).not.toBeNull();

    // 4. Non-doc hash "#documents" -> unavailable banner -> history.back() to "#documents" -> history.forward().
    await waitForNavigation(() => {
      window.location.hash = "#documents";
    });
    expect(unavailable()).toBeNull();

    await waitForNavigation(() => {
      window.location.hash = "#records-missing-doc-nav";
    });
    expect(unavailable()).not.toBeNull();

    const backUnavailableDoc = await waitForNavigation(() => window.history.back());
    expect(window.location.hash).toBe("#documents");
    expect(backUnavailableDoc).toContain("popstate:#documents");
    expect(unavailable()).toBeNull();

    await waitForNavigation(() => window.history.forward());
    expect(window.location.hash).toBe("#records-missing-doc-nav");
    expect(unavailable()).not.toBeNull();
  });

  it("handles sort menu keyboard (Arrow, Tab, Escape, focusin) and body-portaled desktop/phone geometry", async () => {
    await mountLibrary();

    const panel = container.querySelector<HTMLDivElement>(".public-documents-panel")!;
    panel.style.backdropFilter = "blur(12px)";
    panel.getBoundingClientRect = () => rect(140, 300, 1300, 800);
    const trigger = container.querySelector<HTMLButtonElement>("#docSortTrigger")!;
    const popover = document.body.querySelector<HTMLDivElement>("#docSortPopover")!;
    trigger.getBoundingClientRect = () => rect(1132, 312, 1280, 356);
    Object.defineProperty(popover, "offsetHeight", { configurable: true, value: 310 });

    trigger.focus();
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await settle();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(popover.getAttribute("aria-hidden")).toBe("false");
    expect(popover.style.top).toBe("364px");
    expect(popover.style.left).toBe("1024px");
    expect(popover.style.overflowY).toBe("auto");

    const options = popover.querySelectorAll<HTMLButtonElement>(".sort-option");
    expect(document.activeElement).toBe(options[0]);

    await act(async () => {
      options[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.activeElement).toBe(options[1]);

    await act(async () => {
      options[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(document.activeElement).toBe(options[options.length - 1]);

    await act(async () => {
      options[options.length - 1]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
      );
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(popover.getAttribute("aria-hidden")).toBe("true");
    expect(document.activeElement).toBe(trigger);

    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    await settle();
    expect(document.activeElement).toBe(options[options.length - 1]);

    const outerKeyListener = vi.fn();
    window.addEventListener("keydown", outerKeyListener);
    try {
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
    } finally {
      window.removeEventListener("keydown", outerKeyListener);
    }
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(outerKeyListener).not.toHaveBeenCalled();

    // Outside focusin after opening dismisses and cancels pending focus rAF.
    await act(async () => {
      trigger.click();
    });
    await act(async () => {
      outsideButton.focus();
    });
    await settle();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(outsideButton);

    // 390x640 phone viewport keeps tall popover within [12, 628] with scroll overflow.
    setViewport(390, 640);
    trigger.getBoundingClientRect = () => rect(228, 300, 376, 344);
    Object.defineProperty(popover, "offsetHeight", { configurable: true, value: 320 });

    await act(async () => {
      trigger.click();
    });
    await settle();
    const top = parseInt(popover.style.top, 10);
    const left = parseInt(popover.style.left, 10);
    const maxHeight = parseInt(popover.style.maxHeight, 10);
    expect(top).toBeGreaterThanOrEqual(12);
    expect(top + 320).toBeLessThanOrEqual(640 - 12);
    expect(left).toBeGreaterThanOrEqual(12);
    expect(maxHeight).toBe(616);
    expect(popover.style.overflowY).toBe("auto");
  });

  it("resets finance category, sort menu, and linked counts cleanly on term switch", async () => {
    const basePub = publicPublication(RAW_CURRENT_PUBLICATION, "off");
    const firstTermPub = {
      ...basePub,
      projectDocumentLinks: [
        ...basePub.projectDocumentLinks,
        {
          receipts: [basePub.expenses[0]!.receipt],
          documentIds: ["UNRENDERED-DOC-ID"],
        },
      ],
    };
    await mountLibrary(firstTermPub, CURRENT_TERM);

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("fte-ssc:category-select", {
          detail: {
            category: RAW_CURRENT_PUBLICATION.expenses[0]!.category,
            previewDocuments: true,
          },
        }),
      );
      container.querySelector<HTMLButtonElement>("#docSortTrigger")!.click();
    });
    await settle();

    const clearBtn = container.querySelector<HTMLButtonElement>(
      ".public-documents-clear-selection",
    );
    const linkedCount = container.querySelectorAll(".linked-mark").length;
    expect(clearBtn).not.toBeNull();
    expect(linkedCount).toBeGreaterThan(0);
    expect(clearBtn!.getAttribute("aria-label")).toBe(
      `Clear selection (${linkedCount} document${linkedCount === 1 ? "" : "s"})`,
    );
    expect(container.querySelector("#docSortTrigger")?.getAttribute("aria-expanded")).toBe("true");

    // Switching term.slug even with same publication.id clears stale selection & sort menu.
    await mountLibrary(
      {
        ...firstTermPub,
        expenses: [],
        projectDocumentLinks: [],
      },
      SECOND_TERM,
    );
    expect(container.querySelector(".public-documents-clear-selection")).toBeNull();
    expect(container.querySelectorAll(".linked-mark")).toHaveLength(0);
    expect(container.querySelector("#docSortTrigger")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("supports search -> empty -> clear -> filter -> open -> close -> reopen", async () => {
    const base = publicPublication(RAW_CURRENT_PUBLICATION, "off");
    const report = {
      ...base.reports[0]!,
      id: "RPT-FLOW-01",
      title: "Unique Flow Verification Report",
      filePath: undefined,
    };
    await mountLibrary({ ...base, reports: [report, ...base.reports] });

    const search = container.querySelector<HTMLInputElement>("#public-documents-search")!;
    const scope = container.querySelector<HTMLSelectElement>("#public-documents-scope")!;
    const setSearch = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          search,
          value,
        );
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    const initialCount = container.querySelectorAll("[data-public-document]").length;
    search.focus();
    await setSearch("zzz-no-matching-document");
    expect(container.querySelectorAll("[data-public-document]")).toHaveLength(0);
    expect(container.querySelector(".public-documents-empty")?.textContent).toBe(
      "No matching documents. Try another search or filter.",
    );
    expect(document.activeElement).toBe(search);

    await setSearch("");
    expect(container.querySelectorAll("[data-public-document]")).toHaveLength(initialCount);

    await setSearch("Unique Flow Verification Report");
    await act(async () => {
      scope.value = "reports";
      scope.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelectorAll("[data-public-document]")).toHaveLength(1);

    const trigger = container.querySelector<HTMLButtonElement>(
      '[aria-label="View document for Unique Flow Verification Report"]',
    )!;
    trigger.focus();
    await act(async () => trigger.click());
    const dialog = () =>
      container.querySelector<HTMLDialogElement>("dialog.public-document-viewer-dialog");
    expect(dialog()?.open).toBe(true);

    await act(async () =>
      dialog()!.querySelector<HTMLButtonElement>('[aria-label="Close document preview"]')!.click(),
    );
    expect(dialog()).toBeNull();
    await settle();
    expect(document.activeElement).toBe(trigger);

    await act(async () => trigger.click());
    expect(dialog()?.open).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("classifies current-origin withheld and masked rows accurately and unmounts failed PDF iframes", async () => {
    const maskedBase = publicPublication(RAW_CURRENT_PUBLICATION, "leading");
    const publication = {
      ...maskedBase,
      records: [
        {
          ...maskedBase.records[0]!,
          id: "WITHHELD-ORIGIN-1",
          title: "Current origin withheld record",
          filePath: "https://synthetic.invalid/documents/OR-2026-041.pdf",
        },
        {
          ...maskedBase.records[0]!,
          id: "EXTERNAL-OK-1",
          title: "External HTTPS record",
          filePath: "https://external.example.invalid/records/ok.pdf",
        },
      ],
      reports: [],
      financeDocuments: [],
    };
    await mountLibrary(publication);

    const withheldRow = container.querySelector<HTMLElement>(
      '[data-document-id="WITHHELD-ORIGIN-1"]',
    )!;
    const externalRow = container.querySelector<HTMLElement>('[data-document-id="EXTERNAL-OK-1"]')!;
    expect(withheldRow.dataset.documentFile).toBe("withheld");
    expect(externalRow.dataset.documentFile).toBe("available");

    const receipt = publication.expenses[0]!;
    const receiptMeta = container.querySelector(
      `[data-document-id="${receipt.receipt}"] .record-meta`,
    )?.textContent;
    expect(receiptMeta).toContain(receipt.amountCents.accessible);
    expect(receiptMeta).not.toContain(receipt.amountCents.text);

    await act(async () => {
      withheldRow.querySelector<HTMLButtonElement>("button.record-open")!.click();
    });
    expect(container.textContent).toContain(WITHHELD_DOCUMENT_MESSAGE);
    expect(container.querySelector("iframe")).toBeNull();
    expect(fetchStub).not.toHaveBeenCalled();

    // Unmount failed verified PDF iframe so late load cannot clear failed state.
    vi.useFakeTimers();
    fetchStub.mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "application/pdf" }),
    });
    await act(async () => {
      root!.render(
        createElement(DocumentViewerDialog, {
          open: true,
          onOpenChange: () => undefined,
          onCopyLink: () => true,
          document: {
            id: "PDF-ERR-1",
            title: "Verified PDF that fails on frame load",
            filePath: "/documents/approved-report.pdf",
          },
        }),
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(50);
      await Promise.resolve();
      await Promise.resolve();
    });

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe).not.toBeNull();
    // Stalled/timed-out verified PDF iframe unmounts immediately so late load cannot resurrect it.
    await act(async () => {
      vi.advanceTimersByTime(8000);
    });
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.textContent).toContain("Preview unavailable");
  });
});
