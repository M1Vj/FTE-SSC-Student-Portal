import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: unknown) => read,
}));
vi.mock("next/cache", () => ({
  unstable_cache: vi.fn(),
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

import { livePublicBoardRepository } from "../src/domain/live-public-board";
import { logger } from "../src/lib/logger";
import {
  NO_PUBLIC_SITE_ACTIVITY,
  PUBLIC_SITE_ACTIVITY_FIXTURE,
  footerActivity,
} from "../src/domain/site-activity";
import { PUBLIC_SITE_ACTIVITY_TAG } from "../src/server/public/cache-tags";
import { revalidateAfterAdminChange } from "../src/server/admin/revalidate";
import { revalidateTag, updateTag } from "next/cache";

function mockLiveRpc(response: () => Response | Promise<Response>) {
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-anon");
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    expect(new Headers(init?.headers).get("apikey")).toBe("test-anon");
    expect(new URL(String(input)).pathname.endsWith("/rest/v1/rpc/public_site_activity")).toBe(
      true,
    );
    return response();
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function sqlMigration(): string {
  return readFileSync("supabase/migrations/20261017000301_public_site_activity.sql", "utf8")
    .replace(/--[^\n]*/g, "")
    .toLowerCase();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("public site activity (footer stamps)", () => {
  describe("live loader", () => {
    it("maps the RFC timestamps of the definer row without exposing any other field", async () => {
      const fetcher = mockLiveRpc(() =>
        Response.json([
          {
            last_edit_at: "2026-10-16T07:40:00.000Z",
            last_access_at: "2026-10-16T23:02:00.000Z",
          },
        ]),
      );
      const activity = await livePublicBoardRepository.getPublicSiteActivity();
      expect(activity).toEqual({
        lastEditAt: "2026-10-16T07:40:00.000Z",
        lastAccessAt: "2026-10-16T23:02:00.000Z",
      });
      const body = await (fetcher.mock.calls[0]?.[0] instanceof Request
        ? fetcher.mock.calls[0]?.[0].clone().json()
        : undefined);
      expect(body).toBeUndefined();
      expect(JSON.stringify(fetcher.mock.calls)).not.toContain("email");
      expect(JSON.stringify(fetcher.mock.calls)).not.toContain("officer_id");
    });

    it("keeps null stamps when the definer row reports them or is empty", async () => {
      mockLiveRpc(() => Response.json([{ last_edit_at: null, last_access_at: null }]));
      expect(await livePublicBoardRepository.getPublicSiteActivity()).toEqual({
        lastEditAt: null,
        lastAccessAt: null,
      });
      mockLiveRpc(() => Response.json([]));
      expect(await livePublicBoardRepository.getPublicSiteActivity()).toEqual({
        lastEditAt: null,
        lastAccessAt: null,
      });
    });

    it.each([
      ["http 500", () => new Response('{"code":"PGRST999"}', { status: 500 })],
      ["http 404", () => Response.json({ code: "PGRST202", message: "missing" }, { status: 404 })],
      ["non-array payload", () => Response.json({ last_edit_at: "oops" })],
      ["non-object rows", () => Response.json(["oops"])],
      ["wrong field types", () => Response.json([{ last_edit_at: 17, last_access_at: {} }])],
    ])("silently hides the stamp line when the read fails (%s)", async (_name, responder) => {
      const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
      mockLiveRpc(responder);
      expect(await livePublicBoardRepository.getPublicSiteActivity()).toEqual(
        NO_PUBLIC_SITE_ACTIVITY,
      );
      expect(warn).not.toHaveBeenCalledWith(
        "public_site_activity_fallback",
        expect.objectContaining({ reason: "supabase_error" }),
      );
    });
  });

  describe("migration pin", () => {
    it("keeps the SQL scoped, definer-hardened and timestamp-only", () => {
      const sql = sqlMigration();
      expect(sql).toContain("create function public.public_site_activity()");
      expect(sql).toContain("returns table (last_edit_at timestamptz, last_access_at timestamptz)");
      expect(sql).toContain("language sql stable security definer set search_path = ''");
      expect(sql.match(/security definer set search_path = ''/g)).toHaveLength(1);
      expect(sql).toContain("max(a.occurred_at)");
      expect(sql).toContain("max(o.last_sign_in_at)");
      expect(sql).toContain("o.council_id = 'fte-ssc'");
      expect(sql).toContain(
        "revoke all on function public.public_site_activity() from public, anon, authenticated, service_role",
      );
      expect(sql).toContain(
        "grant execute on function public.public_site_activity() to anon, authenticated, service_role",
      );
      expect(sql).toContain("notify pgrst");
      expect(sql).toContain("begin;");
      expect(sql).toContain("commit;");
      for (const entityType of [
        "'projects'",
        "'expenses'",
        "'finance_documents'",
        "'official_records'",
        "'reports'",
        "'officers'",
        "'meetings'",
        "'meeting'",
        "'meeting_attendance'",
        "'site_settings'",
        "'academic_terms'",
        "'event'",
      ]) {
        expect(sql).toContain(entityType);
      }
      for (const banned of ["'messages'", "'account'", "'email_settings'"]) {
        expect(sql).not.toContain(banned);
      }
      expect(sql).not.toContain("select *");
      expect(sql).not.toContain("email");
      expect(sql).not.toContain("officer_id");
      expect(sql).not.toContain("password");
    });

    it("aggregates the two sources and names the definer columns exactly once", () => {
      const sql = sqlMigration();
      expect(sql.match(/last_edit_at/g)).toHaveLength(2); // return column + alias
      expect(sql.match(/last_access_at/g)).toHaveLength(2);
      expect(sql).toContain("from public.admin_audit_log a");
      expect(sql).toContain("from public.admin_accounts o");
      expect(sql).toContain("max(a.occurred_at)");
      expect(sql).toContain("max(o.last_sign_in_at)");
      expect(sql.match(/in \(/g)).toHaveLength(1); // one allowlist predicate, no extra filters
    });
  });

  describe("footer stamp formatting (Gherkin outputs)", () => {
    it("formats only the edit timestamp in Asia/Manila", () => {
      const rendered = footerActivity(PUBLIC_SITE_ACTIVITY_FIXTURE);
      expect(rendered).toEqual({
        iso: "2026-10-16T07:40:00.000Z",
        label: "16 Oct 2026, 3:40 PM",
      });
    });

    it("hides the line when only an access timestamp exists", () => {
      expect(footerActivity(NO_PUBLIC_SITE_ACTIVITY)).toBeNull();
      expect(
        footerActivity({ lastEditAt: "2026-10-16T07:40:00.000Z", lastAccessAt: null }),
      ).toEqual({
        iso: "2026-10-16T07:40:00.000Z",
        label: "16 Oct 2026, 3:40 PM",
      });
      expect(
        footerActivity({ lastEditAt: null, lastAccessAt: "2026-10-16T23:02:00.000Z" }),
      ).toBeNull();
    });

    it("rejects values a browser cannot parse instead of rendering a raw string", () => {
      expect(footerActivity({ lastEditAt: "not-a-timestamp", lastAccessAt: null })).toBeNull();
      expect(footerActivity({ lastEditAt: null, lastAccessAt: "not-a-timestamp" })).toBeNull();
    });
  });

  describe("admin change revalidation", () => {
    it.each([
      "projects",
      "events",
      "finances",
      "records",
      "meetings",
      "officers",
      "settings",
    ] as const)("expires the footer stamp together with the board after a %s write", (section) => {
      revalidateAfterAdminChange(section);
      expect(updateTag).toHaveBeenCalledWith(PUBLIC_SITE_ACTIVITY_TAG);
      expect(revalidateTag).not.toHaveBeenCalled();
    });

    it("keeps private message and dashboard writes from touching the stamp", () => {
      revalidateAfterAdminChange("messages");
      revalidateAfterAdminChange("dashboard");
      expect(updateTag).not.toHaveBeenCalled();
      expect(revalidateTag).not.toHaveBeenCalled();
    });

    it("expires the stamp synchronously for API route writes", () => {
      revalidateAfterAdminChange("projects", "route");
      expect(updateTag).not.toHaveBeenCalled();
      expect(revalidateTag).toHaveBeenCalledWith(PUBLIC_SITE_ACTIVITY_TAG, { expire: 0 });
    });
  });
});
