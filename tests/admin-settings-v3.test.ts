import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  siteSettingsToRow,
  validateSiteSettings,
} from "@/domain/site-settings";
import {
  validateSettingsDraft,
  describeSettingsChange,
} from "@/components/admin/settings/settings-helpers";
vi.mock("server-only", () => ({}));
const ctx = { actor: "set@example.test", requestId: "settings-v3" };
beforeEach(() => Reflect.deleteProperty(globalThis, "__fteAdminSandbox"));
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});
describe("footer statement settings contract", () => {
  it("fills newly added settings keys in a hot-reloaded legacy sandbox", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const original = await store.getSiteSettings();
    const state = Reflect.get(globalThis, "__fteAdminSandbox");
    for (const key of [
      "footerStatementLine1",
      "footerStatementLine2",
      "footerStatementLine3",
      "footerStatementLine4",
    ] as const)
      Reflect.deleteProperty(state.settings, key);
    expect(await store.getSiteSettings()).toMatchObject({
      version: original.version,
      footerStatementLine1: "Transparency creates",
      footerStatementLine2: "trust.",
      footerStatementLine3: "Accountability builds",
      footerStatementLine4: "leadership.",
    });
    expect(await store.listAudit(10)).toHaveLength(0);
  });
  it("defaults to four lines and roundtrips database columns", () => {
    expect(DEFAULT_SITE_SETTINGS).toMatchObject({
      footerStatementLine1: "Transparency creates",
      footerStatementLine2: "trust.",
      footerStatementLine3: "Accountability builds",
      footerStatementLine4: "leadership.",
    });
    const settings = { ...DEFAULT_SITE_SETTINGS, footerStatementLine4: "service." };
    expect(siteSettingsToRow(settings)).toMatchObject({ footer_statement_line4: "service." });
    expect(parseSiteSettings(siteSettingsToRow(settings))).toMatchObject(settings);
    expect(parseSiteSettings({ footer_statement_line4: "  " })).toMatchObject({
      footerStatementLine4: "leadership.",
    });
  });
  it.each(["", "   ", "x".repeat(281), "<b>service</b>"])(
    "refuses invalid footer lines: %s",
    (value) => {
      const result = validateSiteSettings({
        ...DEFAULT_SITE_SETTINGS,
        footerStatementLine4: value,
      });
      expect(result.ok).toBe(false);
      expect(result.errors.join(" ")).toContain("footerStatementLine4");
      expect(
        validateSettingsDraft({ ...DEFAULT_SITE_SETTINGS, footerStatementLine4: value }),
      ).toHaveProperty("footerStatementLine4");
    },
  );
  it("names the footer line in history", () => {
    expect(
      describeSettingsChange(DEFAULT_SITE_SETTINGS, {
        ...DEFAULT_SITE_SETTINGS,
        footerStatementLine4: "service.",
      }),
    ).toContain("Footer statement line 4");
  });

  it("keeps Hero first so a hero-less database seed still submits", async () => {
    const { normalizeSections } = await import("@/domain/site-settings");
    const { validHomepageSectionOrder } = await import(
      "@/components/admin/settings/settings-helpers"
    );
    // supabase/seed.sql and core.sql's column default both write no "hero".
    const fromSeededDatabase = normalizeSections(["projects", "funds", "documents", "officers"]);
    expect(fromSeededDatabase[0]).toBe("hero");
    expect(validHomepageSectionOrder(fromSeededDatabase)).toBe(true);
    expect(fromSeededDatabase).toHaveLength(5);
    expect(normalizeSections(["hero", "projects"])).toEqual(["hero", "projects"]);
    expect(normalizeSections(["hero", "nope"])).toEqual(DEFAULT_SITE_SETTINGS.sections);
  });

  it("names a snake_case audit payload the way a public deployment stores it", () => {
    // The Recent changes list is handed the raw audit JSON, so a Supabase
    // deployment compares snake_case columns, not the reader's camelCase row.
    const before = {
      council_id: "fte-ssc",
      hero_headline: DEFAULT_SITE_SETTINGS.heroHeadline,
      footer_statement_line4: DEFAULT_SITE_SETTINGS.footerStatementLine4,
      show_announcements: true,
      show_events: true,
      announcement_count: 3,
    };
    const after = {
      ...before,
      hero_headline: "Governed together.",
      footer_statement_line4: "service.",
    };
    const changes = describeSettingsChange(before, after);
    expect(changes).toContain("Big headline");
    expect(changes).toContain("Footer statement line 4");
  });
  it("saves with the loaded version, updates public data and records the audit", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const original = await store.getSiteSettings();
    expect(original.version).toBeTruthy();
    const saved = await store.saveSiteSettings(
      { ...original, footerStatementLine4: "service." },
      ctx,
    );
    expect(saved.ok).toBe(true);
    const current = await store.getSiteSettings();
    expect(current.footerStatementLine4).toBe("service.");
    expect(current.version).not.toBe(original.version);
    expect((await store.listAudit(1))[0]).toMatchObject({
      entityType: "site_settings",
      before: { footerStatementLine4: "leadership." },
      after: { footerStatementLine4: "service." },
    });
    expect(
      await store.saveSiteSettings({ ...original, footerStatementLine4: "stale." }, ctx),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await store.getSiteSettings()).toEqual(current);
    expect(await store.listAudit(10)).toHaveLength(1);
  });
  // Owner decision 2026-10-04: every settings write requires its rendered version.
  it("refuses the version-less raw PUT route without writing or auditing", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const result = await store.saveSiteSettings(
      { ...DEFAULT_SITE_SETTINGS, footerStatementLine4: "service." },
      ctx,
    );
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await store.getSiteSettings()).toMatchObject({ footerStatementLine4: "leadership." });
    expect(await store.listAudit(1)).toEqual([]);
  });
  it("live writes predicate on the loaded version and reject zero returned rows", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "synthetic-test-key");
    const version = "2026-10-03T00:00:00.000Z";
    expect(await store.saveSiteSettings({ ...DEFAULT_SITE_SETTINGS, version }, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(new URL(String(url)).searchParams.get("updated_at")).toBe(`eq.${version}`);
    expect(init?.method).toBe("PATCH");
  });
});
