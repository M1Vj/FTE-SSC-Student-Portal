import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  updateProjectVisibility: vi.fn(),
  saveSiteSettings: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: () => null }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({
    updateProjectVisibility: mocks.updateProjectVisibility,
    saveSiteSettings: mocks.saveSiteSettings,
  }),
}));

import {
  ADMIN_RATE_LIMIT_RETRY_AFTER_SECONDS,
  adminErrorStatus,
  fail,
  isRetryableAdminError,
  ok,
} from "@/server/admin/result";
import {
  normalizeIdempotencyKey,
  resolveRequestId,
  withIdempotencyKey,
} from "@/server/admin/actor";
import { PATCH as patchProject } from "../app/api/admin/projects/route";
import { PUT as putSettings } from "../app/api/admin/site-settings/route";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const projectVersion = "2026-10-20T01:00:00.123456+00:00";
const sandboxProjectVersion = "2026-10-20T01:00:00.000Z#2";

function jsonRequest(url: string, method: string, body: unknown, headers?: Record<string, string>) {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("lane B error taxonomy", () => {
  it("maps every AdminErrorCode to a distinct HTTP status", () => {
    expect(adminErrorStatus("unauthorized")).toBe(401);
    expect(adminErrorStatus("forbidden_origin")).toBe(403);
    expect(adminErrorStatus("rate_limited")).toBe(429);
    expect(adminErrorStatus("invalid_input")).toBe(400);
    expect(adminErrorStatus("not_found")).toBe(404);
    expect(adminErrorStatus("conflict")).toBe(409);
    expect(adminErrorStatus("upstream_error")).toBe(503);
  });

  it("marks only rate_limited and upstream_error as retryable", () => {
    expect(isRetryableAdminError("rate_limited")).toBe(true);
    expect(isRetryableAdminError("upstream_error")).toBe(true);
    for (const code of [
      "unauthorized",
      "forbidden_origin",
      "invalid_input",
      "not_found",
      "conflict",
    ] as const) {
      expect(isRetryableAdminError(code)).toBe(false);
    }
  });

  it("resolves request ids with UUID fallback", () => {
    expect(resolveRequestId("client-request-1")).toBe("client-request-1");
    expect(resolveRequestId()).toMatch(UUID_PATTERN);
    expect(resolveRequestId("   ")).toMatch(UUID_PATTERN);
    expect(resolveRequestId("x".repeat(200))).toMatch(UUID_PATTERN);
  });

  it("normalizes idempotency keys and drops absent ones", () => {
    expect(normalizeIdempotencyKey("  key-9 ")).toBe("key-9");
    expect(normalizeIdempotencyKey(null)).toBeUndefined();
    expect(normalizeIdempotencyKey("   ")).toBeUndefined();
    expect(normalizeIdempotencyKey("x".repeat(200))).toBeUndefined();
  });

  it("attaches an idempotency key to the mutation ctx without mutating it", () => {
    const ctx = { actor: "admin@example.test", requestId: "request-1" };
    const withKey = withIdempotencyKey(ctx, " key-7 ");
    expect(withKey).toEqual({ ...ctx, idempotencyKey: "key-7" });
    expect(withIdempotencyKey(ctx, null)).toEqual(ctx);
    expect(ctx).not.toHaveProperty("idempotencyKey");
  });
});

describe("lane B admin API error mapping", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.guard.mockResolvedValue(
      ok("sandbox", { actor: "admin@example.test", requestId: "request-test" }),
    );
  });

  it("PATCH projects maps conflict->409, not_found->404, upstream->503 without leaking detail", async () => {
    mocks.updateProjectVisibility
      .mockResolvedValueOnce(fail("conflict", "Postgres 409: duplicate slug"))
      .mockResolvedValueOnce(fail("not_found", "missing"))
      .mockResolvedValueOnce(fail("upstream_error", "Postgres connection reset"));

    const conflict = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", {
        id: "proj-1",
        detailsPublic: true,
        expectedUpdatedAt: projectVersion,
      }),
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "project_conflict" });

    const missing = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", {
        id: "proj-1",
        detailsPublic: true,
        expectedUpdatedAt: projectVersion,
      }),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "project_not_found" });

    const upstream = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", {
        id: "proj-1",
        detailsPublic: true,
        expectedUpdatedAt: projectVersion,
      }),
    );
    expect(upstream.status).toBe(503);
    // FIX65code m2: the unreachable 502 save_failed fallback is 503 upstream_error.
    expect(await upstream.json()).toEqual({ error: "upstream_error" });
  });

  it("PATCH projects rejects invalid payloads with 400 before touching the store", async () => {
    const response = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", { id: "proj-1" }),
    );
    expect(response.status).toBe(400);
    expect(mocks.updateProjectVisibility).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "not-a-version", "2026-02-30T01:00:00Z", 123])(
    "PATCH projects rejects missing or malformed version %j before touching the store",
    async (expectedUpdatedAt) => {
      const response = await patchProject(
        jsonRequest("http://localhost/api/admin/projects", "PATCH", {
          id: "proj-1",
          detailsPublic: true,
          expectedUpdatedAt,
        }),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "invalid_payload",
        errors: ["Reload and review before saving."],
      });
      expect(mocks.updateProjectVisibility).not.toHaveBeenCalled();
    },
  );

  it("PATCH projects maps guard forbidden_origin to 403 and upstream_error to 503", async () => {
    mocks.guard.mockResolvedValueOnce(fail("forbidden_origin", "Bad origin."));
    const forbidden = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", {
        id: "proj-1",
        detailsPublic: true,
      }),
    );
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: "forbidden_origin" });
    expect(forbidden.headers.get("Retry-After")).toBeNull();

    mocks.guard.mockResolvedValueOnce(fail("upstream_error", "Database writes are unavailable."));
    const upstream = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", {
        id: "proj-1",
        detailsPublic: true,
      }),
    );
    expect(upstream.status).toBe(503);
    expect(await upstream.json()).toEqual({ error: "upstream_error" });
    expect(upstream.headers.get("Retry-After")).toBeNull();
  });

  it("PATCH projects forwards the idempotency key into the store ctx", async () => {
    mocks.updateProjectVisibility.mockResolvedValueOnce(
      ok("sandbox", { id: "proj-1", slug: "s", detailsPublic: true, cardMetaPublic: false }),
    );
    const response = await patchProject(
      jsonRequest(
        "http://localhost/api/admin/projects",
        "PATCH",
        { id: "proj-1", detailsPublic: true, expectedUpdatedAt: sandboxProjectVersion },
        { "idempotency-key": "key-42" },
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      preview: true,
      project: { id: "proj-1", detailsPublic: true },
    });
    expect(mocks.updateProjectVisibility).toHaveBeenCalledWith(
      "proj-1",
      { detailsPublic: true },
      expect.objectContaining({
        idempotencyKey: "key-42",
        expectedUpdatedAt: sandboxProjectVersion,
      }),
    );
  });

  it("PATCH projects accepts an optional reason and forwards it in the store ctx (DAL3b)", async () => {
    mocks.updateProjectVisibility.mockResolvedValueOnce(
      ok("sandbox", { id: "proj-1", slug: "s", detailsPublic: false, cardMetaPublic: false }),
    );
    const response = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", {
        id: "proj-1",
        detailsPublic: false,
        expectedUpdatedAt: projectVersion,
        reason: "Duplicate project entry created twice",
      }),
    );
    expect(response.status).toBe(200);
    expect(mocks.updateProjectVisibility).toHaveBeenCalledWith(
      "proj-1",
      { detailsPublic: false },
      expect.objectContaining({
        actor: "admin@example.test",
        reason: "Duplicate project entry created twice",
      }),
    );
  });

  it("PATCH projects treats a blank reason as no reason (DAL3b)", async () => {
    mocks.updateProjectVisibility.mockResolvedValueOnce(
      ok("sandbox", { id: "proj-1", slug: "s", detailsPublic: true, cardMetaPublic: false }),
    );
    const response = await patchProject(
      jsonRequest("http://localhost/api/admin/projects", "PATCH", {
        id: "proj-1",
        detailsPublic: true,
        expectedUpdatedAt: projectVersion,
        reason: "   ",
      }),
    );
    expect(response.status).toBe(200);
    expect(mocks.updateProjectVisibility).toHaveBeenCalledWith(
      "proj-1",
      { detailsPublic: true },
      expect.not.objectContaining({ reason: expect.anything() }),
    );
  });

  it("PUT site-settings maps conflict->409 and not_found->404", async () => {
    const payload = { ...DEFAULT_SITE_SETTINGS, sections: [...DEFAULT_SITE_SETTINGS.sections] };
    mocks.saveSiteSettings
      .mockResolvedValueOnce(fail("conflict", "concurrent write"))
      .mockResolvedValueOnce(fail("not_found", "row vanished"))
      .mockResolvedValueOnce(fail("upstream_error", "db down"));

    const conflict = await putSettings(
      jsonRequest("http://localhost/api/admin/site-settings", "PUT", payload),
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "settings_conflict" });

    const missing = await putSettings(
      jsonRequest("http://localhost/api/admin/site-settings", "PUT", payload),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "settings_not_found" });

    const upstream = await putSettings(
      jsonRequest("http://localhost/api/admin/site-settings", "PUT", payload),
    );
    expect(upstream.status).toBe(503);
    // FIX65code m2: the unreachable 502 save_failed fallback is 503 upstream_error.
    expect(await upstream.json()).toEqual({ error: "upstream_error" });
  });

  it("adds Retry-After on 429 guard failures and none on 401", async () => {
    mocks.guard.mockResolvedValueOnce(fail("rate_limited", "Too many changes."));
    const throttled = await putSettings(
      jsonRequest("http://localhost/api/admin/site-settings", "PUT", {}),
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("Retry-After")).toBe(String(ADMIN_RATE_LIMIT_RETRY_AFTER_SECONDS));

    mocks.guard.mockResolvedValueOnce(fail("unauthorized", "No session."));
    const denied = await putSettings(
      jsonRequest("http://localhost/api/admin/site-settings", "PUT", {}),
    );
    expect(denied.status).toBe(401);
    expect(denied.headers.get("Retry-After")).toBeNull();
  });

  it("PUT site-settings rejects invalid payloads with 400 before touching the store", async () => {
    const response = await putSettings(
      jsonRequest("http://localhost/api/admin/site-settings", "PUT", { tagline: 42 }),
    );
    expect(response.status).toBe(400);
    expect(mocks.saveSiteSettings).not.toHaveBeenCalled();
  });
});
