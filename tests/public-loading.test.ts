import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({
  current: { showPayments: true, showAttendance: true },
}));

vi.mock("@/components/public/public-copy", () => ({
  usePublicCopy: () => settings.current,
}));
vi.mock("@/components/public/route-pending-overlay", () => ({
  RouteLoadingFallback: () => null,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import PublicLoading from "../app/(site)/(public)/loading";

function renderLoading() {
  return renderToStaticMarkup(createElement(PublicLoading));
}

describe("public loading noscript quick links", () => {
  it.each([
    [true, true, ["/pay", "/pay/status", "/attendance"]],
    [true, false, ["/pay", "/pay/status"]],
    [false, true, ["/attendance"]],
    [false, false, []],
  ] as const)(
    "renders links for showPayments=%s and showAttendance=%s",
    (showPayments, showAttendance, expectedHrefs) => {
      settings.current = { showPayments, showAttendance };
      const markup = renderLoading();

      expect(markup.match(/href="[^"]+"/g) ?? []).toEqual(
        expectedHrefs.map((href) => `href="${href}"`),
      );
      if (expectedHrefs.length === 0) expect(markup).not.toContain('aria-label="Quick links"');
      else expect(markup).toContain('<nav class="home-hero-actions" aria-label="Quick links">');
    },
  );
});
