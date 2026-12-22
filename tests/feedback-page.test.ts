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

const { default: FeedbackPage } = await import("../app/(public)/feedback/page");
const { FeedbackPageForm } = await import("../app/(public)/feedback/feedback-client");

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

describe("feedback page form", () => {
  it("renders the whole form in the page before JavaScript runs", async () => {
    const html = renderToStaticMarkup(await FeedbackPage({}));
    expect(html).toContain('id="feedbackForm"');
    for (const id of ["feedbackType", "feedbackName", "feedbackEmail", "feedbackMessage"]) {
      expect(html.split(`id="${id}"`)).toHaveLength(2);
    }
    expect(html).not.toContain("<dialog");
  });
});

describe.skipIf(!jsdomModule)("feedback page form submission", () => {
  it("keeps the draft on failure, then sends it and says so on the page", async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/feedback" });
    const win = dom.window as Window & typeof globalThis;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("CSS", { supports: () => false });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    const { createRoot } = await import("react-dom/client");
    const container = win.document.getElementById("root")!;
    const root = createRoot(container);

    try {
      await act(async () => root.render(createElement(FeedbackPageForm)));
      const form = container.querySelector<HTMLFormElement>("#feedbackForm")!;
      const message = container.querySelector<HTMLTextAreaElement>("#feedbackMessage")!;
      const status = container.querySelector('[role="status"]')!;
      const setValue = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(message) as object,
        "value",
      )!.set!;
      const submit = () =>
        act(async () => {
          form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
        });

      await submit();
      expect(fetchMock).not.toHaveBeenCalled();

      await act(async () => {
        setValue.call(message, "More benches near the library, please.");
        message.dispatchEvent(new win.Event("input", { bubbles: true }));
      });
      await submit();
      expect(status.textContent).toContain("Your draft is still here.");
      expect(message.value).toBe("More benches near the library, please.");

      await submit();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toMatchObject({
        topic: "Suggestion",
        message: "More benches near the library, please.",
      });
      expect(status.textContent).toBe("Your feedback was sent to the council.");
      expect(message.value).toBe("");
    } finally {
      await act(async () => root.unmount());
      win.close();
      vi.unstubAllGlobals();
    }
  });
});
