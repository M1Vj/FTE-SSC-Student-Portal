import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { default: ContactPage } = await import("../app/(public)/contact/page");

it("Given the contact page, students are directed to the form that delivers feedback", async () => {
  const html = renderToStaticMarkup(await ContactPage({}));
  expect(html).toContain("Suggestions &amp; feedback form");
  expect(html).toContain("council’s admin inbox");
  expect(html).not.toContain("not currently delivered");
});
