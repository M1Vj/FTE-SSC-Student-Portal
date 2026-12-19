import { scryptSync } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS, siteSettingsToRow } from "@/domain/site-settings";

const mocks = vi.hoisted(() => ({
  hasAdminSession: vi.fn(),
  origin: vi.fn<() => string | null>(),
  host: vi.fn<() => string | null>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) =>
      name === "origin" ? mocks.origin() : name === "host" ? mocks.host() : null,
  }),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));
vi.mock("@/lib/auth/require-admin", () => ({
  hasAdminSession: mocks.hasAdminSession,
}));

const password = "disposable-test-password";
const salt = Buffer.alloc(16, 1);
const hash = scryptSync(password, salt, 64).toString("hex");

function stubAdminEnv() {
  vi.stubEnv("LOCAL_ADMIN_USERNAME", "admin");
  vi.stubEnv("LOCAL_ADMIN_PASSWORD_HASH", `scrypt$${salt.toString("hex")}$${hash}`);
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "a".repeat(64));
  vi.stubEnv("LOCAL_ADMIN_ORIGIN", "http://localhost:3002");
}

function putRequest(body: unknown) {
  return new Request("http://localhost:3002/api/admin/site-settings", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const validPayload = {
  ...DEFAULT_SITE_SETTINGS,
  sections: [...DEFAULT_SITE_SETTINGS.sections],
};
const version = "2026-10-04T00:00:00.000Z";
const savedVersion = "2026-10-04T00:00:01.000Z";

describe("PUT /api/admin/site-settings status matrix", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    mocks.hasAdminSession.mockReset();
    mocks.origin.mockReset();
    mocks.host.mockReset();
    mocks.host.mockReturnValue("localhost:3002");
  });

  it("returns 401 without an admin session", async () => {
    stubAdminEnv();
    mocks.hasAdminSession.mockResolvedValue(false);
    const { PUT } = await import("../app/api/admin/site-settings/route");
    const response = await PUT(putRequest(validPayload));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthorized" });
  });

  it("returns 403 on origin mismatch", async () => {
    stubAdminEnv();
    mocks.hasAdminSession.mockResolvedValue(true);
    mocks.origin.mockReturnValue(null);
    const { PUT } = await import("../app/api/admin/site-settings/route");
    const response = await PUT(putRequest(validPayload));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden_origin" });
  });

  it("returns 429 once the write budget in the window is spent", async () => {
    stubAdminEnv();
    mocks.hasAdminSession.mockResolvedValue(true);
    mocks.origin.mockReturnValue("http://localhost:3002");
    const { PUT } = await import("../app/api/admin/site-settings/route");
    const { WRITE_ATTEMPTS_PER_WINDOW } = await import("@/lib/auth/local-auth");
    const statuses: number[] = [];
    const { getAdminStore } = await import("@/server/admin/get-store");
    for (let attempt = 0; attempt <= WRITE_ATTEMPTS_PER_WINDOW; attempt += 1) {
      const current = await getAdminStore().getSiteSettings();
      statuses.push((await PUT(putRequest(current))).status);
    }
    expect(statuses).toEqual([...Array<number>(WRITE_ATTEMPTS_PER_WINDOW).fill(200), 429]);
  });

  it("returns 400 for an invalid payload", async () => {
    stubAdminEnv();
    mocks.hasAdminSession.mockResolvedValue(true);
    mocks.origin.mockReturnValue("http://localhost:3002");
    const { PUT } = await import("../app/api/admin/site-settings/route");
    const response = await PUT(putRequest({ ...validPayload, sections: ["bogus"] }));
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error?: string };
    expect(payload.error).toBe("invalid_payload");
  });

  it("returns 200 preview without persistence pre-migration", async () => {
    stubAdminEnv();
    mocks.hasAdminSession.mockResolvedValue(true);
    mocks.origin.mockReturnValue("http://localhost:3002");
    const { PUT } = await import("../app/api/admin/site-settings/route");
    const { getAdminStore } = await import("@/server/admin/get-store");
    const current = await getAdminStore().getSiteSettings();
    const response = await PUT(putRequest(current));
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      preview?: boolean;
      settings?: typeof validPayload;
    };
    expect(payload.preview).toBe(true);
    expect(payload.settings).toMatchObject({
      heroHeadline: validPayload.heroHeadline,
    });
  });

  it("persists the validated row with service-role headers after admin and origin checks", async () => {
    stubAdminEnv();
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    mocks.hasAdminSession.mockResolvedValue(true);
    mocks.origin.mockReturnValue("http://localhost:3002");
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify([{ ...siteSettingsToRow(validPayload), updated_at: savedVersion }]),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { PUT } = await import("../app/api/admin/site-settings/route");

    const response = await PUT(putRequest({ ...validPayload, version }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      saved: true,
      settings: { ...validPayload, version: savedVersion },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("GET");
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(
      "https://example.supabase.co/rest/v1/site_settings?council_id=eq.fte-ssc&updated_at=eq.2026-10-04T00%3A00%3A00.000Z&select=*",
    );
    expect(init.method).toBe("PATCH");
    expect(init.headers).toMatchObject({
      apikey: "test-service-key",
      Authorization: "Bearer test-service-key",
      Prefer: "return=representation",
    });
    expect(JSON.parse(String(init.body))).toEqual(siteSettingsToRow(validPayload));
  });

  it("returns a sanitized failure when Supabase rejects the write", async () => {
    stubAdminEnv();
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    mocks.hasAdminSession.mockResolvedValue(true);
    mocks.origin.mockReturnValue("http://localhost:3002");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("denied", { status: 403 })));
    const { PUT } = await import("../app/api/admin/site-settings/route");

    const response = await PUT(putRequest({ ...validPayload, version }));

    expect(response.status).toBe(503);
    // FIX65code m2: the unreachable 502 save_failed fallback is 503 upstream_error.
    expect(await response.json()).toEqual({ error: "upstream_error" });
  });

  it("reads the persisted row for an authenticated admin", async () => {
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key");
    mocks.hasAdminSession.mockResolvedValue(true);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify([siteSettingsToRow(validPayload)]), { status: 200 }),
        ),
    );
    const { GET } = await import("../app/api/admin/site-settings/route");

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ settings: validPayload });
  });
});
