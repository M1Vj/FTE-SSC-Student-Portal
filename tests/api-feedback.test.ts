import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const callbacks = vi.hoisted(() => [] as (() => unknown)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (callback: () => unknown) => callbacks.push(callback),
}));
// M7: the route derives its throttle key through next/headers, so the mock
// exposes a mutable header bag the test fills per request.
const mockHeaders = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({
    get: (name: string) => mockHeaders.current[name.toLowerCase()] ?? null,
  }),
}));

function feedbackRequest(body: unknown): Request {
  return new Request("http://localhost:3002/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const ctx = { actor: "admin@example.test", requestId: "request-feedback-test" };

beforeEach(async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("FTE_DATA_MODE", "sandbox");
  callbacks.length = 0;
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  mockHeaders.current = {};
  const { __resetEmailForTests } = await import("../src/server/admin/email");
  __resetEmailForTests();
  const { __resetFeedbackThrottleForTests, __resetFeedbackContactsForTests } = await import(
    "../src/server/admin/feedback"
  );
  __resetFeedbackThrottleForTests();
  __resetFeedbackContactsForTests();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/feedback", () => {
  it.each([
    ["missing service role", { SUPABASE_SERVICE_ROLE_KEY: undefined }],
    ["blank service role", { SUPABASE_SERVICE_ROLE_KEY: "   " }],
    ["missing URL", { SUPABASE_URL: "" }],
    ["missing anon key", { SUPABASE_ANON_KEY: "" }],
    [
      "no configuration",
      { SUPABASE_URL: "", SUPABASE_ANON_KEY: "", SUPABASE_SERVICE_ROLE_KEY: "" },
    ],
  ])("returns 503 without saving or notifying in production with %s", async (_label, overrides) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SUPABASE_URL", "https://database.example.invalid");
    vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon-marker");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-marker");
    for (const [key, value] of Object.entries(overrides)) vi.stubEnv(key, value);
    const transport = vi.fn();
    vi.stubGlobal("fetch", transport);
    const log = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const { POST } = await import("../app/api/feedback/route");
    const response = await POST(
      feedbackRequest({ topic: "Funds", message: "Keep this message for retry" }),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "We couldn't send your message. Please try again.",
    });
    expect(Reflect.has(globalThis, "__fteAdminSandbox")).toBe(false);
    expect(transport).not.toHaveBeenCalled();
    expect(callbacks).toHaveLength(0);
    const events = log.mock.calls.map(([line]) => JSON.parse(String(line)));
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "feedback_write_unavailable",
        level: "error",
        mode: "unavailable",
      }),
    );
    const serialized = JSON.stringify(events);
    for (const value of [
      "synthetic-anon-marker",
      "synthetic-service-marker",
      "database.example.invalid",
      "Keep this message for retry",
    ]) {
      expect(serialized).not.toContain(value);
    }
  });

  it.each([true, false])(
    "preserves production live-write behavior (success=%s)",
    async (success) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("SUPABASE_URL", "https://database.example.invalid");
      vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon-marker");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-marker");
      const transport = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify(
            success
              ? [
                  {
                    id: "FB-TEST",
                    sender: "Anonymous",
                    topic: "Funds",
                    message: "Live probe",
                    status: "New",
                    created_at: "2026-10-24T00:00:00.000Z",
                  },
                ]
              : {},
          ),
          { status: success ? 201 : 503 },
        ),
      );
      vi.stubGlobal("fetch", transport);
      const { POST } = await import("../app/api/feedback/route");
      const response = await POST(feedbackRequest({ topic: "Funds", message: "Live probe" }));

      expect(response.status).toBe(success ? 201 : 503);
      expect(transport).toHaveBeenCalledTimes(1);
      expect(String(transport.mock.calls[0][0])).toContain(
        "https://database.example.invalid/rest/v1/messages?",
      );
      expect(transport.mock.calls[0][1].method).toBe("POST");
      expect(Reflect.has(globalThis, "__fteAdminSandbox")).toBe(false);
      expect(callbacks).toHaveLength(success ? 1 : 0);
    },
  );

  it("keeps invalid input and honeypots storage-free in unconfigured production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { POST } = await import("../app/api/feedback/route");
    expect((await POST(feedbackRequest({ topic: "Funds", message: "" }))).status).toBe(400);
    expect((await POST(feedbackRequest({ website: "spam.example" }))).status).toBe(201);
    expect(Reflect.has(globalThis, "__fteAdminSandbox")).toBe(false);
    expect(callbacks).toHaveLength(0);
  });

  it("returns 503 without creating sandbox state in ordinary unconfigured development", async () => {
    vi.stubEnv("FTE_DATA_MODE", undefined);
    const transport = vi.fn();
    vi.stubGlobal("fetch", transport);
    const { POST } = await import("../app/api/feedback/route");
    const response = await POST(feedbackRequest({ topic: "Funds", message: "Keep for retry" }));
    expect(response.status).toBe(503);
    expect(Reflect.has(globalThis, "__fteAdminSandbox")).toBe(false);
    expect(transport).not.toHaveBeenCalled();
    expect(callbacks).toHaveLength(0);
  });

  it("stores feedback as New and notifies when enabled", async () => {
    const { POST } = await import("../app/api/feedback/route");
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const { saveEmailSettings, listOutbox } = await import("../src/server/admin/email");
    await saveEmailSettings(
      { emailNotifyTo: ["board@vsu.edu.ph"], notifyOnFeedback: true },
      undefined,
      ctx,
    );
    const response = await POST(feedbackRequest({ topic: "Funds", message: "Please add CSV" }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
    const messages = await getAdminStore().listMessages();
    const stored = messages.find((entry) => entry.message === "Please add CSV");
    expect(stored?.status).toBe("New");
    expect(callbacks).toHaveLength(1);
    await callbacks[0]();
    expect(listOutbox()).toHaveLength(1);
    expect(listOutbox()[0]?.to).toBe("board@vsu.edu.ph");
  });

  it("throttles the 6th POST from one trusted client without blocking others", async () => {
    vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "true");
    try {
      const { POST } = await import("../app/api/feedback/route");
      const from = (ip: string, message: string) => {
        mockHeaders.current = { "x-forwarded-for": ip };
        return new Request("http://localhost:3002/api/feedback", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({ topic: "Funds", message }),
        });
      };
      for (let index = 0; index < 5; index += 1) {
        const response = await POST(from("192.0.2.11", `Note ${index}`));
        expect(response.status).toBe(201);
      }
      const throttled = await POST(from("192.0.2.11", "Note 5"));
      expect(throttled.status).toBe(429);
      // M7: one client's burst never denies an unrelated client.
      const other = await POST(from("192.0.2.12", "Hello from elsewhere"));
      expect(other.status).toBe(201);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("accepts honeypot submissions without storing anything", async () => {
    const { POST } = await import("../app/api/feedback/route");
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const before = await getAdminStore().listMessages();
    const response = await POST(
      feedbackRequest({ topic: "Funds", message: "Spam", website: "http://spam.example" }),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
    const after = await getAdminStore().listMessages();
    expect(after).toHaveLength(before.length);
  });

  it("rejects oversize and invalid payloads without echoing input", async () => {
    const { POST } = await import("../app/api/feedback/route");
    const oversize = await POST(feedbackRequest({ topic: "Funds", message: "x".repeat(8001) }));
    expect(oversize.status).toBe(400);
    expect(JSON.stringify(await oversize.json()).includes("x".repeat(64))).toBe(false);
    const badEmail = await POST(
      feedbackRequest({ topic: "Funds", message: "Hello", email: "not-an-email" }),
    );
    expect(badEmail.status).toBe(400);
  });
});
