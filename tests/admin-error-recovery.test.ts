import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminError from "../app/(admin)/admin/error";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn(() => "/admin/records") }));
vi.mock("next/navigation", () => ({ usePathname }));
vi.mock("@/components/admin/ui", () => ({
  Button: ({
    children,
    type,
    "aria-describedby": description,
  }: {
    children: ReactNode;
    type: "button";
    "aria-describedby"?: string;
  }) => createElement("button", { type, "aria-describedby": description }, children),
  ButtonLink: ({ children, href }: { children: ReactNode; href: string }) =>
    createElement("a", { href }, children),
}));

function markupFor(error: unknown) {
  return renderToStaticMarkup(createElement(AdminError, { error, reset: vi.fn() }));
}

beforeEach(() => {
  usePathname.mockReturnValue("/admin/records");
});

describe("admin page recovery", () => {
  it.each([
    { label: "null", value: null },
    { label: "undefined", value: undefined },
    { label: "primitive", value: "fixture raw error" },
    { label: "ordinary Error without a digest", value: new Error("fixture raw error") },
    { label: "numeric digest", value: { digest: 8 } },
    { label: "object digest", value: { digest: { code: "fixture raw error" } } },
  ])("keeps the fallback usable and omits a support code for $label", ({ value }) => {
    const html = markupFor(value);
    expect(html).toContain('id="admin-error-title"');
    expect(html).toContain('type="button">Try again</button>');
    expect(html).toContain('href="/admin">Back to dashboard</a>');
    expect(html).not.toContain("Support code:");
    expect(html).not.toContain("fixture raw error");
  });

  it("provides a focusable heading without putting it in the Tab sequence", () => {
    const html = markupFor(new Error("fixture only"));
    const openingHeading = html.match(/<h2\b[^>]*\sid="admin-error-title"[^>]*>/)?.[0];
    expect(openingHeading).toContain(' tabindex="-1"');
    expect(openingHeading).toContain(' data-admin-error-focus=""');
    const openingSection = html.match(/<section\b[^>]*\sclass="admin-error-state"[^>]*>/)?.[0];
    expect(openingSection).toContain(' aria-labelledby="admin-error-title"');
  });

  it("connects the Reload button to its unsaved-changes warning", () => {
    const html = markupFor(new Error("fixture only"));
    const reloadButton = html.match(/<button\b[^>]*>Reload this page<\/button>/)?.[0];
    expect(reloadButton).toContain(' type="button"');
    expect(reloadButton).toContain(' aria-describedby="admin-reload-warning"');
    expect(html).toContain(
      '<p id="admin-reload-warning">Reloading may discard unsaved changes.</p>',
    );
  });

  it("shows the support code without showing the underlying error text", () => {
    const error = Object.assign(new Error("fixture raw error"), { digest: "recover-42" });
    const html = markupFor(error);
    expect(html).toContain("Support code: recover-42");
    expect(html).not.toContain("fixture raw error");
  });

  it.each(["/admin", "/admin/"])("offers a different recovery destination from %s", (path) => {
    usePathname.mockReturnValue(path);
    const html = markupFor(new Error("fixture only"));
    expect(html).toContain('href="/">Go to the public board</a>');
    expect(html).not.toContain('href="/admin"');
  });
});
