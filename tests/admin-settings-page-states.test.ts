import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
const title = vi.hoisted(() => vi.fn());
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: title,
}));

describe("Settings route states", () => {
  it("sets the shell title and offers Retry when settings fail to load", async () => {
    const { default: ErrorState } = await import("../app/(admin)/admin/settings/error");
    const html = renderToStaticMarkup(createElement(ErrorState, { retry: vi.fn() }));
    expect(title).toHaveBeenCalledWith({ title: "Settings" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Could not load settings");
    expect(html).toContain("Retry");
    expect(html).not.toContain("<h1");
  });
  it("sets the shell title and announces the loading skeleton", async () => {
    const { default: LoadingState } = await import("../app/(admin)/admin/settings/loading");
    const html = renderToStaticMarkup(createElement(LoadingState));
    expect(title).toHaveBeenCalledWith({ title: "Settings" });
    expect(html).toContain('aria-label="Loading settings"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("admin-kit-skeleton");
    expect(html).not.toContain("<h1");
  });
});
