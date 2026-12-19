import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

vi.mock("server-only", () => ({}));

const ctx = { actor: "fresh@example.test", requestId: "fresh-install" };

describe("first write against an empty site_settings table", () => {
  it("saves through the sandbox reader, which stamps a version on first read", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    // The reachable flow: the page reads, then the form submits that stamp.
    const loaded = await store.getSiteSettings();
    expect(loaded.version, "the sandbox reader stamps a version").toBeTruthy();
    const result = await store.saveSiteSettings(
      { ...loaded, heroHeadline: "First write on a fresh install." },
      ctx,
    );
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(await store.getSiteSettings()).toMatchObject({
      heroHeadline: "First write on a fresh install.",
    });
  });

  it("leaves a stamp-less write refused, which is the fresh-install gap on Supabase", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    // DOCUMENTED GAP, not an endorsement: SupabaseAdminStore.getSiteSettings
    // returns DEFAULT_SITE_SETTINGS (no version) for an empty table, and the
    // store refuses any write whose stamp is blank, so a production install
    // that has never saved settings cannot save them at all. The sandbox hides
    // it by minting a version on read. Resolution belongs to the store owner:
    // see tmp/admin-loop/queue-DAL4-from-SET.md.
    const result = await store.saveSiteSettings(DEFAULT_SITE_SETTINGS, ctx);
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
  });
});
