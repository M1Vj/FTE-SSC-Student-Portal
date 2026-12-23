import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import ContactPage from "../app/(site)/(public)/contact/page";
import PrivacyPage from "../app/(site)/(public)/privacy/page";
import TermsPage from "../app/(site)/(public)/terms/page";

type TermParamsPage = (props: {
  params: Promise<{ term: string }>;
}) => ReactNode | Promise<ReactNode>;

type LinkInfo = { href: string; label: string };

function collectLinks(node: ReactNode): LinkInfo[] {
  if (Array.isArray(node)) return node.flatMap(collectLinks);
  if (!isValidElement(node)) return [];

  const element = node as ReactElement<{ href?: string; children?: ReactNode }>;
  const label = collectText(element.props.children).trim();
  const ownLink =
    typeof element.props.href === "string" ? [{ href: element.props.href, label }] : [];

  return [...ownLink, ...collectLinks(element.props.children)];
}

function collectText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  if (!isValidElement(node)) return "";
  return collectText((node as ReactElement<{ children?: ReactNode }>).props.children);
}

async function linksFor(page: unknown, term: string): Promise<LinkInfo[]> {
  const render = page as TermParamsPage;
  const result = await render({ params: Promise.resolve({ term }) });
  return collectLinks(result);
}

const selectedTerm = "ay-2025-2026-midyear";

describe("term-aware public information navigation", () => {
  it.each([
    ["Privacy", PrivacyPage],
    ["Terms", TermsPage],
    ["Contact", ContactPage],
  ])("preserves the selected term on the %s return link", async (_label, page) => {
    const links = await linksFor(page, selectedTerm);
    const returnLink = links.find(({ label }) => label.includes("Student Portal"));

    expect(returnLink?.href).toBe(`/?term=${selectedTerm}`);
  });

  it("preserves the selected term on Contact's Council section link", async () => {
    const links = await linksFor(ContactPage, selectedTerm);
    const councilLink = links.find(({ label }) => label.includes("View the council"));

    expect(councilLink?.href).toBe(`/?term=${selectedTerm}#officers`);
  });
});
