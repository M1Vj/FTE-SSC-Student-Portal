import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAccess } from "@/server/admin/permissions";

vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ access: undefined as AdminAccess | undefined }));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: async () => auth.access,
}));

const settingsOfficer: AdminAccess = {
  isSuperAdmin: false,
  sections: ["settings"],
  email: "settings@example.test",
  displayName: "Settings officer",
};
const superAdmin: AdminAccess = { ...settingsOfficer, isSuperAdmin: true };
const ctx = { actor: "private-actor@example.test", requestId: "history-scope-test" };

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  for (const name of [
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  ])
    vi.stubEnv(name, "");
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  auth.access = settingsOfficer;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});

async function seedSharedIdHistory() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  const store = getAdminStore();
  const settings = await store.getSiteSettings();
  await store.appendAudit(
    "site_settings.save",
    "site_settings",
    "shared-id",
    settings,
    { ...settings, title: "Revised board title" },
    { ...ctx, actor: "public-editor@example.test" },
  );
  await store.appendAudit(
    "academic_term.current",
    "academic_term",
    "shared-id",
    null,
    { name: "Private current term", id: "shared-id" },
    ctx,
  );
  return store;
}

describe("settings history privilege boundary", () => {
  it("restricts a Settings officer to site-text history even when private events share the ID", async () => {
    await seedSharedIdHistory();
    const { scopedReader } = await import("@/server/admin/reader");
    const events = await scopedReader(settingsOfficer).listEntityHistory("settings", "shared-id");
    expect(events).toHaveLength(1);
    expect(events[0]?.actor).toBe("public-editor@example.test");
  });

  it("restricts the callable history action and retains private history for a council admin", async () => {
    await seedSharedIdHistory();
    const { loadEntityHistoryAction } = await import("@/server/admin/actions/history");
    const restricted = await loadEntityHistoryAction("settings", "shared-id");
    expect(restricted).toMatchObject({ ok: true, data: [{ actor: "public-editor@example.test" }] });
    auth.access = superAdmin;
    const unrestricted = await loadEntityHistoryAction("settings", "shared-id");
    expect(unrestricted.ok && unrestricted.data.map((event) => event.actor)).toContain(ctx.actor);
  });

  it("rejects private admin-settings reads before storage and allows council admins", async () => {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const read = vi.spyOn(getAdminStore(), "getAdminSettings");
    const { scopedReader } = await import("@/server/admin/reader");
    expect(() => scopedReader(settingsOfficer).getAdminSettings()).toThrow("Forbidden");
    expect(read).not.toHaveBeenCalled();
    expect(await scopedReader(superAdmin).getAdminSettings()).toEqual({ allowCorrections: false });
  });

  it("does not touch storage for denied account history or a missing Settings section", async () => {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const read = vi.spyOn(getAdminStore(), "listEntityHistory");
    const { loadEntityHistoryAction } = await import("@/server/admin/actions/history");
    expect(await loadEntityHistoryAction("account", "other-id")).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    auth.access = { ...settingsOfficer, sections: ["records"] };
    expect(await loadEntityHistoryAction("settings", "shared-id")).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["expense", "record", "meeting", "message", "project", "officer", "account"] as const)(
    "denies %s history to a Settings officer before reading storage",
    async (kind) => {
      const { getAdminStore } = await import("@/server/admin/get-store");
      const read = vi.spyOn(getAdminStore(), "listEntityHistory");
      const { scopedReader } = await import("@/server/admin/reader");
      const { loadEntityHistoryAction } = await import("@/server/admin/actions/history");
      expect(() => scopedReader(settingsOfficer).listEntityHistory(kind, "private-id")).toThrow(
        "Forbidden",
      );
      expect(await loadEntityHistoryAction(kind, "private-id")).toMatchObject({
        ok: false,
        error: { code: "forbidden" },
      });
      expect(read).not.toHaveBeenCalled();
    },
  );

  it("limits the live query before fetching rows and defensively rejects an out-of-scope response", async () => {
    const paths: string[] = [];
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        paths.push(String(input));
        return new Response(
          JSON.stringify([
            {
              id: "private-event",
              occurred_at: "2026-09-29T00:00:00.000Z",
              actor: ctx.actor,
              action: "academic_term.current",
              entity_type: "academic_term",
              entity_id: "shared-id",
              before: null,
              after: { name: "Private current term" },
              request_id: ctx.requestId,
              reason: null,
            },
          ]),
          { status: 200 },
        );
      }),
    );
    const { scopedReader } = await import("@/server/admin/reader");
    const events = await scopedReader(settingsOfficer).listEntityHistory("settings", "shared-id");
    expect(paths).toHaveLength(1);
    expect(new URL(paths[0]!).searchParams.get("entity_type")).toBe("in.(site_settings)");
    expect(events).toEqual([]);
  });
});
