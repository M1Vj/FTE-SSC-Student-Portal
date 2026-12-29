import { updateTag } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildProjectVisibilityPatch } from "@/components/admin/projects/project-editor-helpers";
import { publicProjectCard } from "@/domain/amount-masking";
import {
  CURRENT_TERM_ID,
  CURRENT_TERM_SLUG,
  HISTORICAL_TERM_SLUG,
} from "@/domain/public-board-fixture";
import { sandboxPublicBoardRepository as board } from "@/domain/sandbox-public-board";
import { createProjectAction, updateProjectAction } from "@/server/admin/actions/projects";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { publishedStoryParams } from "@/server/public/route-params";
import { PATCH } from "../app/api/admin/projects/route";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: vi.fn() }));

const actor = { actor: "editor@example.test", requestId: "project-handover" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T00:00:00Z"));
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("FTE_DATA_MODE", "sandbox");
  vi.mocked(guardMutation).mockResolvedValue({ ok: true, mode: "sandbox", data: actor });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function createDraft() {
  const result = await createProjectAction(
    null,
    form({
      expectedTermId: CURRENT_TERM_ID,
      creationKey: crypto.randomUUID(),
      name: "Shared Reading Room",
      summary: "A student-led reading space.",
      status: "Completed",
      published: "false",
    }),
  );
  if (!result.ok || !result.data.updatedAt) throw new Error("Expected a versioned draft");
  expect(result.data.published).toBe(false);
  return { ...result.data, version: result.data.updatedAt };
}

function publish(id: string, version: string) {
  return updateProjectAction(null, form({ id, version, published: "true" }));
}

async function card(id: string, term: string = CURRENT_TERM_SLUG) {
  const result = await board.getPublicBoard(term);
  if (result.state !== "ready" || result.term.slug !== term) throw new Error("Wrong publication");
  const project = result.publication.projects.find((entry) => entry.id === id);
  return project && publicProjectCard(project);
}

describe("project publication from the editor", () => {
  it("publishes only the reviewed draft version in its own term", async () => {
    const { id, slug, version } = await createDraft();
    const description = "Students reopened the reading room with 120 donated books.";
    const saved = await updateProjectAction(null, form({ id, version, description }));
    if (!saved.ok || !saved.data.updatedAt) throw new Error("Expected a versioned edit");
    const reviewed = saved.data.updatedAt;
    expect(reviewed).not.toBe(version);
    vi.mocked(updateTag).mockClear();

    expect(await publish(id, version)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await publish(id, " ")).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(updateTag).not.toHaveBeenCalled();
    expect(await getAdminStore().getAdminProject(slug)).toEqual(saved.data);
    expect(await card(id)).toBeUndefined();
    expect(await board.getProjectStory(slug, CURRENT_TERM_SLUG)).toBeUndefined();

    const published = await publish(id, reviewed);
    if (!published.ok || !published.data.updatedAt) throw new Error("Expected a versioned result");
    expect(published.data).toMatchObject({ id, published: true, details: saved.data.details });
    expect(published.data.updatedAt).not.toBe(reviewed);
    expect(guardMutation).toHaveBeenLastCalledWith("admin-projects", undefined);
    expect(updateTag).toHaveBeenCalledWith("public-board");
    expect(updateTag).toHaveBeenCalledWith("public-projects");
    expect(await card(id)).toMatchObject({ slug, termId: CURRENT_TERM_ID, detailsPublic: true });
    expect(await board.getProjectStory(slug, CURRENT_TERM_SLUG)).toMatchObject({
      state: "ready",
      project: { id, published: true, details: { description } },
    });
    expect(await card(id, HISTORICAL_TERM_SLUG)).toBeUndefined();
    expect(await board.getProjectStory(slug, HISTORICAL_TERM_SLUG)).toBeUndefined();
    expect(await publish(id, reviewed)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await getAdminStore().getAdminProject(slug)).toEqual(published.data);
  });

  it("keeps a hidden page and card metadata hidden through denial and retry", async () => {
    // Completed projects default to visible. A saved override must win on publication.
    const { id, slug, version } = await createDraft();
    const saved = await getAdminStore().updateProjectVisibility(
      id,
      { detailsPublic: false, cardMetaPublic: false },
      { ...actor, expectedUpdatedAt: version, reason: "Waiting for the committee review." },
    );
    if (!saved.ok || !saved.data.updatedAt) throw new Error("Expected saved visibility");
    const reviewed = saved.data.updatedAt;
    vi.mocked(guardMutation).mockResolvedValueOnce({
      ok: false,
      error: { code: "forbidden", message: "Access denied." },
    });
    expect(await publish(id, reviewed)).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(await card(id)).toBeUndefined();
    expect(await publish(id, reviewed)).toMatchObject({ ok: true, data: { published: true } });
    expect(await card(id)).toMatchObject({ slug, detailsPublic: false, cardMetaPublic: false });
    expect(await publishedStoryParams("projects", true)).not.toContainEqual({
      term: CURRENT_TERM_SLUG,
      slug,
    });
  });

  it("hides a locked legacy timeline without correcting or rewriting the dates", async () => {
    const { id, slug, version } = await createDraft();
    const timeline = "2027-02-29−1 Mar 2027";
    const store = getAdminStore();
    const seeded = await store.updateProject(
      id,
      { published: true, timeline },
      { ...actor, expectedUpdatedAt: version },
    );
    if (!seeded.ok || !seeded.data.updatedAt) throw new Error("Expected a locked project");
    const expectedUpdatedAt = seeded.data.updatedAt;
    const path = { term: CURRENT_TERM_SLUG, slug };
    expect(await publishedStoryParams("projects", true)).toContainEqual(path);
    expect((await card(id))?.details?.timeline).toBe(timeline);
    expect(
      await updateProjectAction(null, form({ id, version: expectedUpdatedAt, timeline: "" })),
    ).toMatchObject({ ok: false, error: { code: "forbidden" } });

    const payload = buildProjectVisibilityPatch({
      id,
      expectedUpdatedAt,
      baseline: { detailsPublic: true, cardMetaPublic: true },
      draft: { detailsPublic: false, cardMetaPublic: false },
      reason: "Hide dates until the committee confirms them.",
    });
    const hide = () =>
      PATCH(
        new Request("https://example.test/api/admin/projects", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );
    expect((await hide()).status).toBe(200);
    expect((await hide()).status).toBe(409);
    expect(await publishedStoryParams("projects", true)).not.toContainEqual(path);
    const hidden = await card(id);
    expect(hidden).toMatchObject({ published: true, detailsPublic: false, cardMetaPublic: false });
    expect(hidden?.details).not.toHaveProperty("timeline");
    expect((await store.getAdminProject(slug))?.details).toEqual(seeded.data.details);
  });
});
