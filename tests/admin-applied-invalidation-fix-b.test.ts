import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ write: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({
    ok: true,
    data: { actor: "admin@example.test", requestId: "fix-b" },
  }),
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({
    createEvent: mocks.write,
    updateEvent: mocks.write,
    setEventPublished: mocks.write,
    correctEntity: mocks.write,
    updateProjectVisibility: mocks.write,
  }),
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: mocks.revalidate }));
import {
  createEventAction,
  updateEventAction,
  setEventPublishedAction,
} from "@/server/admin/actions/events";
import { correctEntityAction } from "@/server/admin/actions/corrections";
import { PATCH } from "../app/api/admin/projects/route";
function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}
beforeEach(() => vi.clearAllMocks());
const event = {
  title: "Learning day",
  slug: "learning-day",
  date: "2026-10-04",
  location: "Commons",
  summary: "A learning day.",
  article: "[]",
  images: "[]",
};
const cases = [
  ["create event", createEventAction, { ...event, termId: "TERM-test" }, "events"],
  ["update event", updateEventAction, { ...event, id: "EVT-test" }, "events"],
  ["publish event", setEventPublishedAction, { id: "EVT-test", published: "true" }, "events"],
  [
    "correct project",
    correctEntityAction,
    {
      kind: "project",
      id: "PROJ-test",
      reason: "Correcting the project name.",
      patch: '{"name":"Updated"}',
    },
    "projects",
  ],
] as const;
it.each(cases)(
  "%s invalidates once when the mutation applied despite a readback failure",
  async (_label, action, fields, section) => {
    const failure = {
      ok: false,
      error: { code: "upstream_error", message: "Readback failed", mutationApplied: true },
    };
    mocks.write.mockResolvedValueOnce(failure);
    expect(await action(null, form(fields))).toBe(failure);
    expect(mocks.revalidate).toHaveBeenCalledExactlyOnceWith(section);
  },
);
it.each(cases)("%s does not invalidate a rejected mutation", async (_label, action, fields) => {
  mocks.write.mockResolvedValueOnce({ ok: false, error: { code: "conflict", message: "Changed" } });
  await action(null, form(fields));
  expect(mocks.revalidate).not.toHaveBeenCalled();
});
it.each([{ detailsPublic: true }, { cardMetaPublic: false }])(
  "visibility route accepts a single flag %j",
  async (patch) => {
    const expectedUpdatedAt = "2026-10-20T01:00:00.123456+00:00";
    const project = {
      id: "PROJ-test",
      slug: "test",
      detailsPublic: false,
      cardMetaPublic: true,
      ...patch,
    };
    mocks.write.mockResolvedValueOnce({
      ok: true,
      mode: "live",
      data: { ...project, updatedAt: "2026-10-20T01:00:01.123456+00:00" },
    });
    const response = await PATCH(
      new Request("http://localhost/api/admin/projects", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "PROJ-test", ...patch, expectedUpdatedAt }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ saved: true, project });
    expect(mocks.write).toHaveBeenCalledWith(
      "PROJ-test",
      patch,
      expect.objectContaining({ expectedUpdatedAt }),
    );
  },
);
