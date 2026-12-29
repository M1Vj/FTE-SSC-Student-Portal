import { act, createElement as h } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { publicPublication } from "@/domain/amount-masking";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "@/domain/public-board-fixture";
import { buildExpensesCsv } from "@/components/public/funds-overview";
import { renderFundsForTest } from "./helpers/render-funds";

const { notify, save } = vi.hoisted(() => ({ notify: vi.fn(), save: vi.fn() }));
vi.mock("@/server/admin/actions/public-funds", () => ({ savePublicFundsAction: save }));
vi.mock("@/components/admin/finances/expense-sheets", () => ({}));
vi.mock("@/components/admin/shared/document-list", () => ({ DocumentList: () => null }));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<object>()),
  useToast: () => notify,
}));
const params = new URLSearchParams("q=paper");
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/finances",
  useSearchParams: () => params,
  useRouter: () => ({}),
}));

const term = { ...PUBLIC_TERMS[0], isCurrent: true };

it("distinguishes unavailable balances from zero activity and keeps published receipts usable", () => {
  const markup = renderFundsForTest(
    {
      ...CURRENT_PUBLICATION,
      funds: {
        ...CURRENT_PUBLICATION.funds,
        openingCents: null,
        inflowCents: null,
        outflowCents: null,
        committedCents: null,
        availableCents: null,
      },
    },
    term,
  );
  expect(markup).toContain("Fund totals are unavailable");
  expect(markup).toContain("Retry loading funds");
  expect(markup).toContain("All spending");
  expect(renderFundsForTest(CURRENT_PUBLICATION, term)).not.toContain("Retry loading funds");
});

it("exports full public amounts as signed PHP decimals", () => {
  const row = publicPublication(CURRENT_PUBLICATION, "off").expenses[0];
  expect(
    buildExpensesCsv([{ ...row, amountCents: { ...row.amountCents, cents: -123456 } }]),
  ).toContain(',"-1234.56",');
});

it.each(["all", "leading", "thousands"])(
  "labels %s masks and never exports private cents",
  (mode) => {
    const row = publicPublication(CURRENT_PUBLICATION, mode).expenses[0];
    const csv = buildExpensesCsv([{ ...row, amountCents: { ...row.amountCents, cents: 876543 } }]);
    expect(csv).toContain("Amount (PHP - masked)");
    expect(csv).toContain(row.amountCents.text);
    expect(csv).not.toContain("8765.43");
  },
);

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("funds refresh and download recovery", () => {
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
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });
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
  const refreshed = {
    ...funds,
    updatedAt: "2026-01-02T00:00:00Z",
    openingCents: 40000,
    publishedSpentCents: 500,
  };
  async function renderPanel(snapshot: typeof funds) {
    const { PublicFundsPanel } = await import("@/components/admin/finances/public-funds-panel");
    await act(async () =>
      root.render(h(PublicFundsPanel, { funds: snapshot, termLabel: "First" })),
    );
  }
  const toggle = () =>
    act(async () => document.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  const opening = () => document.querySelector<HTMLInputElement>('input[name="openingCents"]')!;
  it("retains a conflicted draft but shows the latest complete snapshot when collapsed", async () => {
    await renderPanel(funds);
    await toggle();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        opening(),
        "125.00",
      );
      opening().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await renderPanel(refreshed);
    expect(opening().value).toBe("125.00");
    expect(document.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(true);
    await toggle();
    expect(document.querySelector("dl")!.textContent).toContain("₱395.00");
    expect(document.body.textContent).toContain("Unsaved edits");
    await toggle();
    expect(opening().value).toBe("125.00");
    expect(document.querySelector<HTMLInputElement>('input[name="updatedAt"]')!.value).toBe(
      funds.updatedAt,
    );
    expect(document.querySelector("output")!.textContent).toBe("Unavailable");
  });
  it("uses the save response until refreshed props catch up and ignores a late old snapshot", async () => {
    save.mockResolvedValueOnce({ ok: true, data: refreshed });
    await renderPanel(funds);
    await toggle();
    await act(async () =>
      document.querySelector<HTMLButtonElement>("button[type=submit]")!.click(),
    );
    expect(save).toHaveBeenCalledOnce();
    expect(document.querySelector("output")!.textContent).toBe("₱395.00");
    await renderPanel(refreshed);
    await renderPanel(funds);
    expect(opening().value).toBe("400.00");
  });
  it("orders out-of-order database snapshots within one millisecond", async () => {
    await renderPanel({ ...refreshed, updatedAt: "2026-01-02T00:00:00.000987+00:00" });
    await renderPanel({ ...funds, updatedAt: "2026-01-02T00:00:00.000123+00:00" });
    expect(document.querySelector("dl")!.textContent).toContain("₱395.00");
  });
  it("hides unconfirmed totals and clears the prior editor when the term changes", async () => {
    save.mockRejectedValueOnce(new Error("connection lost"));
    await renderPanel(funds);
    await toggle();
    await act(async () =>
      document.querySelector<HTMLButtonElement>("button[type=submit]")!.click(),
    );
    expect(document.querySelector("output")!.textContent).toBe("Unavailable");
    await toggle();
    expect(document.querySelector("dl")).toBeNull();
    expect(document.querySelector("[role=alert]")!.textContent).toContain("could not be confirmed");
    await renderPanel({ ...refreshed, termId: "other", updatedAt: funds.updatedAt });
    expect(document.querySelector("dl")!.textContent).toContain("₱395.00");
    expect(document.querySelector("[role=alert]")).toBeNull();
  });
  it("disables CSV export for an empty filter result and hides a mismatched public term", async () => {
    const { FinancesClient } = await import("@/components/admin/finances/finances-client");
    await act(async () =>
      root.render(
        h(FinancesClient, {
          expenses: [],
          summary: { ...funds, currency: "PHP", spentCents: 0, availableCents: 10000 },
          termLabel: "Second",
          termId: "other",
          publicFunds: funds,
          projects: [],
          allowCorrections: false,
          categories: [],
        }),
      ),
    );
    expect(document.querySelector<HTMLButtonElement>(".fin-download")!.disabled).toBe(true);
    expect(document.body.textContent).toContain("Public funds could not load");
    expect(document.querySelector(".fin-public-funds__summary")).toBeNull();
  });
  it("identifies the term and filter scope, reports only initiation and cleans up blocked downloads", async () => {
    const { FinancesClient } = await import("@/components/admin/finances/finances-client");
    await act(async () =>
      root.render(
        h(FinancesClient, {
          expenses: [
            {
              receipt: "R1",
              category: "Training",
              description: "Paper",
              transactedOn: "2026-01-01",
              postedOn: null,
              status: "Approved",
              amountCents: 100,
              voidedAt: null,
              voidReason: null,
            },
          ],
          summary: { ...funds, currency: "PHP", spentCents: 100, availableCents: 9900 },
          termLabel: "First · AY 2026–2027",
          publicFunds: funds,
          projects: [],
          allowCorrections: false,
          categories: [],
        }),
      ),
    );
    let filename = "";
    const click = vi
      .spyOn(dom.window.HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        filename = this.download;
      });
    const download = document.querySelector<HTMLButtonElement>(".fin-download")!;
    await act(async () => download.click());
    expect(filename).toBe("fte-ssc-admin-expenses-first-ay-2026-2027-filtered.csv");
    expect(notify.mock.calls[0][0]).toMatch(/download started/i);
    click.mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    await act(async () => download.click());
    expect(notify.mock.calls.at(-1)?.[1]).toMatchObject({ tone: "danger" });
    expect(document.querySelector("a[download]")).toBeNull();
  });
});
