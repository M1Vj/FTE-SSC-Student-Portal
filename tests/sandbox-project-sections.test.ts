import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/sandbox-store", () => ({
  publicSandboxOfficers: () => [],
  sandboxFixtureRowDeleted: () => false,
  sandboxProjectDocumentLinkDeleted: () => false,
  SandboxAdminStore: class {
    listTerms = async () =>
      PUBLIC_BOARD_FIXTURE.terms.map((term) => ({
        ...term,
        semester: term.name,
        isPublished: true,
        isCurrent: term.id === PUBLIC_BOARD_FIXTURE.currentTermId,
      }));
    getPublicFunds = async (termId: string) => {
      const funds = PUBLIC_BOARD_FIXTURE.publications.find((item) => item.termId === termId)!.funds;
      return { ...funds, spentOverrideCents: null, spentNote: null };
    };
    listPublishedExpensesForPublic = (termId: string) =>
      PUBLIC_BOARD_FIXTURE.publications.find((item) => item.termId === termId)!.expenses;
    listPublicEvents = async () => [];
    listProjects = async () =>
      PUBLIC_BOARD_FIXTURE.publications
        .find(({ termId }) => termId === PUBLIC_BOARD_FIXTURE.currentTermId)!
        .projects.map((project) => ({
          ...project,
          details: {
            ...project.details,
            publicSections: { overview: false, results: true, evidence: false, documents: false },
          },
        }));
    listExpenses = async () => [];
  },
}));
import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";

afterEach(() => vi.unstubAllEnvs());
it("applies editor section switches to sandbox board and story DTOs", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const board = await sandboxPublicBoardRepository.getPublicBoard();
  if (board.state !== "ready") throw new Error("Expected ready sandbox");
  const story = await sandboxPublicBoardRepository.getProjectStory(
    board.publication.projects[0].slug,
  );
  if (story?.state !== "ready") throw new Error("Expected ready story");
  for (const project of [board.publication.projects[0], story.project]) {
    expect(project.details).toMatchObject({
      description: "",
      objectives: [],
      photos: [],
      documents: [],
    });
    expect(project.details?.currentStatus).toBeTruthy();
    expect(project.details?.accomplishment.length).toBeGreaterThan(0);
  }
});
