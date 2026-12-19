import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AdminAccess } from "@/server/admin/permissions";

const state = vi.hoisted(() => ({
  access: {
    isSuperAdmin: false,
    sections: ["projects"],
    email: "",
    displayName: "",
  } as AdminAccess,
  settings: vi.fn(),
  project: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: async (section: string) => {
    if (!state.access.sections.includes(section as never)) throw new Error("forbidden");
    return state.access;
  },
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({
    getAdminSettings: state.settings,
    getAdminProject: state.project,
    listProjects: async () => [],
    listOfficers: async () => [],
    listExpenses: async () => [],
    listRecords: async () => [],
  }),
}));
vi.mock("@/components/admin/projects/project-editor-client", () => ({
  ProjectEditorClient: "editor",
}));
vi.mock("@/components/admin/projects/projects-load-error", () => ({
  ProjectsLoadError: "load-error",
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not-found");
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.access = { isSuperAdmin: false, sections: ["projects"], email: "", displayName: "" };
  state.settings.mockResolvedValue({ allowCorrections: true, privateCanary: "PRIVATE_SETTINGS" });
  state.project.mockResolvedValue({
    id: "P",
    slug: "test",
    name: "Test",
    status: "Planned",
    details: {},
    updatedAt: "v1",
  });
});
afterEach(() => vi.restoreAllMocks());

async function load() {
  const { default: page } = await import("../app/(admin)/admin/projects/[slug]/edit/page");
  return (await page({ params: Promise.resolve({ slug: "test" }) })) as ReactElement<{
    allowCorrections: boolean;
  }>;
}

it.each([true, false, "true", null, undefined])(
  "projects officers receive only normalized corrections=%s",
  async (flag) => {
    state.settings.mockResolvedValue({ allowCorrections: flag, privateCanary: "PRIVATE_SETTINGS" });
    const result = await load();
    expect(result.type).toBe("editor");
    expect(result.props.allowCorrections).toBe(flag === true);
    expect(JSON.stringify(result)).not.toContain("PRIVATE_SETTINGS");
  },
);
it.each([false, true])(
  "preserves super=%s behavior and full-settings privacy",
  async (superAdmin) => {
    state.access.isSuperAdmin = superAdmin;
    const { scopedReader } = await import("@/server/admin/reader");
    const reader = scopedReader(state.access);
    if (superAdmin) expect(await reader.getAdminSettings()).toHaveProperty("privateCanary");
    else expect(() => reader.getAdminSettings()).toThrow("Forbidden");
    expect((await load()).props.allowCorrections).toBe(true);
  },
);
it("keeps real settings failures on the editor retry path", async () => {
  state.settings.mockRejectedValue(new Error("upstream private detail"));
  const result = await load();
  expect(result.type).toBe("load-error");
  expect(JSON.stringify(result)).not.toContain("private detail");
});
it("preserves missing-project handling", async () => {
  state.project.mockResolvedValue(null);
  await expect(load()).rejects.toThrow("not-found");
});
it("denies a wrong-section read before touching settings", async () => {
  state.access.sections = ["settings"];
  await expect(load()).rejects.toThrow("forbidden");
  expect(state.settings).not.toHaveBeenCalled();
});
it.each([[], ["settings"], ["messages"]].map((sections) => ({ sections })))(
  "guards the projection itself for sections=%s",
  async ({ sections }) => {
    state.access.sections = sections as AdminAccess["sections"];
    const { scopedReader } = await import("@/server/admin/reader");
    await expect(scopedReader(state.access).getProjectCorrectionSettings()).rejects.toThrow(
      "Forbidden",
    );
    expect(state.settings).not.toHaveBeenCalled();
  },
);
it.each(
  [["projects"], ["projects", "settings"], ["projects", "messages", "settings"]].map(
    (sections) => ({ sections }),
  ),
)("returns only the projection for sections=%s", async ({ sections }) => {
  state.access.sections = sections as AdminAccess["sections"];
  const { scopedReader } = await import("@/server/admin/reader");
  expect(await scopedReader(state.access).getProjectCorrectionSettings()).toEqual({
    allowCorrections: true,
  });
});
