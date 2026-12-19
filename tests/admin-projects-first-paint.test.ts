import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("page=3"),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: () => undefined,
  useToast: () => vi.fn(),
}));

describe("projects before viewport measurement", () => {
  it("renders a loading region rather than a desktop-sized page on phones", async () => {
    const { ProjectsExplorer } = await import("@/components/admin/projects/list/projects-explorer");
    const { PROJECTS } = await import("@/domain/fixture");
    const projects = Array.from({ length: 40 }, (_, i) => ({
      ...PROJECTS[0],
      id: `PROJ-2026-${i}`,
      slug: `first-paint-${i}`,
    }));
    const html = renderToStaticMarkup(createElement(ProjectsExplorer, { projects }));
    expect(html).toContain('aria-label="Loading projects"');
    expect(html).not.toContain("first-paint-");
    expect(html).not.toContain("Page 2 of 2");
  });
});
