import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

beforeEach(() => {
  vi.resetModules();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});

describe("projects list version DTO", () => {
  it("carries the authorized editor version and changes it after a write", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const editor = await store.getAdminProject("project-basa");
    expect(editor).not.toBeNull();
    const row = (await store.listProjects()).find((entry) => entry.id === editor?.id);
    expect(row).toHaveProperty("updatedAt", editor?.updatedAt);
    const saved = await store.updateProject(
      editor!.id,
      { summary: "A corrected summary." },
      {
        actor: "projects@example.test",
        requestId: "round3",
        expectedUpdatedAt: editor!.updatedAt,
      },
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error("Expected a project save");
    const after = (await store.listProjects()).find((entry) => entry.id === editor?.id);
    expect(after).toHaveProperty("updatedAt", saved.data.updatedAt);
    expect(saved.data.updatedAt).not.toBe(editor?.updatedAt);
  });

  it("list reads keep their stamps stable and return independent values", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const first = await store.listProjects();
    const second = await store.listProjects();
    expect(first[0]).toHaveProperty("updatedAt", expect.any(String));
    expect(first).toEqual(second);
    expect(first[0]).not.toBe(second[0]);
  });
});
