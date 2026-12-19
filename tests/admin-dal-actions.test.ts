import { beforeEach, describe, expect, it, vi } from "vitest";

const actionMocks = vi.hoisted(() => ({
  hasAdminSession: vi.fn(),
  originAllowed: vi.fn<(account: { username: string }) => boolean>(),
  consumeWriteAttempt: vi.fn<() => boolean>(),
  origin: vi.fn<() => string | null>(),
  host: vi.fn<() => string | null>(),
  sessionAccount: vi.fn<() => string>(),
  accounts: [] as Array<{
    username: string;
    email?: string | null;
    passwordHash: string;
    secret: string;
    origin: string | null;
    secure: boolean;
    universal: boolean;
  }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) =>
      name === "origin" ? actionMocks.origin() : name === "host" ? actionMocks.host() : null,
  }),
  cookies: async () => ({ get: () => ({ value: actionMocks.sessionAccount() }) }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/lib/auth/require-admin", () => ({
  hasAdminSession: actionMocks.hasAdminSession,
}));
vi.mock("@/lib/auth/local-auth", () => ({
  readAdminAccounts: () => actionMocks.accounts,
  allowedRequestOriginForAccount: (account: { username: string }) =>
    actionMocks.originAllowed(account),
  trustedClientThrottleKey: () => "direct",
  consumeWriteAttempt: actionMocks.consumeWriteAttempt,
  sessionCookieName: (account: { username: string }) => `session:${account.username}`,
  verifyAccountSession: (token: string | undefined, [account]: Array<{ username: string }>) =>
    token === account?.username ? account : null,
}));

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

function messageForm(status: string, id = "FB-001"): FormData {
  const formData = new FormData();
  formData.set("id", id);
  formData.set("status", status);
  return formData;
}

async function loadAction() {
  const { setMessageStatusAction } = await import("@/server/admin/actions/messages");
  return setMessageStatusAction;
}

describe("admin message status action", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.hasAdminSession.mockReset();
    actionMocks.hasAdminSession.mockResolvedValue(true);
    actionMocks.originAllowed.mockReset();
    actionMocks.originAllowed.mockImplementation((account) => account.username === "admin");
    actionMocks.consumeWriteAttempt.mockReset();
    actionMocks.consumeWriteAttempt.mockReturnValue(true);
    actionMocks.origin.mockReset();
    actionMocks.origin.mockReturnValue("http://localhost:3002");
    actionMocks.host.mockReset();
    actionMocks.host.mockReturnValue("localhost:3002");
    actionMocks.sessionAccount.mockReset();
    actionMocks.sessionAccount.mockReturnValue("admin");
    actionMocks.accounts = [
      {
        username: "admin",
        email: "admin@example.test",
        passwordHash: "test-hash",
        secret: "test-secret",
        origin: "http://localhost:3002",
        secure: false,
        universal: false,
      },
    ];
  });

  it("rejects an invalid status without changing a message or appending an audit entry", async () => {
    const action = await loadAction();

    const result = await action(null, messageForm("Done"));
    const { getAdminStore } = await import("@/server/admin/get-store");

    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { status: expect.any(String) } },
    });
    expect(
      (await getAdminStore().listMessages()).find((message) => message.id === "FB-001")?.status,
    ).toBe("New");
    expect(await getAdminStore().listAudit(1)).toEqual([]);
  });

  it("refuses unauthenticated actions before origin, throttle, validation, or store access", async () => {
    actionMocks.hasAdminSession.mockResolvedValue(false);
    const { getAdminStore } = await import("@/server/admin/get-store");
    const storeSpy = vi.spyOn(getAdminStore(), "setMessageStatus");
    const action = await loadAction();

    const result = await action(null, messageForm("Resolved"));

    expect(result).toMatchObject({ ok: false, error: { code: "unauthorized" } });
    expect(actionMocks.originAllowed).not.toHaveBeenCalled();
    expect(actionMocks.consumeWriteAttempt).not.toHaveBeenCalled();
    expect(storeSpy).not.toHaveBeenCalled();
  });

  it("refuses a wrong origin before consuming a write attempt or reaching the store", async () => {
    actionMocks.originAllowed.mockReturnValue(false);
    const action = await loadAction();

    const result = await action(null, messageForm("Resolved"));

    expect(result).toMatchObject({ ok: false, error: { code: "forbidden_origin" } });
    expect(actionMocks.consumeWriteAttempt).not.toHaveBeenCalled();
  });

  it("checks the origin against the account that owns the authenticated session", async () => {
    actionMocks.accounts = [
      {
        username: "admin-a",
        email: "admin-a@example.test",
        passwordHash: "hash-a",
        secret: "secret-a",
        origin: "http://localhost:3002",
        secure: false,
        universal: false,
      },
      {
        username: "admin-b",
        email: "admin-b@example.test",
        passwordHash: "hash-b",
        secret: "secret-b",
        origin: "http://localhost:3002",
        secure: false,
        universal: false,
      },
    ];
    actionMocks.sessionAccount.mockReturnValue("admin-a");
    actionMocks.originAllowed.mockImplementation((account) => account.username === "admin-b");
    const action = await loadAction();

    const result = await action(null, messageForm("Resolved"));

    expect(result).toMatchObject({ ok: false, error: { code: "forbidden_origin" } });
    expect(actionMocks.originAllowed).toHaveBeenCalledTimes(1);
    expect(actionMocks.originAllowed.mock.calls[0]?.[0].username).toBe("admin-a");
    expect(actionMocks.consumeWriteAttempt).not.toHaveBeenCalled();
  });

  it("returns rate_limited when the namespaced write attempt is denied", async () => {
    actionMocks.consumeWriteAttempt.mockReturnValue(false);
    const action = await loadAction();

    const result = await action(null, messageForm("Resolved"));

    expect(result).toMatchObject({ ok: false, error: { code: "rate_limited" } });
  });
});
