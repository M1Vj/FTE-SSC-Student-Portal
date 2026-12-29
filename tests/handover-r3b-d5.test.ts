import { act, createElement as h } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readRawMultiParam,
  writeCategorySelection,
} from "@/components/admin/finances/finances-lib";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/server/admin/actions/public-funds", () => ({ savePublicFundsAction: save }));

describe("r3b finance category links", () => {
  const known = ["A", "B", "A,B"];

  it("round-trips the two categories and the distinct comma-containing category", () => {
    const query = new URLSearchParams("q=paper&project=p&page=2");
    for (const selection of [["A", "B"], ["A,B"], ["A", "A,B"]]) {
      writeCategorySelection(query, selection);
      const reloaded = new URLSearchParams(query.toString());
      expect(readRawMultiParam(reloaded, "category", known)).toEqual(selection);
      expect(reloaded.getAll("category")).toEqual(selection);
      expect(reloaded.get("q")).toBe("paper");
      expect(reloaded.get("project")).toBe("p");
    }
    writeCategorySelection(query, ["A,B"]);
    expect(
      readRawMultiParam(new URLSearchParams(query.toString()), "category", ["A", "B"]),
    ).toEqual([]);
    expect(readRawMultiParam(new URLSearchParams("category=A%2CB"), "category", known)).toEqual([
      "A,B",
    ]);
    expect(
      readRawMultiParam(new URLSearchParams("category=A%2CB"), "category", ["A", "B"]),
    ).toEqual(["A", "B"]);
    writeCategorySelection(query, []);
    expect(query.has("category")).toBe(false);
    expect(query.has("categoryEncoding")).toBe(false);
    expect(query.get("q")).toBe("paper");
    expect(query.get("project")).toBe("p");
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("r3b public funds partial read recovery", () => {
  let dom: { window: Window & typeof globalThis };
  let createRoot: typeof import("react-dom/client").createRoot;
  let root: Root;
  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
    vi.stubGlobal("window", dom.window);
    for (const key of [
      "document",
      "HTMLElement",
      "Element",
      "Node",
      "HTMLInputElement",
      "MutationObserver",
      "FormData",
      "Event",
    ] as const) {
      vi.stubGlobal(key, dom.window[key]);
    }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("requestAnimationFrame", dom.window.requestAnimationFrame.bind(dom.window));
    vi.stubGlobal("cancelAnimationFrame", dom.window.cancelAnimationFrame.bind(dom.window));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    dom.window.matchMedia = () =>
      ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    ({ createRoot } = await import("react-dom/client"));
  });
  beforeEach(() => {
    root = createRoot(document.body.appendChild(document.createElement("div")));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    vi.clearAllMocks();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  it("retains a dirty same-term editor but hides totals and blocks saving until verified", async () => {
    const { PublicFundsPanel } = await import("@/components/admin/finances/public-funds-panel");
    const funds = {
      termId: "term",
      updatedAt: "2026-01-01T00:00:00Z",
      openingCents: 10000,
      inflowCents: 0,
      committedCents: 0,
      spentOverrideCents: null,
      spentNote: null,
      publishedSpentCents: 100,
    };
    const retryFunds = vi.fn();
    const renderPanel = (snapshot: typeof funds | null, termId = funds.termId) =>
      act(async () =>
        root.render(
          h(PublicFundsPanel, { funds: snapshot, termLabel: termId, termId, retryFunds }),
        ),
      );
    const toggle = () =>
      act(async () => document.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    const opening = () => document.querySelector<HTMLInputElement>('input[name="openingCents"]')!;
    const submit = () => document.querySelector<HTMLButtonElement>("button[type=submit]")!;

    await renderPanel(funds);
    await toggle();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        opening(),
        "125.00",
      );
      opening().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(opening().value).toBe("125.00");

    await renderPanel(null);
    expect(opening().value).toBe("125.00");
    expect(document.querySelector("fieldset")!.disabled).toBe(true);
    expect(document.querySelector("output")!.textContent).toBe("Unavailable");
    expect(document.querySelector(".fin-public-funds__total strong")!.textContent).toBe(
      "Unavailable",
    );
    expect(submit().disabled).toBe(true);
    await act(async () => {
      submit().click();
      document
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(save).not.toHaveBeenCalled();
    await toggle();
    expect(document.querySelector(".fin-public-funds__summary")).toBeNull();
    const retry = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Retry loading public funds",
    )!;
    await act(async () => retry.click());
    expect(retryFunds).toHaveBeenCalledOnce();

    await renderPanel({ ...funds, openingCents: 40000, updatedAt: "2026-01-02T00:00:00Z" });
    await toggle();
    expect(opening().value).toBe("125.00");
    expect(document.querySelector<HTMLInputElement>('input[name="updatedAt"]')!.value).toBe(
      funds.updatedAt,
    );
    expect(submit().disabled).toBe(true);

    await renderPanel(null, "other");
    expect(document.querySelector('input[name="openingCents"]')).toBeNull();
    expect(document.querySelector(".fin-public-funds__summary")).toBeNull();
    await renderPanel({ ...funds, termId: "other", openingCents: 30000 }, "other");
    await toggle();
    expect(opening().value).toBe("300.00");
    expect(document.querySelector<HTMLInputElement>('input[name="termId"]')!.value).toBe("other");
  });
});
