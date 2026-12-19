import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { publicProject, publicPublication, type AmountMasking } from "@/domain/amount-masking";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "@/domain/public-board-fixture";
import type { TermPublication } from "@/domain/public-board";

// Real React state, DOM nodes, event handlers and projection. Layout and motion
// are synthetic; this is not browser, pixel, responsive or production evidence.
vi.mock("@/components/public/morph-dialog", () => ({
  morphPublicDialog: (_dialog: unknown, _trigger: unknown, _open: boolean, done?: () => void) =>
    done?.(),
  disposePublicDialogMotion: vi.fn(),
  usePublicPopoverMotion: vi.fn(),
}));
vi.mock("@/components/public/section-arrival", () => ({
  useSectionArrival: vi.fn(),
}));
const modes = ["leading", "thousands", "all", "off"] as const;
const term = { ...PUBLIC_TERMS[0], isCurrent: true };
function fixture(funds: Partial<TermPublication["funds"]> = {}): TermPublication {
  return {
    ...CURRENT_PUBLICATION,
    funds: {
      ...CURRENT_PUBLICATION.funds,
      openingCents: 10000,
      inflowCents: 0,
      outflowCents: 12500,
      committedCents: 500,
      availableCents: -3000,
      ...funds,
    },
  };
}

describe("independent finance projection adversarial cases", () => {
  it.each(modes)("keeps money objects masked in %s while exposing rounded ratios", (mode) => {
    const result = publicPublication(fixture(), mode);
    expect(result.finance).toMatchObject({
      availablePct: -30,
      outflowPct: 125,
      committedPct: 5,
      sourcePct: 100,
    });
    const amounts = [
      result.funds.openingCents,
      result.funds.inflowCents,
      result.funds.outflowCents,
      result.funds.committedCents,
      result.funds.availableCents,
      result.finance.sourcePool,
      result.finance.total,
      ...result.finance.categories.map((category) => category.amountCents),
      ...result.expenses.map((expense) => expense.amountCents),
      ...result.projects.flatMap(({ details }) =>
        details?.budgetSpentCents ? [details.budgetSpentCents] : [],
      ),
      ...fixture().projects.flatMap((project) => {
        if (!project.detailsPublic) return [];
        const { details } = publicProject(project, mode);
        return details
          ? [details.budgetPlannedCents, details.budgetSpentCents, details.budgetVariance]
          : [];
      }),
    ];
    for (const amount of amounts) {
      expect(amount).not.toBeNull();
      expect(amount!.masked).toBe(mode !== "off");
      if (mode === "off") expect(amount).toHaveProperty("cents");
      else expect(amount).not.toHaveProperty("cents");
    }
    if (mode !== "off") expect(JSON.stringify(result)).not.toContain('"cents":');
  });
  it.each([
    { openingCents: 0, inflowCents: 0 },
    { openingCents: -100, inflowCents: 0 },
    { openingCents: 100, inflowCents: -100 },
    { openingCents: null, inflowCents: 100 },
    { openingCents: 100, inflowCents: null },
  ])("marks a missing or nonpositive total source unavailable: %j", (funds) => {
    expect(publicPublication(fixture(funds)).finance).toMatchObject({
      availablePct: null,
      outflowPct: null,
      committedPct: null,
      sourcePct: null,
    });
  });
  it("uses positive combined opening and inflow rather than either term alone", () => {
    for (const funds of [
      { openingCents: 0, inflowCents: 10000 },
      { openingCents: 4000, inflowCents: 6000 },
    ])
      expect(publicPublication(fixture(funds)).finance).toMatchObject({
        availablePct: -30,
        outflowPct: 125,
        committedPct: 5,
        sourcePct: 100,
      });
  });
  it("preserves zero, unavailable numerators, overfunding and negative adjustments separately", () => {
    expect(
      publicPublication(
        fixture({
          availableCents: 0,
          outflowCents: null,
          committedCents: -500,
        }),
      ).finance,
    ).toMatchObject({ availablePct: 0, outflowPct: null, committedPct: -5 });
    expect(
      publicPublication(
        fixture({
          availableCents: 12500,
          outflowCents: -3000,
          committedCents: 12000,
        }),
      ).finance,
    ).toMatchObject({ availablePct: 125, outflowPct: -30, committedPct: 120 });
  });
  it.each([
    [-1234, -12.3],
    [-1236, -12.4],
    [11234, 112.3],
    [11236, 112.4],
    [-1235, -12.3],
    [11235, 112.4],
  ])("retains the existing Math.round one-decimal policy for %i cents", (value, expected) => {
    expect(publicPublication(fixture({ availableCents: value })).finance.availablePct).toBe(
      expected,
    );
  });
  it("keeps integer input extremes finite and serializable", () => {
    const finance = publicPublication(
      fixture({
        openingCents: 1,
        outflowCents: Number.MAX_SAFE_INTEGER,
        availableCents: -Number.MAX_SAFE_INTEGER,
      }),
    ).finance;
    expect(Number.isFinite(finance.outflowPct)).toBe(true);
    expect(Number.isFinite(finance.availablePct)).toBe(true);
    expect(finance.outflowPct).toBeGreaterThan(100);
    expect(finance.availablePct).toBeLessThan(0);
    expect(JSON.stringify(finance)).not.toContain('"outflowPct":null');
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("mounted finance metric handlers", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let FundsOverview: typeof import("@/components/public/funds-overview").FundsOverview;
  const noNetwork = vi.fn(() => {
    throw new Error("Network is forbidden in finance review");
  });
  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid",
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLDialogElement",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "CustomEvent",
    ] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", noNetwork);
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    dom.window.requestAnimationFrame = () => 1;
    dom.window.cancelAnimationFrame = () => {};
    dom.window.matchMedia = () =>
      ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    vi.stubGlobal("getComputedStyle", () => ({
      transform: "none",
      filter: "none",
      backdropFilter: "none",
      perspective: "none",
    }));
    ({ createRoot } = await import("react-dom/client"));
    ({ FundsOverview } = await import("@/components/public/funds-overview"));
  });
  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = null;
    container.remove();
    expect(noNetwork).not.toHaveBeenCalled();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });
  async function render(publication = fixture(), mode: AmountMasking = "leading") {
    root ??= createRoot(container);
    await act(async () =>
      root!.render(
        createElement(FundsOverview, {
          publication: publicPublication(publication, mode),
          term,
        }),
      ),
    );
  }
  async function clickMetric(label: string) {
    const trigger = container.querySelector<HTMLButtonElement>(`[data-metric="${label}"]`)!;
    expect(trigger).not.toBeNull();
    await act(async () => trigger.click());
    return trigger;
  }
  function expectMetric(text: string, width: string) {
    expect(container.querySelector("#metricPopoverValue")!.textContent).toBe(text);
    expect(container.querySelector<HTMLElement>("#metricPopoverFill")!.style.width).toBe(width);
    expect(container.querySelector("#metricPopover")!.getAttribute("aria-hidden")).toBe("false");
  }
  it.each(modes)("shows signed and over-100 text with bounded fills in %s mode", async (mode) => {
    await render(fixture(), mode);
    const available = await clickMetric("Available balance");
    expect(available.dataset.percent).toBe("-30.0");
    expectMetric("-30%", "0%");
    const spent = await clickMetric("Expenditure");
    expect(spent.dataset.percent).toBe("125.0");
    expectMetric("125%", "100%");
    await clickMetric("Available balance");
    expectMetric("-30%", "0%");
    await clickMetric("Semestral Budget");
    expectMetric("5%", "5%");
    await clickMetric("Starting Balance");
    expectMetric("100%", "100%");
    if (mode !== "off") {
      expect(container.querySelector("[data-counter]")).toBeNull();
      expect(available.getAttribute("aria-label")).toContain("Amount hidden");
      expect(available.getAttribute("aria-label")).toContain("negative amount");
    } else
      expect(container.querySelector("[data-counter]")!.getAttribute("data-counter")).toBe(
        "-30.00",
      );
  });
  it.each([
    ["Available balance", "-30%", "0%"],
    ["Expenditure", "125%", "100%"],
  ])("independently bounds the %s fill without changing the label", async (label, text, width) => {
    await render();
    await clickMetric("Starting Balance");
    await clickMetric(label);
    expectMetric(text, width);
  });
  it("shows fractional negative and over-100 labels without clamping their text", async () => {
    await render(
      fixture({
        availableCents: -1234,
        outflowCents: 11234,
        committedCents: 0,
      }),
    );
    await clickMetric("Available balance");
    expectMetric("-12.3%", "0%");
    await clickMetric("Expenditure");
    expectMetric("112.3%", "100%");
    await clickMetric("Semestral Budget");
    expectMetric("0%", "0%");
  });
  it.each([{ openingCents: 0, inflowCents: 0 }, { openingCents: null }, { inflowCents: null }])(
    "shows unavailable instead of a false zero when source is missing/nonpositive: %j",
    async (funds) => {
      await render(fixture(funds));
      for (const label of [
        "Available balance",
        "Expenditure",
        "Semestral Budget",
        "Starting Balance",
      ]) {
        const trigger = await clickMetric(label);
        expect(trigger.dataset.percent).toBe("unavailable");
        expectMetric("Unavailable", "0%");
        expect(container.querySelector("#metricPopover")!.textContent).toContain(
          "percentage unavailable",
        );
      }
    },
  );
  it("keeps real zero and unavailable numerator distinct", async () => {
    await render(fixture({ availableCents: 0, outflowCents: null, committedCents: 10000 }));
    await clickMetric("Available balance");
    expectMetric("0%", "0%");
    await clickMetric("Expenditure");
    expectMetric("Unavailable", "0%");
    await clickMetric("Semestral Budget");
    expectMetric("100%", "100%");
  });
  it("supports repeat toggles, Escape, outside dismissal and opening a different metric", async () => {
    await render();
    await clickMetric("Available balance");
    expectMetric("-30%", "0%");
    await clickMetric("Available balance");
    expect(container.querySelector("#metricPopover")!.getAttribute("aria-hidden")).toBe("true");
    await clickMetric("Expenditure");
    expectMetric("125%", "100%");
    await act(async () => {
      document.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(container.querySelector("#metricPopover")!.getAttribute("aria-hidden")).toBe("true");
    await clickMetric("Expenditure");
    expectMetric("125%", "100%");
    await act(async () => document.body.click());
    expect(container.querySelector("#metricPopover")!.getAttribute("aria-hidden")).toBe("true");
    await clickMetric("Available balance");
    expectMetric("-30%", "0%");
  });
});
