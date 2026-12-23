import { act, createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/admin/actions/public-funds", () => ({ savePublicFundsAction: vi.fn() }));

import { RecentChanges } from "@/components/admin/dashboard/recent-changes";
import { PublicFundsPanel } from "@/components/admin/finances/public-funds-panel";
import { PageToolbar } from "@/components/admin/ui/page-toolbar";
import { measureToastClearance } from "@/components/admin/ui/toast";

afterEach(() => vi.unstubAllGlobals());

describe("toast clearance", () => {
  const bar = (top: number, bottom: number, hidden = false) => ({
    hidden,
    matches: () => false,
    getBoundingClientRect: () => ({ top, bottom, height: bottom - top }),
  });

  it("counts a save bar that appears after the toast was raised", () => {
    vi.stubGlobal("getComputedStyle", (element: { hidden: boolean }) => ({
      display: element.hidden ? "none" : "flex",
    }));
    const bars: ReturnType<typeof bar>[] = [bar(0, 0, true)];
    const shell = { querySelectorAll: () => bars } as unknown as ParentNode;
    expect(measureToastClearance(shell, 900)).toBe(0);
    bars.push(bar(835, 900));
    expect(measureToastClearance(shell, 900)).toBe(65);
  });
});

describe("recent activity", () => {
  it("offers View all only when there is something to view", () => {
    const row = { key: "a", text: "You updated the site settings", meta: "1 min ago" };
    expect(renderToStaticMarkup(h(RecentChanges, { rows: [], all: [] }))).not.toContain("View all");
    expect(renderToStaticMarkup(h(RecentChanges, { rows: [row], all: [row] }))).toContain(
      "View all",
    );
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const funds = {
  termId: "TERM-1",
  updatedAt: "2026-12-01T00:00:00.000Z",
  openingCents: 12_000_000,
  inflowCents: 1_500_000,
  committedCents: 1_550_000,
  spentOverrideCents: null,
  spentNote: null,
  publishedSpentCents: 11_126_480,
};

describe("public funds card", () => {
  it("shows the saved figures while the editor is closed", () => {
    const markup = renderToStaticMarkup(h(PublicFundsPanel, { funds, termLabel: "First" }));
    expect(markup).toContain("<dt>Available balance</dt><dd>₱8,235.20</dd>");
    expect(markup).toContain("<dt>Spent</dt><dd>₱111,264.80</dd>");
  });

  it("uses the manual Spent amount when one is saved", () => {
    const markup = renderToStaticMarkup(
      h(PublicFundsPanel, {
        funds: { ...funds, spentOverrideCents: 10_500_000, spentNote: "Late posting" },
        termLabel: "First",
      }),
    );
    expect(markup).toContain("<dt>Spent</dt><dd>₱105,000.00</dd>");
    expect(markup).toContain("<dt>Available balance</dt><dd>₱14,500.00</dd>");
  });
});

describe.skipIf(!jsdomModule)("public funds card after an expense is published", () => {
  it("shows the refreshed automatic Spent amount without a reload", async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM("<div id='root'></div>");
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { createRoot } = await import("react-dom/client");
    const container = dom.window.document.getElementById("root")!;
    const root = createRoot(container);
    const show = (publishedSpentCents: number) =>
      act(async () =>
        root.render(
          h(PublicFundsPanel, { funds: { ...funds, publishedSpentCents }, termLabel: "First" }),
        ),
      );
    await show(funds.publishedSpentCents);
    await show(funds.publishedSpentCents + 100_000);
    expect(container.textContent).toContain("Spent₱112,264.80");
    expect(container.textContent).toContain("Available balance₱7,235.20");
    await act(async () => root.unmount());
    dom.window.close();
  });
});

describe("active filter chips", () => {
  it("keeps the remove button outside the label that is shortened", () => {
    const label = "Student Accessibility Wayfinding and Campus Signage";
    const markup = renderToStaticMarkup(
      h(PageToolbar, { activeFilters: [{ key: "p", label, onRemove: () => {} }] }),
    );
    expect(markup).toMatch(
      new RegExp(`<span class="adm-active-token__label">${label}</span><button`),
    );
  });
});
