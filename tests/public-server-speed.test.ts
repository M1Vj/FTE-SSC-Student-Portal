import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const cacheState = vi.hoisted(() => ({
  entries: new Map<string, { value: unknown; tags: string[] }>(),
  options: [] as { key: string; revalidate: number; tags: string[] }[],
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => {
  const clearTag = (tag: string) => {
    for (const [key, entry] of cacheState.entries) {
      if (entry.tags.includes(tag)) cacheState.entries.delete(key);
    }
  };
  cacheState.revalidateTag.mockImplementation((tag: string) => clearTag(tag));
  cacheState.updateTag.mockImplementation((tag: string) => clearTag(tag));
  return {
    unstable_cache: (
      read: (...args: unknown[]) => Promise<unknown>,
      keys: string[],
      options: { revalidate: number; tags: string[] },
    ) => {
      cacheState.options.push({ key: keys[1] ?? keys.join(":"), ...options });
      return async (...args: unknown[]) => {
        const key = JSON.stringify([keys, args]);
        const hit = cacheState.entries.get(key);
        if (hit) return hit.value;
        const value = await read(...args);
        cacheState.entries.set(key, { value, tags: options.tags });
        return value;
      };
    },
    revalidateTag: cacheState.revalidateTag,
    updateTag: cacheState.updateTag,
    revalidatePath: cacheState.revalidatePath,
  };
});

import {
  PUBLIC_ATTENDANCE_LINKS_TAG,
  PUBLIC_BOARD_TAG,
  PUBLIC_PAYABLES_TAG,
  publicTagsForAdminSection,
} from "@/server/public/cache-tags";
import {
  revalidateAfterAdminChange,
  revalidateAfterAttendanceChange,
  revalidateAfterPaymentChange,
} from "@/server/admin/revalidate";
import { cachedPublicPayables } from "@/server/payments/public-cache";
import { cachedPublicAttendanceLinks } from "@/server/event-attendance/public-metadata";
import { publicUploadedDocuments } from "@/server/admin/document-uploads";
import { studentServices } from "@/server/public/student-services";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { paymentFixtures } from "@/domain/payments-fixture";

const SUPABASE_URL = "http://127.0.0.1:54321";

function configureLive() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
}

function configureSandbox() {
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
}

describe("public server speed, caching, and invalidation", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    cacheState.entries.clear();
    cacheState.options.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("maps payments and event-attendance admin sections to their public cache tags", () => {
    expect(publicTagsForAdminSection("payments")).toEqual([PUBLIC_PAYABLES_TAG]);
    expect(publicTagsForAdminSection("event-attendance")).toEqual([PUBLIC_ATTENDANCE_LINKS_TAG]);
  });

  it("caches live public payables, never caches errors, invalidates on payment change, and bypasses sandbox", async () => {
    configureLive();
    const payable = paymentFixtures()[0]!;
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ message: "upstream down" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([{ config: payable }]))
      .mockResolvedValueOnce(Response.json([{ config: { ...payable, title: "Updated Title" } }]));
    vi.stubGlobal("fetch", fetcher);

    await expect(cachedPublicPayables()).rejects.toThrow();
    expect(cacheState.entries.size).toBe(0);

    const first = await cachedPublicPayables();
    const second = await cachedPublicPayables();
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(2);

    revalidateAfterPaymentChange();
    expect(cacheState.revalidateTag).toHaveBeenCalledWith(PUBLIC_PAYABLES_TAG, { expire: 0 });
    expect(cacheState.revalidatePath).toHaveBeenCalledWith("/pay");
    expect(cacheState.revalidatePath).toHaveBeenCalledWith("/pay/[slug]", "page");
    expect(cacheState.revalidatePath).toHaveBeenCalledWith("/");

    const refreshed = await cachedPublicPayables();
    expect(refreshed[0]?.title).toBe("Updated Title");
    expect(fetcher).toHaveBeenCalledTimes(3);

    // Sandbox bypasses persistent cache
    configureSandbox();
    cacheState.entries.clear();
    const sandboxResult = await cachedPublicPayables();
    expect(sandboxResult.length).toBeGreaterThan(0);
    expect(cacheState.entries.size).toBe(0);
  });

  it("caches live public attendance links, never caches errors, invalidates on attendance change, and bypasses local memory", async () => {
    configureLive();
    const linkRow = {
      code: "a".repeat(32),
      public_event_id: "EVT-1",
      status: "open",
      registrationOpensAt: "2020-01-01T00:00:00Z",
      registrationClosesAt: "2099-01-01T00:00:00Z",
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ message: "db error" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([linkRow]))
      .mockResolvedValueOnce(Response.json([{ ...linkRow, status: "closed" }]));
    vi.stubGlobal("fetch", fetcher);

    await expect(cachedPublicAttendanceLinks()).rejects.toThrow();
    expect(cacheState.entries.size).toBe(0);

    const first = await cachedPublicAttendanceLinks();
    const second = await cachedPublicAttendanceLinks();
    expect(first).toHaveLength(1);
    expect(first[0]?.publicEventId).toBe("EVT-1");
    expect(second).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(2);

    revalidateAfterAttendanceChange();
    expect(cacheState.revalidateTag).toHaveBeenCalledWith(PUBLIC_ATTENDANCE_LINKS_TAG, {
      expire: 0,
    });
    expect(cacheState.revalidatePath).toHaveBeenCalledWith("/attendance");
    expect(cacheState.revalidatePath).toHaveBeenCalledWith("/");

    const refreshed = await cachedPublicAttendanceLinks();
    expect(refreshed[0]?.status).toBe("closed");
    expect(fetcher).toHaveBeenCalledTimes(3);

    // Local memory mode bypasses persistent cache
    configureSandbox();
    cacheState.entries.clear();
    await cachedPublicAttendanceLinks();
    expect(cacheState.entries.size).toBe(0);
  });

  it("caches live public uploaded documents, never caches errors, and purges on section invalidation", async () => {
    configureLive();
    const docId = "11111111-1111-4111-8111-111111111111";
    const row = { id: docId, name: "Budget.pdf", mime: "application/pdf", bytes: 1024 };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ message: "unavailable" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(Response.json([{ ...row, name: "Budget-v2.pdf" }]));
    vi.stubGlobal("fetch", fetcher);

    await expect(publicUploadedDocuments("finances", { termId: "T-1" })).rejects.toThrow();
    expect(cacheState.entries.size).toBe(0);

    const first = await publicUploadedDocuments("finances", { termId: "T-1" });
    const second = await publicUploadedDocuments("finances", { termId: "T-1" });
    expect(first).toEqual([
      { id: docId, name: "Budget.pdf", type: "application/pdf", bytes: 1024 },
    ]);
    expect(second).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      [...cacheState.entries.values()].some((entry) => entry.tags.includes(PUBLIC_BOARD_TAG)),
    ).toBe(true);

    revalidateAfterAdminChange("finances");
    const refreshed = await publicUploadedDocuments("finances", { termId: "T-1" });
    expect(refreshed[0]?.name).toBe("Budget-v2.pdf");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("serves studentServices from cached payables and attendance links on warm reads", async () => {
    configureLive();
    const openPayable = { ...paymentFixtures()[0]!, status: "open" as const };
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("council_payables")) return Response.json([{ config: openPayable }]);
      if (url.includes("event_attendance_events")) {
        return Response.json([
          {
            code: "b".repeat(32),
            public_event_id: "EVT-OPEN",
            status: "open",
            registrationOpensAt: "2020-01-01T00:00:00Z",
            registrationClosesAt: "2099-01-01T00:00:00Z",
          },
        ]);
      }
      return Response.json([]);
    });
    vi.stubGlobal("fetch", fetcher);

    const first = await studentServices(DEFAULT_SITE_SETTINGS, ["EVT-OPEN"]);
    const second = await studentServices(DEFAULT_SITE_SETTINGS, ["EVT-OPEN"]);
    expect(first).toEqual(second);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("sets ISR revalidation and dynamic boundaries on public and payment routes", () => {
    const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

    expect(read("app/(site)/(public)/page.tsx")).toContain("export const revalidate = 300;");
    expect(read("app/(site)/(public)/page.tsx")).toContain(
      'export const dynamic = "force-static";',
    );
    expect(read("app/(site)/pay/layout.tsx")).not.toContain('dynamic = "force-dynamic"');
    expect(read("app/(site)/pay/page.tsx")).toContain("export const revalidate = 60;");
    expect(read("app/(site)/pay/page.tsx")).not.toContain('dynamic = "force-static"');
    expect(read("app/(site)/pay/status/page.tsx")).toContain("export const revalidate = 300;");
    expect(read("app/(site)/pay/[slug]/page.tsx")).toContain(
      'export const dynamic = "force-dynamic";',
    );
    expect(read("app/(site)/pay/receipt/[reference]/page.tsx")).toContain(
      'export const dynamic = "force-dynamic";',
    );
    expect(read("app/(site)/(public-details)/events/[slug]/page.tsx")).toContain(
      "export const revalidate = 300;",
    );
  });
});
