import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/components/admin/ui", async (original) => {
  const actual = await original<typeof import("@/components/admin/ui")>();
  return {
    ...actual,
    useToast: () => vi.fn(),
    usePageTitle: () => undefined,
    useUnsavedChangesGuard: () => undefined,
    HistoryButton: () => null,
    Popover: ({ children }: { children: React.ReactNode }) => children,
  };
});

describe("post-save cleanliness after a project save", () => {
  it("makes the freshly saved baseline the live draft so the save bar reads clean", async () => {
    const { mergeSavedProjectFields } = await import(
      "@/components/admin/projects/project-editor-client"
    );
    const { initialDraft, projectPersistenceSnapshot } = await import(
      "@/components/admin/projects/project-editor-helpers"
    );
    const source = {
      name: "  Garden Reading Corners  ",
      slug: "garden-reading-corners",
      status: "Proposed",
      summary: "",
      detailsPublic: false,
      cardMetaPublic: true,
      description: "",
      objectives: [],
      owner: "",
      budgetPlannedCents: null,
      budgetSpentCents: null,
      linkedReceipt: "",
      timeline: "",
      sdgsText: "",
      milestones: [{ label: "Kick-off review", date: "" }],
      currentStatus: "",
      publicSections: null,
      photos: [],
      documents: [],
    };
    // What the officer typed, before the store trimmed the name.
    const typed = {
      ...initialDraft(source, []),
      name: "  Garden Reading Corners  ",
    };
    // What the store persisted and returned.
    const saved = {
      id: "PROJ-2026-900",
      name: "Garden Reading Corners",
      slug: "garden-reading-corners",
      status: "Proposed" as const,
      summary: "",
      detailsPublic: false,
      cardMetaPublic: true,
      details: {
        description: "",
        objectives: [],
        owner: "",
        budgetPlannedCents: null,
        budgetSpentCents: null,
        linkedReceipt: "",
        timeline: "",
        sdgs: [],
        milestones: [{ label: "Kick-off review", date: "" }],
        publicSections: null,
        summary: "",
      },
      updatedAt: "2026-10-03T00:00:00.000Z#1",
    };

    const nextBaseline = mergeSavedProjectFields(typed, typed, saved as never);

    // The bug this guards: before the fix the draft kept the officer's raw,
    // padded text while the baseline carried the trimmed stored value, so the
    // save bar stayed "Unsaved changes" after a successful save. That pre-fix
    // state must read as dirty, and the merged post-save draft must not.
    expect(projectPersistenceSnapshot(typed)).not.toBe(projectPersistenceSnapshot(nextBaseline));
    expect(nextBaseline.milestones[0]?.label).toBe("Kick-off review");
    expect(nextBaseline.name).toBe("Garden Reading Corners");
  });
});
