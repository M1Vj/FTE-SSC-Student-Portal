import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { publicPublication } from "@/domain/amount-masking";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "@/domain/public-board-fixture";
import { CURRENT_EVENTS } from "@/domain/events-fixture";

// Real React components, state, DOM events and timers. Layout/media/intersection
// primitives are synthetic; these checks do not replace browser acceptance.
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
vi.mock("@/components/public/morph-dialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/public/morph-dialog")>()),
  usePublicPopoverMotion: vi.fn(),
  usePublicPickerMotion: vi.fn(),
}));
vi.mock("@/components/public/section-arrival", () => ({ useSectionArrival: vi.fn() }));

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("mounted public selection and motion regressions", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root;
  let container: HTMLDivElement;
  let outside: HTMLButtonElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let EventHero: typeof import("@/components/public/event-hero").EventHero;
  let DocumentsLibrary: typeof import("@/components/public/documents-library").DocumentsLibrary;
  let intersect: (visible: boolean) => void;
  let motionChange: (() => void) | undefined;
  let reducedMotion: boolean;
  const noNetwork = vi.fn(() => {
    throw new Error("Network is forbidden in local public UI regression tests");
  });

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "CustomEvent",
      "HashChangeEvent",
    ] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", noNetwork);
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    const requestFrame = (callback: FrameRequestCallback) =>
      window.setTimeout(() => callback(0), 0);
    dom.window.requestAnimationFrame = requestFrame;
    dom.window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", dom.window.cancelAnimationFrame);
    dom.window.HTMLElement.prototype.scrollIntoView = () => {};
    dom.window.matchMedia = () =>
      ({
        get matches() {
          return reducedMotion;
        },
        addEventListener(_name: string, callback: () => void) {
          motionChange = callback;
        },
        removeEventListener() {
          motionChange = undefined;
        },
      }) as unknown as MediaQueryList;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private callback: IntersectionObserverCallback) {}
        observe(target: Element) {
          if (!target.hasAttribute("data-event-hero")) return;
          intersect = (visible) =>
            this.callback(
              [{ target, isIntersecting: visible } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
          intersect(true);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    ({ createRoot } = await import("react-dom/client"));
    ({ EventHero } = await import("@/components/public/event-hero"));
    ({ DocumentsLibrary } = await import("@/components/public/documents-library"));
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    reducedMotion = false;
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    window.history.replaceState(null, "", "/");
    container = document.createElement("div");
    outside = document.createElement("button");
    document.body.append(container, outside);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    outside.remove();
    vi.useRealTimers();
    expect(noNetwork).not.toHaveBeenCalled();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  const tick = async (ms = 7_400) =>
    act(async () => {
      vi.advanceTimersByTime(ms);
    });
  const hero = () => container.querySelector<HTMLElement>("[data-event-hero]")!;
  const stage = () => container.querySelector<HTMLElement>("#eventStage")!;
  const title = () => container.querySelector("#eventTitle")!.textContent;
  const next = () => container.querySelector<HTMLButtonElement>('[aria-label="Next event"]')!;
  const resume = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label^="Resume featured events"]')!;
  const rotating = (value: boolean) => expect(hero().dataset.rotating).toBe(String(value));
  async function renderHero(events = CURRENT_EVENTS) {
    await act(async () => root.render(createElement(EventHero, { events, termSlug: "term" })));
  }
  async function focus(target: HTMLElement) {
    await act(async () => target.focus());
  }
  async function pointer(type: "pointerover" | "pointerout") {
    await act(async () =>
      stage().dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          relatedTarget: outside,
        }),
      ),
    );
  }

  it("pauses on the outer keyboard surface and holds a manual choice until Resume", async () => {
    await renderHero();
    rotating(true);
    await focus(hero());
    rotating(false);
    const initial = title();
    await tick(15_000);
    expect(title()).toBe(initial);
    await focus(outside);
    rotating(true);
    await focus(hero());
    rotating(false);
    await act(async () =>
      hero().dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
        }),
      ),
    );
    expect(title()).not.toBe(initial);
    rotating(false);
    await focus(outside);
    rotating(false);
    const manual = title();
    await tick();
    expect(title()).toBe(manual);
    await act(async () => resume().click());
    rotating(true);
    await tick();
    expect(title()).not.toBe(manual);
  });

  it("keeps a descendant focus pause when the pointer leaves", async () => {
    await renderHero();
    await pointer("pointerover");
    await focus(next());
    rotating(false);
    await pointer("pointerout");
    rotating(false);
    const initial = title();
    await tick();
    expect(title()).toBe(initial);
    await focus(outside);
    rotating(true);
    await tick();
    expect(title()).not.toBe(initial);
  });

  it("keeps a pointer pause when focus leaves and resumes only after pointer exit", async () => {
    await renderHero();
    await pointer("pointerover");
    await focus(next());
    await focus(outside);
    rotating(false);
    const initial = title();
    await tick();
    expect(title()).toBe(initial);
    await pointer("pointerout");
    rotating(true);
    await tick();
    expect(title()).not.toBe(initial);
  });

  it("keeps focus paused across internal transfers and preserves manual arrows", async () => {
    await renderHero();
    await focus(hero());
    await focus(next());
    await act(async () => next().click());
    const manual = title();
    await focus(container.querySelector<HTMLAnchorElement>(".event-hero-story")!);
    rotating(false);
    await tick();
    expect(title()).toBe(manual);
    expect(container.querySelector("[data-slideshow-toggle], .event-hero-toggle")).toBeNull();
    await focus(resume());
    await act(async () => resume().click());
    rotating(false);
    await focus(outside);
    rotating(true);
  });

  it("still gates reduced motion, hidden pages and offscreen rotation", async () => {
    await renderHero();
    reducedMotion = true;
    await act(async () => motionChange?.());
    rotating(false);
    const initial = title();
    await tick();
    expect(title()).toBe(initial);
    await act(async () => next().click());
    expect(title()).not.toBe(initial);
    await act(async () => resume().click());
    rotating(false);
    reducedMotion = false;
    await act(async () => motionChange?.());
    rotating(true);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    rotating(false);
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    rotating(true);
    await act(async () => intersect(false));
    rotating(false);
    await act(async () => intersect(true));
    rotating(true);
  });

  it.each([0, 1])("never auto-rotates a %i-event set", async (count) => {
    await renderHero(CURRENT_EVENTS.slice(0, count));
    rotating(false);
    expect(container.querySelector('[aria-label="Next event"]')).toBeNull();
    await tick();
    rotating(false);
  });

  const rows = () => [...container.querySelectorAll<HTMLElement>("[data-public-document]")];
  const status = () => container.querySelector(".public-documents-results-count")!.textContent;
  const linkedRows = () => rows().filter((row) => row.querySelector(".linked-mark"));
  async function renderDocuments(
    publication = publicPublication(CURRENT_PUBLICATION),
    alternateTerm?: (typeof PUBLIC_TERMS)[number],
    children?: React.ReactNode,
    hasMeetingUploads = false,
  ) {
    await act(async () =>
      root.render(
        createElement(
          DocumentsLibrary,
          {
            publication,
            term: { ...PUBLIC_TERMS[0], isCurrent: true },
            alternateTerm,
            hasMeetingUploads,
          },
          children,
        ),
      ),
    );
    await tick(1);
  }
  async function selectCategory() {
    await act(async () =>
      window.dispatchEvent(
        new CustomEvent("fte-ssc:category-select", {
          detail: { category: "Student support", previewDocuments: true },
        }),
      ),
    );
  }
  async function search(value: string) {
    const input = container.querySelector<HTMLInputElement>("#public-documents-search")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  function expectShownCount(count: number) {
    const text = status()!;
    if (count === 1) {
      expect(text).toContain("Showing 1 linked document first");
      expect(text).not.toContain("1 linked documents");
    } else if (count) expect(text).toContain(`Showing ${count} linked documents first`);
    else expect(text).not.toContain("Showing");
    const shown = /Showing (\d+)/.exec(text);
    expect(Number(shown?.[1] ?? 0)).toBeLessThanOrEqual(rows().length);
  }

  it.each(["populated", "empty", "empty-with-alternate"] as const)(
    "returns keyboard focus to Documents from an unavailable link in a %s semester",
    async (shape) => {
      const p = publicPublication(CURRENT_PUBLICATION);
      const active = shape === "populated";
      const alternate = shape === "empty-with-alternate" ? PUBLIC_TERMS[1] : undefined;
      if (shape === "empty-with-alternate") expect(alternate).toBeDefined();
      window.history.replaceState(null, "", "/?term=fictional#records-fixture-missing");
      const historyLength = window.history.length;
      await renderDocuments(
        active ? p : { ...p, records: [], reports: [], financeDocuments: [], expenses: [] },
        alternate,
        !active
          ? createElement(
              "p",
              { "data-distinct-document-section": "true" },
              "Published meeting upload",
            )
          : undefined,
      );
      await tick(5);
      expect(document.activeElement?.id).toBe("document-unavailable");
      const button = [...container.querySelectorAll("button")].find(
        (candidate) =>
          candidate.textContent?.trim() ===
          (active ? "Back to Documents" : "Find another way to get this document"),
      );
      expect(button).toBeDefined();
      await act(async () => button!.click());
      expect(container.querySelector("#document-unavailable")).toBeNull();
      expect(document.activeElement?.id).toBe(
        active ? "public-documents-search" : "document-recovery-options",
      );
      expect(window.location.search).toBe("?term=fictional");
      expect(window.location.hash).toBe("#records");
      expect(window.history.length).toBe(historyLength);
      if (active) expect(rows().length).toBeGreaterThan(0);
      else {
        expect(status()).toBe("No documents in this list for the selected semester yet.");
        const guidance = document.activeElement!;
        expect(guidance.textContent).toContain(
          "No documents in this list for the selected semester yet.",
        );
        expect(container.querySelector("[data-distinct-document-section]")?.textContent).toBe(
          "Published meeting upload",
        );
        const links = [...guidance.parentElement!.querySelectorAll("a")].map((link) =>
          link.getAttribute("href"),
        );
        expect(links).toEqual([
          ...(alternate ? [`/?term=${encodeURIComponent(alternate.slug)}#records`] : []),
          `/contact?term=${encodeURIComponent(PUBLIC_TERMS[0].slug)}`,
        ]);
      }
    },
  );

  it("recovers to an actual meeting-upload region when there are no searchable library rows", async () => {
    const p = publicPublication(CURRENT_PUBLICATION);
    window.history.replaceState(null, "", "/?term=fictional#records-fixture-missing");
    const historyLength = window.history.length;
    await renderDocuments(
      { ...p, records: [], reports: [], financeDocuments: [], expenses: [] },
      PUBLIC_TERMS[1],
      createElement("a", { href: "#fictional-upload" }, "Fictional published upload"),
      true,
    );
    await tick(5);
    expect(document.activeElement?.id).toBe("document-unavailable");
    const button = [...container.querySelectorAll("button")].find(
      (candidate) => candidate.textContent?.trim() === "Browse published meeting uploads",
    );
    expect(button).toBeDefined();
    await act(async () => button!.click());
    const focused = document.activeElement;
    expect(focused?.id).toBe("documents-meeting-uploads");
    expect(focused?.getAttribute("aria-label")).toBe("Published meeting uploads");
    expect(focused?.querySelector("a")?.textContent).toBe("Fictional published upload");
    expect(container.querySelector("#document-recovery-options")).toBeNull();
    expect(container.querySelector("#document-unavailable")).toBeNull();
    expect(window.location.search).toBe("?term=fictional");
    expect(window.location.hash).toBe("#records");
    expect(window.history.length).toBe(historyLength);
  });

  it("reports no shown linked documents after a zero-result search", async () => {
    await renderDocuments();
    const total = rows().length;
    await selectCategory();
    const selectedTotal = linkedRows().length;
    expect(selectedTotal).toBeGreaterThan(1);
    const statusElement = () => container.querySelector(".public-documents-results-count");
    const originalStatusElement = statusElement();
    expect(originalStatusElement).not.toBeNull();
    const originalStatus = status();
    await search("no-such-evidence-xyz");
    expect(statusElement()).toBe(originalStatusElement);
    expect(rows()).toHaveLength(0);
    expect(status()).toBe(
      `0 of ${total} documents. No matching documents. Try another search or filter.`,
    );
    expectShownCount(0);
    expect(
      container.querySelector(".public-documents-clear-selection")?.getAttribute("aria-label"),
    ).toBe(`Clear selection (${selectedTotal} documents)`);
    await search("");
    expect(rows()).toHaveLength(total);
    expect(statusElement()).toBe(originalStatusElement);
    expect(status()).toBe(originalStatus);
    expectShownCount(selectedTotal);
  });

  it("reports one shown linked match and restores the total after query clearing", async () => {
    await renderDocuments();
    await selectCategory();
    const selectedTotal = linkedRows().length;
    await search(linkedRows()[0].dataset.documentId!);
    expect(rows()).toHaveLength(1);
    expectShownCount(1);
    await search("");
    expect(linkedRows()).toHaveLength(selectedTotal);
    expectShownCount(selectedTotal);
  });

  it("does not claim to show linked documents for a nonlinked-only result", async () => {
    await renderDocuments();
    await selectCategory();
    const unlinked = rows().find((row) => !row.querySelector(".linked-mark"))!;
    await search(unlinked.dataset.documentId!);
    expect(rows()).toHaveLength(1);
    expect(linkedRows()).toHaveLength(0);
    expectShownCount(0);
  });

  it("counts only linked documents retained by the scope", async () => {
    await renderDocuments();
    await selectCategory();
    const select = container.querySelector<HTMLSelectElement>("#public-documents-scope")!;
    await act(async () => {
      select.value = "minutes";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(rows().length).toBeGreaterThan(0);
    expect(linkedRows()).toHaveLength(0);
    expectShownCount(0);
  });

  it("counts a direct document selection only while it remains in the filtered view", async () => {
    await renderDocuments();
    const receipt = rows().find((row) => row.dataset.documentReference === "receipt")!;
    const selectedId = receipt.dataset.documentId!;
    await act(async () => {
      window.history.replaceState(null, "", `/#${receipt.id}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(container.querySelector('[data-selected="true"]')?.id).toBe(receipt.id);
    expectShownCount(1);
    await search("no-such-evidence-xyz");
    expect(rows()).toHaveLength(0);
    expectShownCount(0);
    await search(selectedId);
    expect(rows()).toHaveLength(1);
    expectShownCount(1);
    await search("");
    expectShownCount(1);
  });
});
