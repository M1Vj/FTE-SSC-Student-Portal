import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ usePathname: () => "/admin/ui-kit" }));
import { setToursDisabled, toursDisabled, TourProvider } from "../src/components/admin/help/tour";

describe("tour preference isolation", () => {
  beforeEach(() => vi.stubGlobal("window", undefined));
  afterEach(() => vi.unstubAllGlobals());
  it("server calls cannot change another request's preference", () => {
    expect(() => setToursDisabled(true)).not.toThrow();
    expect(toursDisabled()).toBe(false);
  });
  it("blocked storage fallback belongs to its browser Window", () => {
    const browser = () => ({
      get localStorage(): never {
        throw new Error("Storage unavailable");
      },
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal("window", browser());
    setToursDisabled(true);
    expect(toursDisabled()).toBe(true);
    vi.stubGlobal("window", browser());
    expect(toursDisabled()).toBe(false);
  });
  it("renders a stable server snapshot without browser storage", () => {
    expect(renderToStaticMarkup(createElement(TourProvider, null, "SSR child"))).toContain(
      "SSR child",
    );
  });
});
