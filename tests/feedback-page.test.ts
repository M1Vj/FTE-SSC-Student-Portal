import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/env", () => ({ getPublicDataMode: () => "live" }));
vi.mock("@/domain/supabase-board-repository", () => ({
  publicBoardRepository: {
    getPublishedTerms: async () => [
      { slug: "ay-2026-2027-first-semester" },
      { slug: "ay-2025-2026-second-semester" },
    ],
  },
}));

const { default: FeedbackPage } = await import("../app/(site)/(public)/feedback/page");
const { FeedbackDialogTrigger } = await import("../app/(site)/(public)/feedback/feedback-client");

describe("feedback page initial portal links (#450)", () => {
  it.each([
    [undefined, "/"],
    ["ay-2025-2026-second-semester", "/?term=ay-2025-2026-second-semester"],
    ["", "/"],
    ["   ", "/"],
    ["unknown-term", "/"],
    ["__multiple", "/"],
    [["ay-2025-2026-second-semester", "ay-2026-2027-first-semester"], "/"],
    [["ay-2025-2026-second-semester", "ay-2025-2026-second-semester"], "/"],
    [["", "ay-2025-2026-second-semester"], "/"],
  ] as const)("renders both initial portal links as %s -> %s", async (term, expectedHref) => {
    const html = renderToStaticMarkup(
      await FeedbackPage(term === undefined ? {} : { searchParams: Promise.resolve({ term }) }),
    );
    expect(html).toContain(`<a class="event-back" href="${expectedHref}">← Student Portal</a>`);
    expect(html).toContain(`<a href="${expectedHref}">Return to the Student Portal</a>`);
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;

describe.skipIf(!jsdomModule)("feedback dialog trigger unavailable notice (#377)", () => {
  it("clears the stale unavailable notice once #feedback exists and opens it", async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM('<div id="root"></div>');
    const win = dom.window as Window & typeof globalThis;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { createRoot } = await import("react-dom/client");
    const container = win.document.getElementById("root")!;
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          createElement(FeedbackDialogTrigger, {
            termQuery: "?term=ay-2025-2026-second-semester",
          }),
        );
      });
      const openButton = container.querySelector<HTMLButtonElement>(
        '[data-testid="feedback-page-open-dialog"]',
      )!;

      // Initially absent: clicking shows the unavailable notice with term-preserving contact link.
      await act(async () => openButton.click());
      const note = container.querySelector('[data-testid="feedback-fab-missing-note"]');
      expect(note).not.toBeNull();
      expect(note?.innerHTML).toContain('href="/contact?term=ay-2025-2026-second-semester"');

      // Once the global #feedback FAB mounts, clicking again clears the stale notice and triggers it.
      const fab = win.document.createElement("button");
      fab.id = "feedback";
      const onFabClick = vi.fn();
      fab.addEventListener("click", onFabClick);
      win.document.body.appendChild(fab);

      await act(async () => openButton.click());
      expect(onFabClick).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[data-testid="feedback-fab-missing-note"]')).toBeNull();
    } finally {
      await act(async () => root.unmount());
      win.close();
      vi.unstubAllGlobals();
    }
  });
});
