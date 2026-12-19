import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactNode } from "react";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/components/admin/ui", async (original) => {
  const actual = await original<typeof import("@/components/admin/ui")>();
  return {
    ...actual,
    useToast: () => vi.fn(),
    usePageTitle: () => undefined,
    useUnsavedChangesGuard: () => undefined,
    HistoryButton: () => null,
    Popover: ({ children }: { children: ReactNode }) => children,
  };
});

describe("project UI safety contracts", () => {
  it("creates an unpublished project so the server deletion policy can clean it up", async () => {
    const { NewProjectDialog } = await import(
      "@/components/admin/projects/list/new-project-dialog"
    );
    const html = renderToStaticMarkup(
      createElement(NewProjectDialog, { open: true, onOpenChange: vi.fn() }),
    );
    expect(html).toMatch(/name="published" value="false"/);
  });

  it("locks public fields and offers an explicit correction entry", async () => {
    const { ProjectEditorClient } = await import(
      "@/components/admin/projects/project-editor-client"
    );
    const html = renderToStaticMarkup(
      createElement(ProjectEditorClient, {
        project: {
          id: "PROJ-2026-001",
          slug: "project-basa",
          name: "Project Basa",
          status: "Completed",
          published: true,
          version: "2026-10-02T00:00:00Z",
        },
        source: {
          name: "Project Basa",
          slug: "project-basa",
          status: "Completed",
          summary: "Reading",
          detailsPublic: true,
          cardMetaPublic: true,
          description: "",
          objectives: [],
          owner: "",
          budgetPlannedCents: null,
          budgetSpentCents: null,
          linkedReceipt: "",
          timeline: "",
          sdgsText: "",
          milestones: [],
          currentStatus: "",
          publicSections: null,
          photos: [],
          documents: [],
        },
        committees: [],
        expenses: [],
        records: [],
        coverSrc: "",
        allowCorrections: true,
      }),
    );
    expect(html).toMatch(/<fieldset[^>]*disabled=""[^>]*>[\s\S]*?id="edit-name"/);
    expect(html).toContain("Correct…");
    expect(html).not.toContain("Delete project…");
    expect(html).not.toContain('id="section-photos"');
    expect(html).not.toContain('href="#section-photos"');
  });

  it("offers officers a deletion request for a project with corrections off", async () => {
    const { ProjectEditorClient } = await import(
      "@/components/admin/projects/project-editor-client"
    );
    const props = {
      project: {
        id: "PROJ-2026-777",
        slug: "zz-proj-blocked",
        name: "Blocked project",
        status: "Ongoing" as const,
        published: false,
        version: "2026-10-02T00:00:00Z",
      },
      source: {
        name: "Blocked project",
        slug: "zz-proj-blocked",
        status: "Ongoing",
        summary: "",
        detailsPublic: false,
        cardMetaPublic: false,
        description: "",
        objectives: [],
        owner: "",
        budgetPlannedCents: null,
        budgetSpentCents: null,
        linkedReceipt: "",
        timeline: "",
        sdgsText: "",
        milestones: [],
        currentStatus: "",
        publicSections: null,
        photos: [],
        documents: [],
      },
      committees: [],
      expenses: [],
      records: [],
      coverSrc: "",
      allowCorrections: false,
    };
    const { AdminIdentityProvider } = await import("@/components/admin/ui/admin-identity");
    const elevated = renderToStaticMarkup(
      createElement(
        AdminIdentityProvider,
        { identity: { displayName: "Admin", email: "", isSuperAdmin: true } },
        createElement(ProjectEditorClient, props),
      ),
    );
    expect(elevated).toContain('aria-label="Delete"');
    expect(elevated).not.toContain("Delete project…");
    expect(elevated).not.toContain("More project actions");

    const officer = renderToStaticMarkup(
      createElement(
        AdminIdentityProvider,
        {
          identity: {
            displayName: "Officer",
            email: "",
            accountId: "officer:project",
            isSuperAdmin: false,
          },
        },
        createElement(ProjectEditorClient, props),
      ),
    );
    expect(officer).toContain('aria-label="Request deletion"');
    expect(officer).not.toContain('aria-label="Delete"');
    expect(officer).not.toContain("Delete project…");
  });
});
