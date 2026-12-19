import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListsSection } from "@/components/admin/settings/lists-section";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
vi.mock("server-only", () => ({}));
import { SandboxAdminStore, __resetEntityVersionsForTests } from "@/server/admin/sandbox-store";
import {
  DEFAULT_SITE_SETTINGS,
  optionLabel,
  optionValues,
  parseSiteSettings,
  validateOptionLists,
  siteSettingsToRow,
} from "@/domain/site-settings";

const ctx = { actor: "lists-test", requestId: "lists-test" };
let store: SandboxAdminStore;
beforeEach(() => {
  delete (globalThis as { __fteAdminSandbox?: unknown }).__fteAdminSandbox;
  __resetEntityVersionsForTests();
  store = new SandboxAdminStore();
});
describe("managed option lists", () => {
  it("preserves custom options from a three-list row and fills only payable categories", () => {
    const { payableCategories, ...legacy } = structuredClone(DEFAULT_SITE_SETTINGS.optionLists!);
    legacy.financeCategories[0]!.label = "Classroom facilities";
    const parsed = parseSiteSettings({ option_lists: legacy });
    expect(parsed.optionLists).toEqual({ ...legacy, payableCategories });
    expect(parsed.optionListsAvailable).toBeUndefined();
    expect(validateOptionLists(legacy)).toEqual(["optionLists must contain the four lists."]);
    expect(validateOptionLists(parsed.optionLists)).toEqual([]);
  });

  it("counts payables by stable category and requires archive for a used category", async () => {
    expect((await store.getOptionListUsage()).payableCategories.Apparel).toBe(2);
    const settings = await store.getSiteSettings();
    const payableCategories = settings.optionLists!.payableCategories;
    settings.optionLists!.payableCategories = payableCategories.filter(
      ({ value }) => value !== "Apparel",
    );
    expect(await store.saveSiteSettings(settings, ctx)).toMatchObject({
      ok: false,
      error: { fieldErrors: { optionLists: "Archive used options instead of removing them." } },
    });
    settings.optionLists!.payableCategories = payableCategories.map((option) =>
      option.value === "Apparel" ? { ...option, archived: true } : option,
    );
    expect(await store.saveSiteSettings(settings, ctx)).toMatchObject({ ok: true });
  });

  it("counts live payable category values from the payment config JSON projection", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      const isPayables = url.pathname.endsWith("/council_payables");
      if (isPayables) {
        expect(url.searchParams.get("select")).toBe("category:config->>category");
        expect(url.searchParams.get("council_id")).toBeNull();
      }
      return Response.json(isPayables ? [{ category: "Apparel" }, { category: "Apparel" }] : []);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const live = new SupabaseAdminStore("https://example.invalid", "fixture-only-key");
      expect((await live.getOptionListUsage()).payableCategories).toEqual({ Apparel: 2 });
      expect(fetchMock).toHaveBeenCalledTimes(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("round-trips a changed privacy default in the sandbox and preserves it on a legacy write", async () => {
    const settings = await store.getSiteSettings();
    const notice = { recipients: "Council officers." };
    expect(
      await store.saveSiteSettings({ ...settings, attendancePrivacyNotice: notice }, ctx),
    ).toMatchObject({ ok: true });
    const { attendancePrivacyNotice: saved, ...legacySettings } = await store.getSiteSettings();
    expect(saved).toEqual(notice);
    expect(
      await store.saveSiteSettings({ ...legacySettings, tagline: "Updated tagline" }, ctx),
    ).toMatchObject({
      ok: true,
      data: { attendancePrivacyNotice: notice },
    });
  });

  it("Verifies a live saved jsonb list without relying on object key order", async () => {
    const row = siteSettingsToRow(DEFAULT_SITE_SETTINGS);
    const reorder = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reorder)
        : value !== null && typeof value === "object"
          ? Object.fromEntries(
              Object.entries(value)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([key, item]) => [key, reorder(item)]),
            )
          : value;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ ...row, updated_at: "2026-10-01T00:00:00Z" }]), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { ...row, option_lists: reorder(row.option_lists), updated_at: "2026-10-01T00:00:01Z" },
          ]),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const live = new SupabaseAdminStore("https://example.invalid", "fixture-only-key");
      expect(
        await live.saveSiteSettings(
          { ...DEFAULT_SITE_SETTINGS, version: "2026-10-01T00:00:00Z" },
          ctx,
        ),
      ).toMatchObject({ ok: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("round-trips a changed privacy default in the Supabase CAS write despite JSONB key order", async () => {
    const row = siteSettingsToRow(DEFAULT_SITE_SETTINGS);
    const version = "2026-10-01T00:00:00Z";
    const updatedVersion = "2026-10-01T00:00:01Z";
    const notice = { contact: "Council office.", recipients: "Council officers." };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ ...row, updated_at: version }]))
      .mockResolvedValueOnce(
        Response.json([
          {
            ...row,
            attendance_privacy_notice: Object.fromEntries(Object.entries(notice).reverse()),
            updated_at: updatedVersion,
          },
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const live = new SupabaseAdminStore("https://example.invalid", "fixture-only-key");
      expect(
        await live.saveSiteSettings(
          { ...DEFAULT_SITE_SETTINGS, version, attendancePrivacyNotice: notice },
          ctx,
        ),
      ).toMatchObject({
        ok: true,
        data: { attendancePrivacyNotice: notice, version: updatedVersion },
      });
      const [url, init] = fetchMock.mock.calls[1]!;
      expect(new URL(String(url)).searchParams.get("updated_at")).toBe(`eq.${version}`);
      expect(JSON.parse(String(init?.body)).attendance_privacy_notice).toEqual(notice);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("Uses managed document and meeting choices, retaining archived values only for their existing record", async () => {
    let settings = await store.getSiteSettings();
    settings.optionLists!.documentTypes.push({
      value: "Resolution",
      label: "Resolution",
      archived: false,
    });
    settings.optionLists!.meetingTypes.push({
      value: "Workshop",
      label: "Workshop",
      archived: false,
    });
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(true);
    const record = await store.createRecord(
      { title: "Council resolution", type: "Resolution", docDate: "2026-01-01" },
      ctx,
    );
    const meeting = await store.createMeeting(
      {
        title: "Council workshop",
        meetingType: "Workshop",
        date: "2026-01-01",
        timeLabel: "",
        location: "",
      },
      ctx,
    );
    expect(record.ok).toBe(true);
    expect(meeting.ok).toBe(true);
    settings = await store.getSiteSettings();
    settings.optionLists!.documentTypes.find((option) => option.value === "Resolution")!.archived =
      true;
    settings.optionLists!.meetingTypes.find((option) => option.value === "Workshop")!.archived =
      true;
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(true);
    if (!record.ok || !meeting.ok) throw new Error("Fixture entries were not created");
    expect(
      (
        await store.updateRecord(
          record.data.id,
          { type: "Resolution" },
          { ...ctx, expectedUpdatedAt: record.data.updatedAt },
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await store.updateMeeting(
          meeting.data.id,
          { meetingType: "Workshop" },
          { ...ctx, expectedUpdatedAt: meeting.data.updatedAt },
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await store.createRecord(
          { title: "Another resolution", type: "Resolution", docDate: "2026-01-01" },
          ctx,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await store.createMeeting(
          {
            title: "Another workshop",
            meetingType: "Workshop",
            date: "2026-01-01",
            timeLabel: "",
            location: "",
          },
          ctx,
        )
      ).ok,
    ).toBe(false);
  });
  it("Explains an unavailable column in one line without rendering editable lists", () => {
    const html = renderToStaticMarkup(
      createElement(ListsSection, {
        value: DEFAULT_SITE_SETTINGS.optionLists!,
        available: false,
        saved: true,
        onChange: () => {},
      }),
    );
    expect(html).toContain("Lists are unavailable until the settings update is applied.");
    expect(html).not.toContain('name="optionLists"');
    expect(html).not.toContain("Add to finance categories");
  });
  it("Before migration, an unrelated settings write excludes the absent column and verifies the saved row", async () => {
    const { option_lists: omitted, ...row } = siteSettingsToRow(DEFAULT_SITE_SETTINGS);
    expect(omitted).toBeDefined();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ ...row, updated_at: "2026-10-01T00:00:00Z" }]), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { ...row, tagline: "Updated tagline", updated_at: "2026-10-01T00:00:01Z" },
          ]),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const live = new SupabaseAdminStore("https://example.invalid", "fixture-only-key");
      const result = await live.saveSiteSettings(
        { ...DEFAULT_SITE_SETTINGS, tagline: "Updated tagline", version: "2026-10-01T00:00:00Z" },
        ctx,
      );
      expect(result).toMatchObject({
        ok: true,
        data: { optionListsAvailable: false, tagline: "Updated tagline" },
      });
      const body = JSON.parse(fetchMock.mock.calls[1]![1]!.body as string);
      expect(body).not.toHaveProperty("option_lists");
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("Given Lists, when a finance category is added and saved, then a new expense accepts it", async () => {
    const settings = await store.getSiteSettings();
    settings.optionLists!.financeCategories.push({
      value: "Scholarships",
      label: "Scholarships",
      archived: false,
    });
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(true);
    expect(
      (
        await store.createExpense(
          {
            receipt: "OR-2026-991",
            description: "Student scholarship",
            category: "Scholarships",
            transactedOn: "2026-01-01",
            amountCents: 500,
          },
          ctx,
        )
      ).ok,
    ).toBe(true);
  });
  it.each([" student support ", ""])(
    "Given Lists, duplicate or empty label %s is rejected",
    (label) => {
      const lists = structuredClone(DEFAULT_SITE_SETTINGS.optionLists!);
      lists.financeCategories.push({ value: label.trim(), label, archived: false });
      expect(validateOptionLists(lists).length).toBeGreaterThan(0);
    },
  );
  it("When Training is renamed, its stored values and record count stay unchanged", async () => {
    const before = (await store.listExpenses()).filter((row) => row.category === "Training");
    const settings = await store.getSiteSettings();
    settings.optionLists!.financeCategories.find((option) => option.value === "Training")!.label =
      "Trainings & workshops";
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(true);
    const after = (await store.listExpenses()).filter((row) => row.category === "Training");
    expect(after).toEqual(before);
    expect(after.length).toBeGreaterThan(0);
    expect(
      optionLabel(await store.getSiteSettings(), "financeCategories", after[0]!.category),
    ).toBe("Trainings & workshops");
  });
  it("When a used option is archived, new expenses reject it and an existing expense saves unchanged", async () => {
    const expense = (await store.listExpenses()).find((row) => row.category === "Operations")!;
    const settings = await store.getSiteSettings();
    settings.optionLists!.financeCategories.find(
      (option) => option.value === "Operations",
    )!.archived = true;
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(true);
    expect(optionValues(settings, "financeCategories")).not.toContain("Operations");
    expect(optionValues(settings, "financeCategories", expense.category)).toContain("Operations");
    expect(
      (
        await store.createExpense(
          {
            receipt: "OR-2026-992",
            description: "New operations expense",
            category: "Operations",
            transactedOn: "2026-01-01",
            amountCents: 500,
          },
          ctx,
        )
      ).ok,
    ).toBe(false);
    // Fixture published records use the correction path.
    const admin = await store.getAdminSettings();
    await store.saveAdminSettings({ ...admin, allowCorrections: true }, ctx);
    expect(
      (
        await store.correctEntity(
          "expense",
          expense.receipt,
          { category: "Operations" },
          { ...ctx, reason: "Keep existing category", expectedUpdatedAt: expense.updatedAt },
        )
      ).ok,
    ).toBe(true);
  });
  it("When an unused option is removed it disappears, while removing a used option is refused", async () => {
    let settings = await store.getSiteSettings();
    settings.optionLists!.financeCategories.push({
      value: "Scholarships",
      label: "Scholarships",
      archived: false,
    });
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(true);
    settings = await store.getSiteSettings();
    settings.optionLists!.financeCategories = settings.optionLists!.financeCategories.filter(
      (option) => option.value !== "Scholarships",
    );
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(true);
    expect(optionValues(await store.getSiteSettings(), "financeCategories")).not.toContain(
      "Scholarships",
    );
    settings = await store.getSiteSettings();
    settings.optionLists!.financeCategories = settings.optionLists!.financeCategories.filter(
      (option) => option.value !== "Operations",
    );
    expect((await store.saveSiteSettings(settings, ctx)).ok).toBe(false);
  });
  it("The last active option cannot be archived", () => {
    const lists = structuredClone(DEFAULT_SITE_SETTINGS.optionLists!);
    lists.meetingTypes.forEach((option) => {
      option.archived = true;
    });
    expect(validateOptionLists(lists).join(" ")).toContain("at least one active");
  });
  it("Given a missing column, forms and public reads use built-in lists and explain unavailability", () => {
    const settings = parseSiteSettings({});
    expect(settings.optionListsAvailable).toBe(false);
    expect(optionValues(settings, "financeCategories")).toEqual(
      optionValues(DEFAULT_SITE_SETTINGS, "financeCategories"),
    );
    expect(optionLabel(settings, "documentTypes", "Unknown legacy type")).toBe(
      "Unknown legacy type",
    );
  });
  it("Given concurrent edits, the second save returns the existing version conflict", async () => {
    const first = await store.getSiteSettings();
    const second = structuredClone(first);
    first.optionLists!.meetingTypes[0]!.label = "Regular sessions";
    expect((await store.saveSiteSettings(first, ctx)).ok).toBe(true);
    second.optionLists!.meetingTypes[0]!.label = "Other sessions";
    expect(await store.saveSiteSettings(second, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "This item changed. Reload and review before saving." },
    });
  });
  it("Given simultaneous saves, only one edit with the same version commits", async () => {
    const first = await store.getSiteSettings();
    const second = structuredClone(first);
    first.optionLists!.meetingTypes[0]!.label = "First session label";
    second.optionLists!.meetingTypes[0]!.label = "Second session label";
    const results = await Promise.all([
      store.saveSiteSettings(first, ctx),
      store.saveSiteSettings(second, ctx),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toMatchObject([{ error: { code: "conflict" } }]);
  });
});

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "expands existing and new Settings rows, preserving an existing label and protecting used payable options",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    const migration = (file: string) =>
      readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8");
    try {
      await db.exec(`
        create table public.site_settings(council_id text primary key);
        create table public.expenses(council_id text, category text);
        create table public.official_records(council_id text, type text);
        create table public.meetings(council_id text, meeting_type text);
        create table public.council_payables(config jsonb not null);
        insert into public.site_settings values ('fte-ssc');
        insert into public.council_payables values ('{"category":"Apparel"}');
      `);
      await db.exec(migration("20261016000201_site_settings_option_lists.sql"));
      await db.exec(`
        update public.site_settings
        set option_lists = jsonb_set(option_lists, '{financeCategories,0,label}', '"Classroom facilities"');
      `);
      await db.exec(migration("20261130000301_payable_categories_privacy_notice.sql"));
      await db.exec("insert into public.site_settings(council_id) values ('second')");
      const { rows } = await db.query(
        "select option_lists, attendance_privacy_notice from public.site_settings order by council_id",
      );
      const defaults = DEFAULT_SITE_SETTINGS.optionLists!;
      expect(rows).toEqual([
        {
          attendance_privacy_notice: DEFAULT_SITE_SETTINGS.attendancePrivacyNotice,
          option_lists: {
            ...defaults,
            financeCategories: [
              { ...defaults.financeCategories[0]!, label: "Classroom facilities" },
              ...defaults.financeCategories.slice(1),
            ],
          },
        },
        {
          attendance_privacy_notice: DEFAULT_SITE_SETTINGS.attendancePrivacyNotice,
          option_lists: defaults,
        },
      ]);
      await expect(
        db.exec(`
        update public.site_settings
        set option_lists = option_lists #- '{payableCategories,1}'
        where council_id = 'fte-ssc';
      `),
      ).rejects.toThrow("Archive used options instead of removing them");
      await db.exec(`
        update public.site_settings
        set option_lists = jsonb_set(option_lists, '{payableCategories,1,archived}', 'true')
        where council_id = 'fte-ssc';
      `);
      const { rows: archived } = await db.query(`
        select option_lists #>> '{payableCategories,1,archived}' as archived
        from public.site_settings where council_id = 'fte-ssc'
      `);
      expect(archived).toEqual([{ archived: "true" }]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
