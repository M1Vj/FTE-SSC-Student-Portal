import { scryptSync } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/domain/fixture";

const routeMocks = vi.hoisted(() => ({
  hasAdminSession: vi.fn(),
  origin: vi.fn<() => string | null>(),
  host: vi.fn<() => string | null>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) =>
      name === "origin" ? routeMocks.origin() : name === "host" ? routeMocks.host() : null,
  }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/lib/auth/require-admin", () => ({
  hasAdminSession: routeMocks.hasAdminSession,
}));

const salt = Buffer.alloc(16, 1);
const passwordHash = `scrypt$${salt.toString("hex")}$${scryptSync("disposable-test-password", salt, 64).toString("hex")}`;

function stubSingleAdmin(): void {
  vi.stubEnv("LOCAL_ADMIN_USERNAME", "admin");
  vi.stubEnv("LOCAL_ADMIN_PASSWORD_HASH", passwordHash);
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "a".repeat(64));
  vi.stubEnv("LOCAL_ADMIN_ORIGIN", "http://localhost:3002");
}

function stubMissingSupabase(): void {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
}

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

describe("admin DAL core", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    stubMissingSupabase();
    resetSandbox();
    routeMocks.hasAdminSession.mockReset();
    routeMocks.hasAdminSession.mockResolvedValue(true);
    routeMocks.origin.mockReset();
    routeMocks.origin.mockReturnValue("http://localhost:3002");
    routeMocks.host.mockReset();
    routeMocks.host.mockReturnValue("localhost:3002");
  });

  it("selects sandbox mode when Supabase URL and anon key are absent", async () => {
    const { getAdminStore, getWriteCapability } = await import("@/server/admin/get-store");

    expect(getAdminStore().mode).toBe("sandbox");
    expect(getWriteCapability()).toEqual({ mode: "sandbox", reason: "no_supabase" });
  });

  it("selects sandbox mode when only the service-role key is absent", async () => {
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key");
    const { getAdminStore, getWriteCapability } = await import("@/server/admin/get-store");

    expect(getAdminStore().mode).toBe("sandbox");
    expect(getWriteCapability()).toEqual({ mode: "sandbox", reason: "no_service_role" });
  });

  it("selects live mode only when URL, anon key, and service-role key are present", async () => {
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    const { getAdminStore, getWriteCapability } = await import("@/server/admin/get-store");

    expect(getAdminStore().mode).toBe("live");
    expect(getWriteCapability()).toEqual({ mode: "live", reason: "connected" });
  });

  it("persists and audits sandbox status changes without changing fixtures", async () => {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const store = getAdminStore();
    const ctx = { actor: "admin@example.test", requestId: "request-001" };
    // Lane DAL4: the status write carries the rendered version.
    const rendered = (await store.listMessages()).find(
      (message) => message.id === "FB-001",
    )?.updatedAt;
    if (!rendered) throw new Error("Expected a message version.");

    const result = await store.setMessageStatus("FB-001", "Resolved", {
      ...ctx,
      expectedUpdatedAt: rendered,
    });

    expect(result).toMatchObject({
      ok: true,
      mode: "sandbox",
      data: { id: "FB-001", status: "Resolved" },
    });
    expect((await store.listMessages()).find((message) => message.id === "FB-001")?.status).toBe(
      "Resolved",
    );
    expect(await store.listAudit(1)).toMatchObject([
      {
        action: "message.status",
        entityId: "FB-001",
        before: { status: "New" },
        after: { status: "Resolved" },
        actor: ctx.actor,
        requestId: ctx.requestId,
      },
    ]);
    expect(MESSAGES.find((message) => message.id === "FB-001")?.status).toBe("New");
  });

  it("returns not_found for an unknown message id", async () => {
    const { getAdminStore } = await import("@/server/admin/get-store");

    const result = await getAdminStore().setMessageStatus("FB-999", "Resolved", {
      actor: "admin",
      requestId: "request-002",
    });

    expect(result).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("rejects malformed, oversized, and prototype-polluting validator inputs", async () => {
    const { parseId, parseMessageStatus, parseVisibilityInput } = await import(
      "@/server/admin/validation"
    );
    const polluted = JSON.parse(
      '{"id":"P-1","cardMetaPublic":false,"__proto__":{"detailsPublic":true}}',
    ) as unknown;

    expect(parseId("x".repeat(65)).ok).toBe(false);
    expect(parseId({ id: "P-1" }).ok).toBe(false);
    expect(parseMessageStatus({ status: "Resolved" }).ok).toBe(false);
    expect(parseVisibilityInput(polluted)).toMatchObject({
      ok: false,
      fieldErrors: { body: expect.any(String) },
    });
  });

  it("ignores React action fields and still rejects other unknown form keys", async () => {
    const { parseFormData } = await import("@/server/admin/validation");
    const formData = new FormData();
    formData.append("title", "Council update");
    formData.append("$ACTION_ID_0", "action-reference");
    formData.append("$ACTION_REF_1", "bound-arguments");
    formData.append("$ACTIONextra", "reserved prefix field");

    expect(parseFormData(formData, ["title"])).toMatchObject({
      ok: true,
      value: { title: "Council update" },
    });

    const unsupportedFormData = new FormData();
    unsupportedFormData.append("title", "Council update");
    unsupportedFormData.append("surprise", "value");

    expect(parseFormData(unsupportedFormData, ["title"])).toEqual({
      ok: false,
      fieldErrors: { surprise: "This field is not supported." },
    });
  });

  it("refuses a concurrent stale sandbox write while the first wins", async () => {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const store = getAdminStore();
    // Lane DAL4: both writers render the same version, so exactly one wins
    // and the audit keeps the winner instead of stacking two blind writes.
    const rendered = (await store.listMessages()).find(
      (message) => message.id === "FB-001",
    )?.updatedAt;
    if (!rendered) throw new Error("Expected a message version.");
    const results = await Promise.all([
      store.setMessageStatus("FB-001", "In review", {
        actor: "admin",
        requestId: "request-a",
        expectedUpdatedAt: rendered,
      }),
      store.setMessageStatus("FB-001", "Resolved", {
        actor: "admin",
        requestId: "request-b",
        expectedUpdatedAt: rendered,
      }),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(await store.listAudit(10)).toHaveLength(1);
    expect(["In review", "Resolved"]).toContain(
      (await store.listMessages()).find((message) => message.id === "FB-001")?.status,
    );
  });

  it("sends audit headers with the live message status mutation", async () => {
    const key = "service-role-test-key";
    const version = "2026-10-03T08:00:00.000Z";
    const ctx = {
      actor: "admin@example.test",
      requestId: "request-003",
      expectedUpdatedAt: version,
    };
    const fetchMock = vi.fn<typeof fetch>();
    // Lane DAL4: the live write pre-reads the row for the transition check,
    // then patches with the status and version predicates.
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: "FB-001",
            status: "New",
          },
        ]),
        { status: 200 },
      ),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: "FB-001",
            sender: "Anonymous",
            topic: "Funds",
            message: "Could each report have a download button?",
            status: "Resolved",
            created_at: "2026-09-18T09:10:00.000Z",
            internal_notes: [],
            updated_at: "2026-10-03T08:01:00.000Z",
          },
        ]),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", key);

    const result = await store.setMessageStatus("FB-001", "Resolved", ctx);

    expect(result).toMatchObject({
      ok: true,
      mode: "live",
      data: { id: "FB-001", status: "Resolved" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const mutation = fetchMock.mock.calls[1];
    if (!mutation) throw new Error("Expected a live message mutation request.");
    expect(String(mutation[0])).toContain("/rest/v1/messages?id=eq.FB-001");
    expect(String(mutation[0])).toContain("status=eq.New");
    expect(String(mutation[0])).toContain(`updated_at=eq.${encodeURIComponent(version)}`);
    expect(mutation[1]?.method).toBe("PATCH");
    const headers = new Headers(mutation[1]?.headers);
    expect(headers.get("x-admin-actor")).toBe(ctx.actor);
    expect(headers.get("x-request-id")).toBe(ctx.requestId);
    expect(headers.get("authorization")).toBe(`Bearer ${key}`);
  });

  it("strips control characters and caps the live actor header at 254 characters", async () => {
    const actor = `evil\r\nx-injected: 1\u0000\u007f\u0090${"x".repeat(300)}`;
    const fetchMock = vi.fn<typeof fetch>();
    // Lane DAL4: pre-read row first, then the guarded patch.
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: "FB-001",
            status: "New",
          },
        ]),
        { status: 200 },
      ),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: "FB-001",
            sender: "Anonymous",
            topic: "Funds",
            message: "Could each report have a download button?",
            status: "Resolved",
            created_at: "2026-09-18T09:10:00.000Z",
            internal_notes: [],
            updated_at: "2026-10-03T08:01:00.000Z",
          },
        ]),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    await store.setMessageStatus("FB-001", "Resolved", {
      actor,
      requestId: "request-004",
      expectedUpdatedAt: "2026-10-03T08:00:00.000Z",
    });

    const mutation = fetchMock.mock.calls[1];
    if (!mutation) throw new Error("Expected one live message request.");
    const actorHeader = new Headers(mutation[1]?.headers).get("x-admin-actor") ?? "";
    expect(actorHeader).toBeTruthy();
    expect(actorHeader).toHaveLength(254);
    expect(actorHeader).toContain("evilx-injected: 1");
    expect(
      actorHeader.split("").some((character) => {
        const code = character.charCodeAt(0);
        return code <= 31 || (code >= 127 && code <= 159);
      }),
    ).toBe(false);
  });

  it("reads the live audit table with a capped limit and maps each entry", async () => {
    const auditRow = {
      id: "audit-001",
      occurred_at: "2026-09-28T00:00:00.000Z",
      actor: "admin@example.test",
      action: "messages.update",
      entity_type: "messages",
      entity_id: "FB-001",
      before: { status: "New" },
      after: { status: "Resolved" },
      request_id: "request-005",
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify([auditRow]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const entries = await store.listAudit(500);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const auditCall = fetchMock.mock.calls[0];
    if (!auditCall) throw new Error("Expected one live audit-list request.");
    expect(String(auditCall[0])).toBe(
      "https://example.supabase.co/rest/v1/admin_audit_log?select=*&order=occurred_at.desc&limit=200",
    );
    expect(auditCall[1]?.method).toBe("GET");
    expect(entries).toEqual([
      {
        id: auditRow.id,
        occurredAt: auditRow.occurred_at,
        actor: auditRow.actor,
        action: auditRow.action,
        entityType: auditRow.entity_type,
        entityId: auditRow.entity_id,
        before: auditRow.before,
        after: auditRow.after,
        requestId: auditRow.request_id,
        reason: null,
      },
    ]);
  });

  it("surfaces live audit read failures and logs only redacted status", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("sensitive upstream detail", { status: 500 }))
      .mockRejectedValueOnce(new Error("sensitive network detail"))
      .mockResolvedValueOnce(new Response("sensitive invalid JSON", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { logger } = await import("@/lib/logger");
    const warningSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    await expect(store.listAudit(5)).rejects.toThrow("Audit history is unavailable.");
    await expect(store.listAudit(5)).rejects.toThrow("Audit history is unavailable.");
    await expect(store.listAudit(5)).rejects.toThrow("Audit history is unavailable.");

    expect(warningSpy).toHaveBeenNthCalledWith(1, "admin_audit_read_failed", { status: 500 });
    expect(warningSpy).toHaveBeenNthCalledWith(2, "admin_audit_read_failed", { status: 0 });
    expect(warningSpy).toHaveBeenNthCalledWith(3, "admin_audit_read_failed", { status: 200 });
    expect(JSON.stringify(warningSpy.mock.calls)).not.toContain("sensitive");
  });

  it("rejects a partial audit list and warns when an audit row is malformed", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify([{ id: "audit-001", actor: null }]), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const { logger } = await import("@/lib/logger");
    const warningSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    await expect(store.listAudit(5)).rejects.toThrow("Audit history is unavailable.");

    expect(warningSpy).toHaveBeenCalledWith("admin_audit_read_failed", { status: 200 });
  });

  it("clamps low and non-finite live audit limits to the supported range", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    for (const limit of [-1, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
      await store.listAudit(limit);
    }

    expect(
      fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("limit")),
    ).toEqual(["1", "1", "1", "200"]);
  });

  it("sends audit headers on live project and site-settings writes", async () => {
    const { DEFAULT_SITE_SETTINGS, siteSettingsToRow } = await import("@/domain/site-settings");
    const ctx = { actor: "admin@example.test", requestId: "request-006" };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: "PROJ-2026-001",
              slug: "project-one",
              name: "Project One",
              status: "Completed",
              published: true,
              summary: "Project summary",
              details_public: true,
              card_meta_public: false,
            },
          ]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { ...siteSettingsToRow(DEFAULT_SITE_SETTINGS), updated_at: "2026-10-04T00:00:01.000Z" },
          ]),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const projectResult = await store.updateProjectVisibility(
      "PROJ-2026-001",
      { detailsPublic: true },
      { ...ctx, expectedUpdatedAt: "2026-10-04T00:00:00.000Z" },
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { ...siteSettingsToRow(DEFAULT_SITE_SETTINGS), updated_at: "2026-10-04T00:00:01.000Z" },
        ]),
        { status: 200 },
      ),
    );
    const settingsResult = await store.saveSiteSettings(
      { ...DEFAULT_SITE_SETTINGS, version: "2026-10-04T00:00:00.000Z" },
      ctx,
    );

    expect(projectResult.ok).toBe(true);
    expect(settingsResult.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("GET");
    for (const index of [0, 2]) {
      const expectedMethod = "PATCH";
      const call = fetchMock.mock.calls[index];
      if (!call) throw new Error(`Expected live ${expectedMethod} call.`);
      const headers = new Headers(call[1]?.headers);
      expect(call[1]?.method).toBe(expectedMethod);
      expect(headers.get("x-admin-actor")).toBe(ctx.actor);
      expect(headers.get("x-request-id")).toBe(ctx.requestId);
    }
  });

  it("rejects live settings representations with missing columns", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response("[{}]", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { DEFAULT_SITE_SETTINGS } = await import("@/domain/site-settings");
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const result = await store.saveSiteSettings(
      { ...DEFAULT_SITE_SETTINGS, version: "2026-10-04T00:00:00.000Z" },
      {
        actor: "admin",
        requestId: "request-malformed-settings",
      },
    );

    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects live visibility representations that omit a requested column", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            id: "PROJ-2026-001",
            slug: "project-one",
            name: "Project One",
            status: "Completed",
            published: true,
            summary: "Project summary",
          },
        ]),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const result = await store.updateProjectVisibility(
      "PROJ-2026-001",
      { detailsPublic: true },
      {
        actor: "admin",
        requestId: "request-malformed-project",
        expectedUpdatedAt: "2026-10-04T00:00:00.000Z",
      },
    );

    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("requires a reason to hide public project details", async () => {
    stubSingleAdmin();
    const { DEFAULT_SITE_SETTINGS: defaults } = await import("@/domain/site-settings");
    const projectsRoute = await import("../app/api/admin/projects/route");
    const { getAdminStore } = await import("@/server/admin/get-store");
    const project = await getAdminStore().getAdminProject("project-basa");
    expect(project?.updatedAt).toEqual(expect.any(String));
    const projectResponse = await projectsRoute.PATCH(
      new Request("http://localhost:3002/api/admin/projects", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: project?.id,
          detailsPublic: false,
          expectedUpdatedAt: project?.updatedAt,
        }),
      }),
    );
    const settingsRoute = await import("../app/api/admin/site-settings/route");
    const currentSettings = await getAdminStore().getSiteSettings();
    const settingsResponse = await settingsRoute.PUT(
      new Request("http://localhost:3002/api/admin/site-settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...currentSettings, sections: [...defaults.sections] }),
      }),
    );

    expect(projectResponse.status).toBe(400);
    expect(await projectResponse.json()).toEqual({
      error: "invalid_payload",
      errors: ["Write at least 10 characters."],
    });
    expect(settingsResponse.status).toBe(200);
    const settingsBody = await settingsResponse.json();
    expect(settingsBody).toMatchObject({
      preview: true,
      settings: { ...defaults, version: expect.any(String) },
    });
    expect(settingsBody.settings.version).not.toBe(currentSettings.version);
  });
});
