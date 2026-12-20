import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { publicProjectCard, publicPublication } from "@/domain/amount-masking";
import {
  CURRENT_TERM_ID,
  HISTORICAL_TERM_SLUG,
  MIDYEAR_TERM_SLUG,
  PUBLIC_BOARD_FIXTURE,
} from "@/domain/public-board-fixture";
import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";
import {
  deleteSandboxLegacyDocument,
  listSandboxLegacyDocuments,
  SandboxAdminStore,
} from "@/server/admin/sandbox-store";
import type { ProjectPatch } from "@/server/admin/validation";

const ctx = {
  actor: "visibility-test@example.test",
  requestId: "sandbox-project-visibility",
  reason: "Update sandbox project visibility",
};

const VISIBILITY_CASES = [
  { label: "both off", detailsPublic: false, cardMetaPublic: false, showMeta: false },
  { label: "page off, card meta on", detailsPublic: false, cardMetaPublic: true, showMeta: true },
  { label: "page on, card meta off", detailsPublic: true, cardMetaPublic: false, showMeta: true },
  { label: "both on", detailsPublic: true, cardMetaPublic: true, showMeta: true },
] as const;

type MatrixTarget = Readonly<{
  kind: string;
  slug: string | null;
  docId?: string;
  privateMarker?: string;
}>;

const MATRIX_TARGETS: readonly MatrixTarget[] = [
  { kind: "completed fixture", slug: "project-basa", docId: "PR-CUR-001" },
  { kind: "ongoing fixture", slug: "teaching-laboratory-revitalization", docId: "PR-CUR-002" },
  { kind: "inserted project", slug: null, privateMarker: "Private story body marker" },
];

const VISIBILITY_MATRIX = MATRIX_TARGETS.flatMap((target) =>
  VISIBILITY_CASES.map((entry) => ({ ...target, ...entry })),
);

const findBySlug = <T extends { slug: string }>(items: readonly T[], slug: string) =>
  items.find((item) => item.slug === slug);

async function readReadyBoard(termSlug?: string) {
  const board = await sandboxPublicBoardRepository.getPublicBoard(termSlug);
  if (board.state !== "ready") throw new Error("Expected ready sandbox board");
  return board;
}

async function updateProjectBySlug(store: SandboxAdminStore, slug: string, patch: ProjectPatch) {
  const row = await store.getAdminProject(slug);
  if (!row) throw new Error(`Expected project ${slug}`);
  const updated = await store.updateProject(row.id, patch, {
    ...ctx,
    expectedUpdatedAt: row.updatedAt,
  });
  if (!updated.ok) throw new Error(updated.error.message);
  return updated.data;
}

async function correctProjectBySlug(store: SandboxAdminStore, slug: string, patch: ProjectPatch) {
  const row = await store.getAdminProject(slug);
  if (!row) throw new Error(`Expected project ${slug}`);
  const updated = await store.correctEntity("project", row.id, patch, {
    ...ctx,
    expectedUpdatedAt: row.updatedAt,
  });
  if (!updated.ok) throw new Error(updated.error.message);
  return updated.data as typeof row;
}

async function saveVisibility(
  store: SandboxAdminStore,
  target: string | { id: string; updatedAt?: string },
  visibility: { detailsPublic?: boolean; cardMetaPublic?: boolean },
) {
  const row = typeof target === "string" ? await store.getAdminProject(target) : target;
  if (!row) throw new Error(`Expected project ${String(target)}`);
  const saved = await store.updateProjectVisibility(row.id, visibility, {
    ...ctx,
    expectedUpdatedAt: row.updatedAt,
  });
  expect(saved.ok).toBe(true);
  return row.id;
}

async function createInsertedProject(store: SandboxAdminStore, withDetails: boolean) {
  const created = await store.createProject(
    {
      name: withDetails ? "Sandbox Visibility Parity" : "Details Pending Project",
      status: withDetails ? "Ongoing" : "Completed",
      summary: withDetails ? "Inserted visibility check" : "Published without story details yet",
      published: true,
    },
    ctx,
  );
  if (!created.ok) throw new Error(created.error.message);
  if (!withDetails) return created.data;
  return updateProjectBySlug(store, created.data.slug, {
    description: "Private story body marker",
    owner: "Ways and Means Committee",
    timeline: "2026-09-01 to 2026-10-15",
    sdgs: [4],
    linkedReceipts: ["OR-2026-038"],
  });
}

async function expectPublicVisibility(
  slug: string,
  flags: { detailsPublic: boolean; cardMetaPublic: boolean; showMeta?: boolean },
  opts: { docId?: string; privateMarker?: string } = {},
) {
  const { detailsPublic, cardMetaPublic } = flags;
  const { docId, privateMarker } = opts;
  const showMeta = flags.showMeta ?? (detailsPublic || cardMetaPublic);
  const board = await readReadyBoard();
  const raw = findBySlug(board.publication.projects, slug);
  if (!raw?.details) throw new Error(`Expected sandbox project details for ${slug}`);
  expect(raw).toMatchObject({ detailsPublic, cardMetaPublic });
  expect(raw.details.owner).toBeTruthy();
  expect(raw.details.timeline).toBeTruthy();

  const story = await sandboxPublicBoardRepository.getProjectStory(slug);
  if (story?.state !== "ready") throw new Error(`Expected ready sandbox story for ${slug}`);
  expect(story.project).toMatchObject({ detailsPublic, cardMetaPublic });

  const projected = publicPublication(board.publication, "leading");
  const card = findBySlug(projected.projects, slug);
  if (!card) throw new Error(`Expected projected card for ${slug}`);
  expect(card).toEqual(publicProjectCard(raw, "leading"));
  expect(card).toMatchObject({ detailsPublic, cardMetaPublic });
  expect(card.details).toEqual(
    showMeta
      ? {
          sdgs: raw.details.sdgs,
          owner: raw.details.owner,
          timeline: raw.details.timeline,
          budgetSpentCents: expect.objectContaining({ masked: true }),
        }
      : { sdgs: raw.details.sdgs },
  );
  if (showMeta) expect(card.details?.budgetSpentCents).not.toHaveProperty("cents");

  const serialized = JSON.stringify(card);
  expect(serialized).not.toContain(raw.details.description);
  if (privateMarker) expect(serialized).not.toContain(privateMarker);
  if (docId) {
    expect(serialized).not.toContain(docId);
    expect(projected.projectDocumentLinks.some((entry) => entry.documentIds.includes(docId))).toBe(
      detailsPublic,
    );
  }
}

beforeEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T00:00:00Z"));
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("sandbox public board project visibility", () => {
  it.each(VISIBILITY_MATRIX)(
    "projects $label visibility for $kind",
    async ({ slug, docId, privateMarker, detailsPublic, cardMetaPublic, showMeta }) => {
      const store = new SandboxAdminStore();
      const target = slug ?? (await createInsertedProject(store, true));
      await saveVisibility(store, target, { detailsPublic, cardMetaPublic });
      await expectPublicVisibility(
        typeof target === "string" ? target : target.slug,
        { detailsPublic, cardMetaPublic, showMeta },
        { docId, privateMarker },
      );
    },
  );

  it("applies visibility without disclosure when stored details are missing", async () => {
    const store = new SandboxAdminStore();
    const hidden = { detailsPublic: false, cardMetaPublic: false };
    const pageOnly = { detailsPublic: true, cardMetaPublic: false };
    const basaId = await saveVisibility(store, "project-basa", hidden);
    const labId = await saveVisibility(store, "teaching-laboratory-revitalization", pageOnly);
    const inserted = await createInsertedProject(store, false);
    await saveVisibility(store, inserted, pageOnly);

    const sandbox = Reflect.get(globalThis, "__fteAdminSandbox") as {
      projects: Array<{ id: string; details?: unknown }>;
      projectDetails: Record<string, Record<string, unknown>>;
    };
    for (const id of [basaId, labId]) {
      const row = sandbox.projects.find((project) => project.id === id);
      if (row) delete row.details;
      sandbox.projectDetails[id] = {};
    }

    const listed = await store.listProjects();
    for (const id of [basaId, labId, inserted.id]) {
      expect(listed.find((project) => project.id === id)?.details).toBeUndefined();
    }

    await expectPublicVisibility("project-basa", hidden, { docId: "PR-CUR-001" });
    await expectPublicVisibility("teaching-laboratory-revitalization", pageOnly, {
      docId: "PR-CUR-002",
    });

    const board = await readReadyBoard();
    const insertedPublic = board.publication.projects.find((project) => project.id === inserted.id);
    if (!insertedPublic) throw new Error("Expected inserted project on sandbox board");
    expect(insertedPublic).toMatchObject(pageOnly);
    expect(insertedPublic.details).toBeUndefined();
    expect(publicProjectCard(insertedPublic, "leading").details).toBeUndefined();
    expect(await sandboxPublicBoardRepository.getProjectStory(insertedPublic.slug)).toBeUndefined();
  });

  it("preserves defaults, unchanged flags, sections, document filters, and terms", async () => {
    const store = new SandboxAdminStore();
    const storedBaseline = await store.listProjects();
    const untouched = await readReadyBoard();
    for (const [slug, detailsPublic] of [
      ["project-basa", true],
      ["teaching-laboratory-revitalization", false],
      ["peer-mentoring-hub", false],
    ] as const) {
      const storedRow = findBySlug(storedBaseline, slug);
      expect(storedRow?.detailsPublic).toBeUndefined();
      expect(storedRow?.cardMetaPublic).toBeUndefined();
      expect(findBySlug(untouched.publication.projects, slug)).toMatchObject({
        detailsPublic,
        cardMetaPublic: true,
      });
    }

    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    await correctProjectBySlug(store, "student-accessibility-wayfinding", { status: "Ongoing" });
    await saveVisibility(store, "teaching-laboratory-revitalization", { cardMetaPublic: false });
    await saveVisibility(store, "project-basa", { cardMetaPublic: false });
    const toolkit = await correctProjectBySlug(store, "learning-access-toolkit", {
      publicSections: { overview: false, results: true, evidence: false, documents: true },
    });
    await saveVisibility(store, toolkit, { detailsPublic: false, cardMetaPublic: false });

    const legacyDoc = listSandboxLegacyDocuments("finances", CURRENT_TERM_ID).find(
      (entry) => entry.id === "LIQ-2026-033",
    );
    if (!legacyDoc) throw new Error("Expected fixture legacy finance document");
    expect(
      deleteSandboxLegacyDocument("finances", CURRENT_TERM_ID, legacyDoc.id, legacyDoc.title, ctx),
    ).toMatchObject({ status: "deleted" });

    const current = await readReadyBoard();
    const projected = publicPublication(current.publication, "leading");
    for (const [slug, flags] of [
      ["student-accessibility-wayfinding", { detailsPublic: true, cardMetaPublic: true }],
      ["teaching-laboratory-revitalization", { detailsPublic: false, cardMetaPublic: false }],
      ["project-basa", { detailsPublic: true, cardMetaPublic: false }],
    ] as const) {
      expect(findBySlug(current.publication.projects, slug)).toMatchObject(flags);
    }

    const updatedToolkit = findBySlug(current.publication.projects, "learning-access-toolkit");
    if (!updatedToolkit?.details) throw new Error("Expected updated toolkit project");
    expect(updatedToolkit).toMatchObject({ detailsPublic: false, cardMetaPublic: false });
    expect(updatedToolkit.details).toMatchObject({ description: "", objectives: [], photos: [] });
    expect(updatedToolkit.details.currentStatus).toBeTruthy();
    expect(updatedToolkit.details.documents.some((doc) => doc.id === "LIQ-2026-033")).toBe(false);
    expect(publicProjectCard(updatedToolkit, "leading").details).toEqual({
      sdgs: updatedToolkit.details.sdgs,
    });
    expect(
      projected.projectDocumentLinks.some((entry) => entry.documentIds.includes("OR-2026-033")),
    ).toBe(false);

    const flagTuple = (project: { id: string; detailsPublic: boolean; cardMetaPublic: boolean }) =>
      [project.id, project.detailsPublic, project.cardMetaPublic] as const;
    for (const pastSlug of [HISTORICAL_TERM_SLUG, MIDYEAR_TERM_SLUG]) {
      const pastBoard = await readReadyBoard(pastSlug);
      const fixturePublication = PUBLIC_BOARD_FIXTURE.publications.find(
        (publication) => publication.termId === pastBoard.term.id,
      );
      if (!fixturePublication) throw new Error("Expected historical fixture publication");
      expect(pastBoard.publication.projects.map(flagTuple)).toEqual(
        fixturePublication.projects.map(flagTuple),
      );
      expect(
        await sandboxPublicBoardRepository.getProjectStory("learning-access-toolkit", pastSlug),
      ).toBeUndefined();
    }
  });
});
