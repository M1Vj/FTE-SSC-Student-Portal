import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => ({
  entries: new Map<string, { value: unknown; tags: string[] }>(),
  registered: new Map<string, { keys: string[]; revalidate: number; tags: string[] }>(),
  calls: vi.fn(),
  failNext: null as Error | null,
}));
const guardControl = vi.hoisted(() => ({
  nextResult: null as { ok: false; error: { code: string; message: string } } | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  notFound: vi.fn(),
}));
vi.mock("@/lib/auth/require-admin", () => ({
  hasAdminSession: async () => true,
}));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async (namespace: string) => {
    if (guardControl.nextResult) {
      const result = guardControl.nextResult;
      guardControl.nextResult = null;
      return result;
    }
    return {
      ok: true,
      mode: "live",
      data: { actor: "admin@example.test", requestId: `req-${namespace}` },
    };
  },
}));
vi.mock("@/server/admin/reader", () => ({
  adminReader: {
    getSiteSettings: async () => {
      const { getAdminStore } = await import("@/server/admin/get-store");
      return getAdminStore().getSiteSettings();
    },
  },
}));
vi.mock("next/cache", () => {
  const clearTag = (tag: string) => {
    for (const [key, entry] of cache.entries) {
      if (entry.tags.includes(tag)) cache.entries.delete(key);
    }
  };
  return {
    unstable_cache: (
      read: (...args: unknown[]) => Promise<unknown>,
      keys: string[],
      options: { revalidate: number; tags: string[] },
    ) => {
      const bucket = keys[1] ?? keys.join(":");
      cache.registered.set(bucket, {
        keys,
        revalidate: options.revalidate,
        tags: options.tags,
      });
      return async (...args: unknown[]) => {
        cache.calls(keys[1], ...args);
        if (cache.failNext) {
          const error = cache.failNext;
          cache.failNext = null;
          throw error;
        }
        const key = JSON.stringify([keys, args]);
        const hit = cache.entries.get(key);
        if (hit) return hit.value;
        const value = await read(...args);
        cache.entries.set(key, { value, tags: options.tags });
        return value;
      };
    },
    updateTag: vi.fn(clearTag),
    revalidateTag: vi.fn(clearTag),
    revalidatePath: vi.fn(),
  };
});

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { saveSiteSettingsAction } from "../app/(admin)/admin/settings/actions";
import { PUT as putSiteSettings } from "../app/api/admin/site-settings/route";
import { PublicMoney } from "@/components/public/public-money";
import {
  publicAmount,
  publicProject,
  publicProjectCard,
  publicPublication,
  type AmountMasking,
  type PublicAmount,
} from "@/domain/amount-masking";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  siteSettingsToRow,
  type SiteSettings,
} from "@/domain/site-settings";
import {
  getPublicBoardWithSettings,
  getSiteSettings,
  getSiteSettingsWithSource,
  publicBoardRepository,
} from "@/domain/supabase-board-repository";
import { logger } from "@/lib/logger";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { PUBLIC_CACHE_SECONDS } from "@/server/public/cache";
import { SITE_SETTINGS_TAG } from "@/server/public/cache-tags";

const SUPABASE_URL = "http://127.0.0.1:54321";
const ANON_KEY = "synthetic-mask19-anon";
const SERVICE_KEY = "synthetic-mask19-service";

const termRow = {
  id: "TERM-mask19-proof",
  council_id: "fte-ssc",
  slug: "mask19-proof",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-19",
  publication_status: "published",
  is_current: true,
  opening_cents: 12_000_000,
};

const fundRows = [
  {
    term_id: termRow.id,
    opening_cents: 12_000_000,
    inflow_cents: 1_500_000,
    committed_cents: 1_550_000,
    spent_override_cents: null,
    spent_note: null,
    published_spent_cents: 11_126_480,
  },
];

const expenseRows = [
  {
    receipt: "OR-MASK19-01",
    description: "Laboratory equipment",
    category: "Learning facilities",
    amount_cents: 11_126_480,
    status: "Published",
    transacted_on: "2026-09-01",
    posted_on: "2026-09-02",
    term_id: termRow.id,
    file_path: null,
  },
];

const projectRows = [
  {
    id: "P-mask19-page",
    council_id: "fte-ssc",
    slug: "mask19-story",
    name: "Mask19 story project",
    status: "Completed",
    summary: "Public story summary",
    details_public: true,
    card_meta_public: true,
    details: {
      sdgs: [4],
      owner: "Education Committee",
      timeline: "Sep–Dec 2026",
      budgetPlannedCents: 25_000_000,
      linkedReceipts: ["OR-MASK19-01"],
      budgetSpentCents: 11_126_480,
      documents: [{ id: "DOC-MASK19", label: "Public report" }],
    },
    card_budget_spent_cents: null,
  },
  {
    id: "P-mask19-card",
    council_id: "fte-ssc",
    slug: "mask19-card",
    name: "Mask19 card project",
    status: "Ongoing",
    summary: "Card-only summary",
    details_public: false,
    card_meta_public: true,
    details: {
      sdgs: [4],
      owner: "Finance Committee",
      timeline: "Oct–Dec 2026",
    },
    card_budget_spent_cents: 456_700,
  },
];

type SettingsResponder = () => Promise<Response> | Response;

function configureLive(settingsResponder: SettingsResponder) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("SUPABASE_ANON_KEY", ANON_KEY);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);

  let settingsCalls = 0;
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const table = new URL(String(input)).pathname.split("/rest/v1/")[1] ?? "";
    if (table === "site_settings") {
      settingsCalls += 1;
      return await settingsResponder();
    }
    if (table === "academic_terms") return Response.json([termRow]);
    if (table === "rpc/public_funds_snapshot") return Response.json(fundRows);
    if (table === "expenses") return Response.json(expenseRows);
    if (table === "rpc/public_project_details") return Response.json(projectRows);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetcher);
  return { fetcher, getSettingsCalls: () => settingsCalls };
}

function settingsResponse(overrides: Partial<typeof DEFAULT_SITE_SETTINGS>) {
  return Response.json([siteSettingsToRow({ ...DEFAULT_SITE_SETTINGS, ...overrides })]);
}

function assertAllHiddenMoney(amount: PublicAmount, expectedCents: number) {
  const expected = publicAmount(expectedCents, "all");
  expect(amount).toEqual(expected);
  expect(amount.masked).toBe(true);
  expect(amount).not.toHaveProperty("cents");
  expect(amount.text).not.toMatch(/\d/);
  expect(amount.accessible).toBe("Amount hidden");

  const [whole, fraction] = expected.text.split(".");
  const variants: readonly [boolean, string][] = [
    [false, `>${expected.text}</span>`],
    [true, `${whole}<span class="funds-money-cents">.${fraction}</span>`],
  ];
  for (const [splitCents, snippet] of variants) {
    const html = renderToStaticMarkup(createElement(PublicMoney, { amount, splitCents }));
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain(snippet);
    expect(html).toContain('<span class="sr-only">Amount hidden</span>');
    expect(html).not.toContain("starting with");
    expect(html).not.toContain("-figure amount");
    expect(html).not.toMatch(/\d/);
  }
}

describe("configured live site_settings amountMasking fail-closed policy", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    cache.entries.clear();
    cache.failNext = null;
    guardControl.nextResult = null;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("keeps all amounts hidden through all -> settings-only outage with available amount data -> restored all", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);

    let mode: "initial-all" | "outage-503" | "restored-all" = "initial-all";
    const { getSettingsCalls } = configureLive(() => {
      if (mode === "initial-all") {
        return settingsResponse({ boardTitle: "Live All-Hidden Board", amountMasking: "all" });
      }
      if (mode === "outage-503") {
        return Response.json(
          { code: "PGRST503", message: "site_settings offline" },
          { status: 503 },
        );
      }
      return settingsResponse({ boardTitle: "Restored All-Hidden Board", amountMasking: "all" });
    });

    // 1. Healthy configured live "all"
    const initial = await getPublicBoardWithSettings("mask19-proof");
    expect(initial.board.state).toBe("ready");
    if (initial.board.state !== "ready") throw new Error("Expected ready live board");
    expect(initial.settings.boardTitle).toBe("Live All-Hidden Board");
    expect(initial.settings.amountMasking).toBe("all");
    expect(getSettingsCalls()).toBe(1);

    // Warm cache reuse
    expect((await getSiteSettings()).amountMasking).toBe("all");
    expect(getSettingsCalls()).toBe(1);

    // 2. Settings-only outage while financial data remains available (safety ceiling expiry)
    mode = "outage-503";
    now += PUBLIC_CACHE_SECONDS * 1000;
    const duringOutage = await getPublicBoardWithSettings("mask19-proof");
    expect(duringOutage.board.state).toBe("ready");
    if (duringOutage.board.state !== "ready") throw new Error("Expected ready live board");
    expect(duringOutage.board.publication.funds.openingCents).toBe(12_000_000);
    expect(duringOutage.board.publication.expenses[0]?.amountCents).toBe(11_126_480);
    expect(duringOutage.settings.amountMasking).toBe("all");
    expect(getSettingsCalls()).toBe(2);

    const projected = publicPublication(
      duringOutage.board.publication,
      duringOutage.settings.amountMasking,
    );
    const cardProject = duringOutage.board.publication.projects.find(
      (project) => project.id === "P-mask19-card",
    )!;
    const serializedCard = publicProjectCard(cardProject, duringOutage.settings.amountMasking);
    const storyProject = duringOutage.board.publication.projects.find(
      (project) => project.id === "P-mask19-page",
    )!;
    const serializedStory = publicProject(storyProject, duringOutage.settings.amountMasking);

    for (const [amount, expectedCents] of [
      [projected.funds.openingCents!, 12_000_000],
      [projected.funds.inflowCents!, 1_500_000],
      [projected.funds.outflowCents!, 11_126_480],
      [projected.funds.committedCents!, 1_550_000],
      [projected.funds.availableCents!, 823_520],
      [projected.expenses[0]!.amountCents, 11_126_480],
      [projected.finance.total, 11_126_480],
      [projected.finance.sourcePool!, 13_500_000],
      [projected.finance.categories[0]!.amountCents, 11_126_480],
      [serializedCard.details!.budgetSpentCents!, 456_700],
      [serializedStory.details!.budgetPlannedCents, 25_000_000],
      [serializedStory.details!.budgetSpentCents, 11_126_480],
      [serializedStory.details!.budgetVariance, 13_873_520],
    ] as const) {
      assertAllHiddenMoney(amount, expectedCents);
    }

    const serializedPublicProps = JSON.stringify({ projected, serializedCard, serializedStory });
    expect(serializedPublicProps).not.toMatch(
      /12000000|1500000|11126480|1550000|823520|13500000|25000000|456700|13873520/,
    );
    expect(serializedPublicProps).not.toMatch(/₱\d|starting with|-figure amount/);
    expect(warning).toHaveBeenCalledWith("site_settings_fallback", {
      councilId: "fte-ssc",
      reason: "supabase_error",
    });

    // Warm board + cold site-settings outage stays uncached and fails closed
    for (const [key, entry] of cache.entries) {
      if (entry.tags.includes(SITE_SETTINGS_TAG)) cache.entries.delete(key);
    }
    const warmBoardOutage = await getPublicBoardWithSettings("mask19-proof");
    expect(warmBoardOutage.board.state).toBe("ready");
    expect(warmBoardOutage.settings.amountMasking).toBe("all");
    const coldOutage = await getSiteSettingsWithSource();
    expect(coldOutage.source).toBe("fixture");
    expect(coldOutage.settings.amountMasking).toBe("all");
    expect([...cache.entries.keys()].some((key) => key.includes("site-settings"))).toBe(false);

    // 3. Restored "all" recovers immediately without waiting for TTL
    mode = "restored-all";
    const restored = await getPublicBoardWithSettings("mask19-proof");
    expect(restored.board.state).toBe("ready");
    expect(restored.settings.boardTitle).toBe("Restored All-Hidden Board");
    expect(restored.settings.amountMasking).toBe("all");
    const callsAfterRestore = getSettingsCalls();
    expect((await getSiteSettings()).boardTitle).toBe("Restored All-Hidden Board");
    expect(getSettingsCalls()).toBe(callsAfterRestore);
  });

  it("fails closed to all on network error, missing row, invalid row, invalid/missing policy, and cache loader failure", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const invalidPolicyRows = [
      { council_id: "fte-ssc", board_title: "Corrupt Policy Board", amount_masking: "bogus" },
      { council_id: "fte-ssc", board_title: "Null Policy Board", amount_masking: null },
      { council_id: "fte-ssc", board_title: "Empty Policy Board", amount_masking: "" },
      { council_id: "fte-ssc", board_title: "Missing Policy Board" },
    ];
    const failClosedCases: readonly {
      respond: SettingsResponder;
      reason: string;
      boardTitle?: string;
    }[] = [
      { respond: () => Promise.reject(new Error("ECONNRESET")), reason: "supabase_error" },
      { respond: () => Response.json([]), reason: "missing_row" },
      { respond: () => Response.json({ unexpected: true }), reason: "missing_row" },
      { respond: () => Response.json([null]), reason: "invalid_row" },
      { respond: () => Response.json(["bad"]), reason: "invalid_row" },
      { respond: () => Response.json([[]]), reason: "invalid_row" },
      ...invalidPolicyRows.map((row) => ({
        respond: () => Response.json([row]),
        reason: "invalid_amount_masking",
        boardTitle: row.board_title,
      })),
    ];

    for (const { respond, reason, boardTitle } of failClosedCases) {
      warning.mockClear();
      configureLive(respond);
      const direct = await getSiteSettingsWithSource();
      expect(direct.source).toBe("fixture");
      expect(direct.settings.amountMasking).toBe("all");
      const read = await getSiteSettings();
      expect(read.amountMasking).toBe("all");
      if (boardTitle) {
        expect(direct.settings.boardTitle).toBe(boardTitle);
        expect(read.boardTitle).toBe(boardTitle);
      }
      expect(warning).toHaveBeenCalledWith("site_settings_fallback", {
        councilId: "fte-ssc",
        reason,
      });
      expect(cache.entries.size).toBe(0);
    }

    // Cache loader failure (unstable_cache itself rejects)
    configureLive(() => settingsResponse({ amountMasking: "off" }));
    cache.failNext = new Error("Incremental cache unavailable");
    expect((await getSiteSettings()).amountMasking).toBe("all");

    // Corrupted cached entries fail closed even if returned by the cache layer
    const activeRegistration = [...cache.registered.values()].find((entry) =>
      entry.tags.includes(SITE_SETTINGS_TAG),
    );
    expect(activeRegistration).toBeTruthy();
    const activeCacheKey = JSON.stringify([activeRegistration!.keys, [SUPABASE_URL, "fte-ssc"]]);
    for (const badCached of [
      {
        settings: { ...DEFAULT_SITE_SETTINGS, amountMasking: "bogus" },
        source: "supabase",
      },
      {
        settings: { ...DEFAULT_SITE_SETTINGS, councilId: "other-council", amountMasking: "off" },
        source: "supabase",
      },
      {
        settings: { ...DEFAULT_SITE_SETTINGS, amountMasking: "leading" },
        source: "fixture",
      },
    ]) {
      cache.entries.set(activeCacheKey, {
        value: { value: badCached, cachedAt: Date.now() },
        tags: [SITE_SETTINGS_TAG],
      });
      expect((await getSiteSettings()).amountMasking).toBe("all");
    }
  });

  it("rejects live REST rows with camelCase-only amountMasking or mismatched council_id and recovers on a healthy row", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const liveRequests: string[] = [];

    let phase: "camel-only" | "wrong-council" | "missing-council" | "healthy-off" = "camel-only";
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("SUPABASE_ANON_KEY", ANON_KEY);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/rest/v1/")[1] ?? "";
        if (table === "site_settings") {
          liveRequests.push(`${url.pathname}${url.search}`);
          if (phase === "camel-only") {
            return Response.json([
              {
                council_id: "fte-ssc",
                board_title: "CamelCase Only Row",
                amountMasking: "off",
              },
            ]);
          }
          if (phase === "wrong-council") {
            return Response.json([
              {
                council_id: "other-council",
                board_title: "Foreign Council Board",
                amount_masking: "off",
              },
            ]);
          }
          if (phase === "missing-council") {
            return Response.json([
              {
                board_title: "No Council Row",
                amount_masking: "off",
              },
            ]);
          }
          return settingsResponse({ boardTitle: "Healthy Off Board", amountMasking: "off" });
        }
        if (table === "academic_terms") return Response.json([termRow]);
        if (table === "rpc/public_funds_snapshot") return Response.json(fundRows);
        if (table === "expenses") return Response.json(expenseRows);
        if (table === "rpc/public_project_details") return Response.json(projectRows);
        return Response.json([]);
      }),
    );

    // 1. Missing snake_case amount_masking with camelCase amountMasking: "off" -> fail closed & uncached
    const camelDirect = await getSiteSettingsWithSource("fte-ssc");
    expect(camelDirect.source).toBe("fixture");
    expect(camelDirect.settings.amountMasking).toBe("all");
    const camelBoard = await getPublicBoardWithSettings("mask19-proof", "fte-ssc");
    expect(camelBoard.board.state).toBe("ready");
    if (camelBoard.board.state !== "ready") throw new Error("Expected ready live board");
    expect(camelBoard.settings.amountMasking).toBe("all");
    assertAllHiddenMoney(
      publicPublication(camelBoard.board.publication, camelBoard.settings.amountMasking)
        .expenses[0]!.amountCents,
      11_126_480,
    );
    expect(warning).toHaveBeenCalledWith("site_settings_fallback", {
      councilId: "fte-ssc",
      reason: "invalid_amount_masking",
    });
    expect([...cache.entries.keys()].some((key) => key.includes("site-settings"))).toBe(false);

    // 2. Wrong council_id with amount_masking: "off" -> fail closed & uncached (and ignore foreign title)
    warning.mockClear();
    phase = "wrong-council";
    const wrongCouncilDirect = await getSiteSettingsWithSource("fte-ssc");
    expect(wrongCouncilDirect.source).toBe("fixture");
    expect(wrongCouncilDirect.settings.councilId).toBe("fte-ssc");
    expect(wrongCouncilDirect.settings.boardTitle).toBe(DEFAULT_SITE_SETTINGS.boardTitle);
    expect(wrongCouncilDirect.settings.amountMasking).toBe("all");
    const wrongCouncilBoard = await getPublicBoardWithSettings("mask19-proof", "fte-ssc");
    expect(wrongCouncilBoard.board.state).toBe("ready");
    if (wrongCouncilBoard.board.state !== "ready") throw new Error("Expected ready live board");
    expect(wrongCouncilBoard.settings.amountMasking).toBe("all");
    expect(wrongCouncilBoard.settings.boardTitle).toBe(DEFAULT_SITE_SETTINGS.boardTitle);
    assertAllHiddenMoney(
      publicPublication(
        wrongCouncilBoard.board.publication,
        wrongCouncilBoard.settings.amountMasking,
      ).expenses[0]!.amountCents,
      11_126_480,
    );
    expect(warning).toHaveBeenCalledWith("site_settings_fallback", {
      councilId: "fte-ssc",
      reason: "mismatched_council_id",
    });
    expect([...cache.entries.keys()].some((key) => key.includes("site-settings"))).toBe(false);

    // 3. Missing council_id with amount_masking: "off" -> fail closed & uncached
    warning.mockClear();
    phase = "missing-council";
    const missingCouncilDirect = await getSiteSettingsWithSource("fte-ssc");
    expect(missingCouncilDirect.source).toBe("fixture");
    expect(missingCouncilDirect.settings.amountMasking).toBe("all");
    expect(missingCouncilDirect.settings.boardTitle).toBe(DEFAULT_SITE_SETTINGS.boardTitle);
    expect(warning).toHaveBeenCalledWith("site_settings_fallback", {
      councilId: "fte-ssc",
      reason: "mismatched_council_id",
    });
    expect([...cache.entries.keys()].some((key) => key.includes("site-settings"))).toBe(false);

    // 4. Healthy live REST response with matching council_id and amount_masking: "off" -> recovers immediately
    phase = "healthy-off";
    const healthyDirect = await getSiteSettingsWithSource("fte-ssc");
    expect(healthyDirect.source).toBe("supabase");
    expect(healthyDirect.settings.councilId).toBe("fte-ssc");
    expect(healthyDirect.settings.amountMasking).toBe("off");
    const healthyBoard = await getPublicBoardWithSettings("mask19-proof", "fte-ssc");
    expect(healthyBoard.board.state).toBe("ready");
    if (healthyBoard.board.state !== "ready") throw new Error("Expected ready live board");
    expect(healthyBoard.settings.boardTitle).toBe("Healthy Off Board");
    expect(healthyBoard.settings.amountMasking).toBe("off");
    const projectedHealthy = publicPublication(
      healthyBoard.board.publication,
      healthyBoard.settings.amountMasking,
    );
    expect(projectedHealthy.expenses[0]!.amountCents).toEqual({
      text: "₱111,264.80",
      accessible: "₱111,264.80",
      masked: false,
      cents: 11_126_480,
    });
    expect(liveRequests.every((req) => req.includes("council_id=eq.fte-ssc"))).toBe(true);

    // Fixture/domain camelCase parsing remains intact outside live REST reads
    expect(parseSiteSettings({ amountMasking: "off" }).amountMasking).toBe("off");
  });

  it("isolates public site-settings cache key from prior releases while retaining SITE_SETTINGS_TAG invalidation", async () => {
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    const now = 2_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);

    // Pre-seed legacy release cache entry ("site-settings") with default "leading"
    const legacyCacheKey = JSON.stringify([
      ["public-read-v1", "site-settings"],
      [SUPABASE_URL, "fte-ssc"],
    ]);
    cache.entries.set(legacyCacheKey, {
      value: {
        value: {
          settings: { ...DEFAULT_SITE_SETTINGS, amountMasking: "leading" },
          source: "supabase",
        },
        cachedAt: now,
      },
      tags: [SITE_SETTINGS_TAG],
    });

    // Outage must NOT be masked by the legacy "site-settings" cache entry
    let phase: "outage" | "healthy-all" | "healthy-off" = "outage";
    const { getSettingsCalls } = configureLive(() => {
      if (phase === "outage") {
        return Response.json({ message: "settings outage" }, { status: 503 });
      }
      return settingsResponse({ amountMasking: phase === "healthy-all" ? "all" : "off" });
    });

    expect((await getSiteSettings()).amountMasking).toBe("all");
    expect(getSettingsCalls()).toBe(1);

    // Healthy read populates an isolated cache key tagged with SITE_SETTINGS_TAG
    phase = "healthy-all";
    expect((await getSiteSettings()).amountMasking).toBe("all");
    expect(getSettingsCalls()).toBe(2);
    expect((await getSiteSettings()).amountMasking).toBe("all");
    expect(getSettingsCalls()).toBe(2);

    const newKey = [...cache.entries.keys()].find((key) => key !== legacyCacheKey);
    expect(newKey).toBeTruthy();
    expect(newKey).toContain('"site-settings-v2"');
    expect(newKey).not.toContain('"site-settings"]');
    expect(cache.entries.get(newKey!)?.tags).toEqual([SITE_SETTINGS_TAG]);

    // Admin settings invalidation (both action and route) clears the isolated key via retained tag
    phase = "healthy-off";
    revalidateAfterAdminChange("settings");
    expect(updateTag).toHaveBeenCalledWith(SITE_SETTINGS_TAG);
    expect((await getSiteSettings()).amountMasking).toBe("off");
    expect(getSettingsCalls()).toBe(3);

    phase = "healthy-all";
    revalidateAfterAdminChange("settings", "route");
    expect(revalidateTag).toHaveBeenCalledWith(SITE_SETTINGS_TAG, { expire: 0 });
    expect((await getSiteSettings()).amountMasking).toBe("all");
    expect(getSettingsCalls()).toBe(4);
  });

  it("preserves healthy configured modes including explicit off, unconfigured fixtures, sandbox, and admin semantics", async () => {
    // 1. Positive controls: all four legitimate healthy live modes
    for (const mode of ["off", "leading", "thousands", "all"] as const) {
      cache.entries.clear();
      configureLive(() => settingsResponse({ boardTitle: `Healthy ${mode}`, amountMasking: mode }));
      const withSource = await getSiteSettingsWithSource();
      expect(withSource.source).toBe("supabase");
      expect(withSource.settings.amountMasking).toBe(mode);
      expect(withSource.settings.boardTitle).toBe(`Healthy ${mode}`);

      const { board, settings } = await getPublicBoardWithSettings("mask19-proof");
      expect(board.state).toBe("ready");
      if (board.state !== "ready") throw new Error("Expected ready board");
      expect(settings.amountMasking).toBe(mode);

      if (mode === "off") {
        const projected = publicPublication(board.publication, settings.amountMasking);
        expect(projected.expenses[0]!.amountCents).toEqual({
          text: "₱111,264.80",
          accessible: "₱111,264.80",
          masked: false,
          cents: 11_126_480,
        });
        const html = renderToStaticMarkup(
          createElement(PublicMoney, { amount: projected.expenses[0]!.amountCents }),
        );
        expect(html).toContain("₱111,264.80");
        expect(html).not.toContain('aria-hidden="true"');
        expect(html).not.toContain("sr-only");
      }
    }

    // 2. Unconfigured fixture & development sandbox controls
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    cache.entries.clear();
    const unconfiguredFetch = vi.fn<typeof fetch>(() => {
      throw new Error("Unconfigured mode must not fetch");
    });
    vi.stubGlobal("fetch", unconfiguredFetch);
    vi.stubEnv("NODE_ENV", "development");
    for (const key of [
      "SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_URL",
      "SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]) {
      vi.stubEnv(key, "");
    }

    const fixtureWithSource = await getSiteSettingsWithSource();
    expect(fixtureWithSource.source).toBe("fixture");
    expect(fixtureWithSource.settings.amountMasking).toBe("leading");
    expect((await getSiteSettings()).amountMasking).toBe("leading");
    const sandboxResult = await getPublicBoardWithSettings();
    expect(sandboxResult.board.state).toBe("ready");
    expect(sandboxResult.settings.amountMasking).toBe("leading");
    expect((await publicBoardRepository.getPublicBoard()).state).toBe("ready");
    expect((await new SandboxAdminStore().getSiteSettings()).amountMasking).toBe("leading");
    expect(unconfiguredFetch).not.toHaveBeenCalled();
    expect(cache.entries.size).toBe(0);

    // 3. Admin/parser defaults remain untouched
    expect(parseSiteSettings({}).amountMasking).toBe("leading");
    expect(parseSiteSettings({ amount_masking: "bogus" }).amountMasking).toBe("leading");
  });

  function settingsForm(
    settings: SiteSettings,
    overrides: Partial<Omit<SiteSettings, "sections"> & { sections: readonly string[] }> = {},
  ) {
    const merged = { ...settings, ...overrides };
    const form = new FormData();
    for (const key of [
      "boardTitle",
      "tagline",
      "footerQuote",
      "footerStatementLine1",
      "footerStatementLine2",
      "footerStatementLine3",
      "footerStatementLine4",
      "heroHeadline",
      "heroCopy",
      "announcementTitle",
      "announcementBody",
      "projectsTitle",
      "projectsSubtitle",
      "fundsTitle",
      "fundsSubtitle",
      "documentsTitle",
      "documentsSubtitle",
      "officersTitle",
      "officersSubtitle",
      "eventsTitle",
      "eventsSubtitle",
      "footerOrganization",
      "footerAddress",
      "amountMasking",
    ] as const) {
      form.set(key, String(merged[key] ?? ""));
    }
    form.set("showAnnouncements", String(merged.showAnnouncements));
    form.set("showEvents", String(merged.showEvents));
    form.set("showPayments", String(merged.showPayments));
    form.set("showAttendance", String(merged.showAttendance));
    form.set("sections", JSON.stringify(merged.sections));
    form.set("resetAll", "false");
    form.set("version", merged.version ?? "");
    return form;
  }

  it.each([
    ["action", "disconnect"],
    ["action", "unreadable"],
    ["action", "gateway_504"],
    ["route", "disconnect"],
    ["route", "unreadable"],
    ["route", "gateway_504"],
  ] as const)(
    "invalidates warm off settings and rendered routes when %s PATCH commits all then fails (%s)",
    async (entrypoint, faultMode) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("SUPABASE_URL", SUPABASE_URL);
      vi.stubEnv("SUPABASE_ANON_KEY", ANON_KEY);
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);

      let dbVersion = "2026-12-12T00:00:00.000Z";
      let dbSettings: SiteSettings = {
        ...DEFAULT_SITE_SETTINGS,
        amountMasking: "off",
        version: dbVersion,
      };
      let patchCount = 0;
      let patchFault: "disconnect" | "unreadable" | "gateway_504" | null = faultMode;

      const fetcher = vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/rest/v1/")[1] ?? "";
        const method = (init?.method ?? "GET").toUpperCase();
        if (table === "site_settings" && method === "GET") {
          return Response.json([{ ...siteSettingsToRow(dbSettings), updated_at: dbVersion }]);
        }
        if (table === "site_settings" && method === "PATCH") {
          patchCount += 1;
          const expected = url.searchParams.get("updated_at")?.replace(/^eq\./, "") ?? "";
          if (expected !== dbVersion) return Response.json([], { status: 200 });
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            amount_masking?: AmountMasking;
          };
          dbVersion = `2026-12-12T00:00:0${patchCount}.000Z`;
          dbSettings = {
            ...dbSettings,
            amountMasking: body.amount_masking ?? dbSettings.amountMasking,
            version: dbVersion,
          };
          if (patchFault === "disconnect") throw new Error("ECONNRESET after commit");
          if (patchFault === "unreadable") {
            return new Response('[{"council_id":"fte-ssc","amount_masking":"all"', {
              status: 200,
              headers: { "content-type": "application/json" },
            });
          }
          if (patchFault === "gateway_504") {
            return new Response("gateway timeout", { status: 504 });
          }
          return Response.json([{ ...siteSettingsToRow(dbSettings), updated_at: dbVersion }]);
        }
        if (table === "academic_terms") return Response.json([termRow]);
        if (table === "rpc/public_funds_snapshot") return Response.json(fundRows);
        if (table === "expenses") return Response.json(expenseRows);
        if (table === "rpc/public_project_details") return Response.json(projectRows);
        return Response.json([]);
      });
      vi.stubGlobal("fetch", fetcher);

      // 1. Warm cache under explicit "off"
      const warm = await getPublicBoardWithSettings("mask19-proof");
      expect(warm.board.state).toBe("ready");
      if (warm.board.state !== "ready") throw new Error("Expected ready board");
      expect(warm.settings.amountMasking).toBe("off");
      expect(
        publicPublication(warm.board.publication, warm.settings.amountMasking).expenses[0]!
          .amountCents.text,
      ).toBe("₱111,264.80");

      // 2. Commit "all", then lose or corrupt acknowledgement
      if (entrypoint === "action") {
        const result = await saveSiteSettingsAction(
          null,
          settingsForm(dbSettings, { amountMasking: "all", version: dbVersion }),
        );
        expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
        expect(updateTag).toHaveBeenCalledWith(SITE_SETTINGS_TAG);
      } else {
        const response = await putSiteSettings(
          new Request("http://localhost/api/admin/site-settings", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ...dbSettings, amountMasking: "all", version: dbVersion }),
          }),
        );
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "upstream_error" });
        expect(revalidateTag).toHaveBeenCalledWith(SITE_SETTINGS_TAG, { expire: 0 });
      }
      expect(patchCount).toBe(1);
      expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
      expect(revalidatePath).toHaveBeenCalledWith("/sitemap.xml");

      // 3. First subsequent public response hides every digit
      const afterFault = await getPublicBoardWithSettings("mask19-proof");
      expect(afterFault.board.state).toBe("ready");
      if (afterFault.board.state !== "ready") throw new Error("Expected ready board");
      expect(afterFault.settings.amountMasking).toBe("all");
      const maskedExpense = publicPublication(
        afterFault.board.publication,
        afterFault.settings.amountMasking,
      ).expenses[0]!.amountCents;
      assertAllHiddenMoney(maskedExpense, 11_126_480);

      // 4. Restored explicit "off" succeeds and reveals amounts again
      patchFault = null;
      if (entrypoint === "action") {
        const restored = await saveSiteSettingsAction(
          null,
          settingsForm(dbSettings, { amountMasking: "off", version: dbVersion }),
        );
        expect(restored.ok).toBe(true);
      } else {
        const restored = await putSiteSettings(
          new Request("http://localhost/api/admin/site-settings", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ...dbSettings, amountMasking: "off", version: dbVersion }),
          }),
        );
        expect(restored.status).toBe(200);
      }
      const afterRestore = await getPublicBoardWithSettings("mask19-proof");
      expect(afterRestore.board.state).toBe("ready");
      if (afterRestore.board.state !== "ready") throw new Error("Expected ready board");
      expect(afterRestore.settings.amountMasking).toBe("off");
      expect(
        publicPublication(afterRestore.board.publication, afterRestore.settings.amountMasking)
          .expenses[0]!.amountCents.text,
      ).toBe("₱111,264.80");
    },
  );

  it("keeps no-dispatch invalid inputs, guard failures, and CAS conflicts from invalidating settings cache", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("SUPABASE_ANON_KEY", ANON_KEY);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);

    const dbVersion = "2026-12-12T00:00:00.000Z";
    const dbSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      amountMasking: "off",
      version: dbVersion,
    };
    let patchCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/rest/v1/")[1] ?? "";
        const method = (init?.method ?? "GET").toUpperCase();
        if (table === "site_settings" && method === "GET") {
          return Response.json([{ ...siteSettingsToRow(dbSettings), updated_at: dbVersion }]);
        }
        if (table === "site_settings" && method === "PATCH") {
          patchCount += 1;
          return Response.json([], { status: 200 });
        }
        return Response.json([]);
      }),
    );

    expect((await getSiteSettings()).amountMasking).toBe("off");
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();

    // No-dispatch invalid inputs
    const invalidAction = await saveSiteSettingsAction(
      null,
      settingsForm(dbSettings, { sections: ["projects"] }),
    );
    expect(invalidAction).toMatchObject({ ok: false, error: { code: "invalid_input" } });

    const invalidRoute = await putSiteSettings(
      new Request("http://localhost/api/admin/site-settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...dbSettings, amountMasking: "bogus" }),
      }),
    );
    expect(invalidRoute.status).toBe(400);

    guardControl.nextResult = { ok: false, error: { code: "forbidden", message: "Forbidden" } };
    const blockedAction = await saveSiteSettingsAction(null, settingsForm(dbSettings));
    expect(blockedAction).toMatchObject({ ok: false, error: { code: "forbidden" } });

    const missingVersionRoute = await putSiteSettings(
      new Request("http://localhost/api/admin/site-settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...dbSettings, version: "" }),
      }),
    );
    expect(missingVersionRoute.status).toBe(409);
    expect(patchCount).toBe(0);

    // Dispatched stale CAS conflict (returns [])
    const conflictAction = await saveSiteSettingsAction(
      null,
      settingsForm(dbSettings, { version: "2020-01-01T00:00:00.000Z" }),
    );
    expect(conflictAction).toMatchObject({ ok: false, error: { code: "conflict" } });

    const conflictRoute = await putSiteSettings(
      new Request("http://localhost/api/admin/site-settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...dbSettings, version: "2020-01-01T00:00:00.000Z" }),
      }),
    );
    expect(conflictRoute.status).toBe(409);
    expect(patchCount).toBe(2);

    expect(updateTag).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
