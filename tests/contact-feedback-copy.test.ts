import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/env", () => ({ getPublicDataMode: () => "live" }));
vi.mock("@/domain/supabase-board-repository", () => ({
  publicBoardRepository: {
    getPublishedTerms: async () => [{ slug: "2025-2026-second" }],
  },
}));

const { default: ContactPage } = await import("../app/(site)/(public)/contact/page");

it("Given the contact page, students are directed to the form that delivers feedback", async () => {
  const html = renderToStaticMarkup(await ContactPage({}));
  expect(html).toContain("Suggestions &amp; feedback form");
  expect(html).toContain("council’s admin inbox");
  expect(html).not.toContain("not currently delivered");
});

it.each([
  [undefined, "/feedback"],
  ["2025-2026-second", "/feedback?term=2025-2026-second"],
])("links the named feedback form for publication %s", async (term, href) => {
  const html = renderToStaticMarkup(
    await ContactPage(term ? { params: Promise.resolve({ term }) } : {}),
  );
  expect(html).toContain(`<a href="${href}">Suggestions &amp; feedback form</a>`);
});
