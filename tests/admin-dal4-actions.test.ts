import { beforeEach, describe, expect, it, vi } from "vitest";

const actionMocks = vi.hoisted(() => ({
  guardMutation: vi.fn(async () => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { actor: "officer@example.test", requestId: "dal4-action" },
  })),
  access: {
    isSuperAdmin: false,
    sections: ["messages"],
    email: "officer@example.test",
    displayName: "officer",
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: actionMocks.guardMutation }));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: vi.fn(async () => actionMocks.access),
}));

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetSandbox();
  actionMocks.access = {
    isSuperAdmin: false,
    sections: ["messages"],
    email: "officer@example.test",
    displayName: "officer",
  };
});

const baseAccess = {
  isSuperAdmin: false,
  sections: ["messages"],
  email: "officer@example.test",
  displayName: "officer",
};

const ctx = { actor: "officer@example.test", requestId: "dal4-action" };

async function messageVersion(id: string): Promise<string> {
  const { getAdminStore } = await import("@/server/admin/get-store");
  const found = (await getAdminStore().listMessages()).find((message) => message.id === id);
  if (!found?.updatedAt) throw new Error(`No version for ${id}.`);
  return found.updatedAt;
}

function statusForm(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

describe("DAL4 message status action", () => {
  it("refuses a version-less status write and keeps the row", async () => {
    const { setMessageStatusAction } = await import("@/server/admin/actions/messages");
    const before = await messageVersion("FB-001");
    const result = await setMessageStatusAction(
      null,
      statusForm({ id: "FB-001", status: "In review" }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });
    expect(await messageVersion("FB-001")).toBe(before);
  });

  it("refuses a stale version and applies the current one", async () => {
    const { setMessageStatusAction } = await import("@/server/admin/actions/messages");
    const rendered = await messageVersion("FB-001");
    const first = await setMessageStatusAction(
      null,
      statusForm({ id: "FB-001", status: "In review", expectedUpdatedAt: rendered }),
    );
    expect(first.ok).toBe(true);
    const stale = await setMessageStatusAction(
      null,
      statusForm({ id: "FB-001", status: "Resolved", expectedUpdatedAt: rendered }),
    );
    expect(stale).toMatchObject({ ok: false, error: { code: "conflict" } });
    const current = await messageVersion("FB-001");
    const applied = await setMessageStatusAction(
      null,
      statusForm({ id: "FB-001", status: "Resolved", expectedUpdatedAt: current }),
    );
    expect(applied.ok).toBe(true);
  });

  it("refuses an over-long audit reason and changes nothing", async () => {
    const { setMessageStatusAction } = await import("@/server/admin/actions/messages");
    const before = await messageVersion("FB-001");
    const refused = await setMessageStatusAction(
      null,
      statusForm({
        id: "FB-001",
        status: "In review",
        reason: "r".repeat(501),
        expectedUpdatedAt: before,
      }),
    );
    expect(refused).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(await messageVersion("FB-001")).toBe(before);
  });

  it("refuses a direct reopen and points at the correction flow", async () => {
    const { setMessageStatusAction } = await import("@/server/admin/actions/messages");
    const version = await messageVersion("FB-003");
    const result = await setMessageStatusAction(
      null,
      statusForm({
        id: "FB-003",
        status: "In review",
        reason: "New reply from the student",
        expectedUpdatedAt: version,
      }),
    );
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    if (!result.ok) expect(result.error.message).toMatch(/correction/);
  });

  it("reopens a resolved message through the reasoned correction", async () => {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const store = getAdminStore();
    const saved = await store.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(saved.ok).toBe(true);
    const version = await messageVersion("FB-003");
    const { correctEntityAction } = await import("@/server/admin/actions/corrections");
    const form = new FormData();
    form.set("kind", "message");
    form.set("id", "FB-003");
    form.set("reason", "New reply from the student");
    form.set("patch", JSON.stringify({ status: "New" }));
    form.set("expectedUpdatedAt", version);
    const result = await correctEntityAction(null, form);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected the correction to succeed.");
    // The action returns the post-write stamp so the next write threads it.
    expect(await messageVersion("FB-003")).not.toBe(version);
    expect((result.data as { updatedAt?: string }).updatedAt).toBe(await messageVersion("FB-003"));
    const history = await store.listEntityHistory("message", "FB-003", 1);
    expect(history[0]?.reason).toBe("New reply from the student");
  });
});

describe("DAL4 paged history action", () => {
  it("walks every page with the cursor and reports the end", async () => {
    actionMocks.access = { ...baseAccess, sections: ["messages"] };
    const { getAdminStore } = await import("@/server/admin/get-store");
    const store = getAdminStore();
    let version = await messageVersion("FB-001");
    for (const next of ["In review", "New", "Resolved"] as const) {
      const result = await store.setMessageStatus("FB-001", next, {
        ...ctx,
        expectedUpdatedAt: version,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("Setup write failed.");
      const stamp = result.data.updatedAt;
      if (!stamp) throw new Error("Setup write carried no version.");
      version = stamp;
    }
    const { loadEntityHistoryPageAction } = await import("@/server/admin/actions/history");
    const first = await loadEntityHistoryPageAction("message", "FB-001", 2);
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("First page failed.");
    expect(first.data.events).toHaveLength(2);
    expect(first.data.hasOlder).toBe(true);
    expect(first.data.cursor).not.toBeNull();
    const second = await loadEntityHistoryPageAction(
      "message",
      "FB-001",
      2,
      first.data.cursor as string,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("Second page failed.");
    expect(second.data.events).toHaveLength(1);
    expect(second.data.hasOlder).toBe(false);
    expect(second.data.cursor).toBeNull();
    const ids = [...first.data.events, ...second.data.events].map((event) => event.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("refuses malformed cursors and unauthorized roles", async () => {
    const { loadEntityHistoryPageAction } = await import("@/server/admin/actions/history");
    actionMocks.access = { ...baseAccess, sections: ["messages"] };
    const malformed = await loadEntityHistoryPageAction("message", "FB-001", 10, "no-separator");
    expect(malformed).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    const badDate = await loadEntityHistoryPageAction("message", "FB-001", 10, "not-a-date|abc");
    expect(badDate).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    actionMocks.access = { ...baseAccess, sections: ["records"] };
    const forbidden = await loadEntityHistoryPageAction("message", "FB-001", 10);
    expect(forbidden).toMatchObject({ ok: false, error: { code: "forbidden" } });
    actionMocks.access = { ...baseAccess, isSuperAdmin: false, sections: ["settings"] };
    const account = await loadEntityHistoryPageAction("account", "OFF-2026-001", 10);
    expect(account).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });

  it("agrees with the live store on the code for a malformed version stamp", async () => {
    // Both stores must refuse the same input the same way, or a UI branch on
    // one code silently breaks on the other transport.
    const { getAdminStore } = await import("@/server/admin/get-store");
    const store = getAdminStore();
    const malformed = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      expectedUpdatedAt: "not-a-stamp",
    });
    expect(malformed).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });
    const crafted = "2026-01-01T00:00:00.000Z,or=(id.eq.x)";
    const craftedResult = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      expectedUpdatedAt: crafted,
    });
    expect(craftedResult).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    // Nothing changed: a rejected stamp never reaches the row.
    expect((await store.listMessages()).find((message) => message.id === "FB-001")?.status).toBe(
      "New",
    );
  });

  it("clamps an out-of-range page size like the legacy action", async () => {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const store = getAdminStore();
    // Seed two visible events so the clamped page returns data, not a
    // vacuous empty list that would pass even if clamping broke.
    const firstVersion = await messageVersion("FB-001");
    const moved = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      expectedUpdatedAt: firstVersion,
    });
    expect(moved.ok).toBe(true);
    const { loadEntityHistoryPageAction } = await import("@/server/admin/actions/history");
    const clamped = await loadEntityHistoryPageAction("message", "FB-001", 500);
    expect(clamped.ok).toBe(true);
    if (!clamped.ok) throw new Error("Clamped page failed.");
    expect(clamped.data.events.length).toBeGreaterThan(0);
    expect(clamped.data.events.length).toBeLessThanOrEqual(50);
  });
});
