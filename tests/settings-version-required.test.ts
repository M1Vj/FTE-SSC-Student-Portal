import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
vi.mock("server-only", () => ({}));
const ctx = { actor: "settings-test", requestId: "settings-version-test" };
beforeEach(() => Reflect.deleteProperty(globalThis, "__fteAdminSandbox"));
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});
describe("Settings requires the rendered version", () => {
  for (const version of [undefined, "", "   "]) {
    it(`refuses missing/empty version ${JSON.stringify(version)} without changing sandbox data or audit`, async () => {
      const store = new SandboxAdminStore();
      const before = await store.getSiteSettings();
      const audit = await store.listAudit(100);
      expect(
        await store.saveSiteSettings(
          { ...before, version, heroHeadline: "Unversioned overwrite" },
          ctx,
        ),
      ).toMatchObject({ ok: false, error: { code: "conflict" } });
      expect(await store.getSiteSettings()).toEqual(before);
      expect(await store.listAudit(100)).toEqual(audit);
    });
    it(`refuses missing/empty version ${JSON.stringify(version)} before any live request`, async () => {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetchMock);
      const store = new SupabaseAdminStore("https://settings.invalid", "synthetic-test-key");
      expect(
        await store.saveSiteSettings({ ...DEFAULT_SITE_SETTINGS, version }, ctx),
      ).toMatchObject({ ok: false, error: { code: "conflict" } });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  }
});
