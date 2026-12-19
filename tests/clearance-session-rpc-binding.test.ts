import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  host: "example.invalid",
  accounts: [] as { username: string; secure: boolean }[],
  validEnv: false,
  officer: { status: "invalid" } as Record<string, unknown>,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (key: string) => (mocks.jar.has(key) ? { value: mocks.jar.get(key) } : undefined),
  }),
  headers: async () => ({ get: () => mocks.host }),
}));
vi.mock("../src/lib/auth/local-auth", () => ({
  SESSION_COOKIE: "plain",
  SECURE_SESSION_COOKIE: "secure",
  readAdminAccounts: () => mocks.accounts,
  sessionCookieName: (a: { secure: boolean }) => (a.secure ? "secure" : "plain"),
  verifyAccountSession: (_t: unknown, a: unknown[]) => (mocks.validEnv ? a[0] : null),
  allowedOriginForAccount: () => mocks.host === "example.invalid",
}));
vi.mock("../src/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => mocks.jar.get("plain"),
  resolveOfficerLogoutSession: async () => mocks.officer,
}));
import {
  bindExistingSessionScopedRpc,
  bindExistingSessionRecoveryRpc,
  readExistingClearanceSession,
  type ExistingClearanceSession,
} from "../src/server/clearance/session-rpc-binding";
import type { ScopedSourceRequest } from "../src/server/clearance/scoped-source-reader";
const subject = "officer:sample",
  request: ScopedSourceRequest = {
    p_case: "case",
    p_actor: subject,
    p_term: "term",
    p_requirement: "req",
    p_source: "source",
  };
function fixture() {
  const readSession = vi.fn<() => Promise<ExistingClearanceSession | null>>(async () => ({
    subject,
    officerEpoch: 3,
  }));
  const execute = vi.fn(async () => ({ ok: true }));
  return {
    readSession,
    execute,
    rpc: bindExistingSessionScopedRpc(subject, { readSession, execute }),
  };
}
beforeEach(() => {
  mocks.jar.clear();
  mocks.host = "example.invalid";
  mocks.accounts = [];
  mocks.validEnv = false;
  mocks.officer = { status: "invalid" };
});
describe("existing-session assertion binding", () => {
  it("derives claims from verified identity and epoch, never caller metadata", async () => {
    const f = fixture();
    expect(await f.rpc(request)).toEqual({ ok: true });
    expect(f.execute).toHaveBeenCalledWith(request, {
      role: "authenticated",
      sub: subject,
      clearance_subject: subject,
      clearance_session_epoch: "3",
    });
    expect(f.readSession).toHaveBeenCalledTimes(2);
  });
  it("rejects actor spoof before execution", async () => {
    const f = fixture();
    await expect(f.rpc({ ...request, p_actor: "officer:other" })).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it("rejects supplied claims in RPC body", async () => {
    const f = fixture();
    await expect(
      f.rpc({ ...request, claims: { role: "service_role" } } as ScopedSourceRequest),
    ).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it("rejects signed-out session", async () => {
    const f = fixture();
    f.readSession.mockResolvedValue(null);
    await expect(f.rpc(request)).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it("rejects changed session subject", async () => {
    const f = fixture();
    f.readSession.mockResolvedValue({ subject: "officer:other", officerEpoch: 3 });
    await expect(f.rpc(request)).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it.each([undefined, 0, -1, 1.2, NaN, Infinity])(
    "rejects invalid officer epoch %s",
    async (epoch) => {
      const f = fixture();
      f.readSession.mockResolvedValue({ subject, officerEpoch: epoch });
      await expect(f.rpc(request)).rejects.toThrow();
      expect(f.execute).not.toHaveBeenCalled();
    },
  );
  it("withholds result after revocation while read was pending", async () => {
    const f = fixture();
    f.readSession.mockResolvedValueOnce({ subject, officerEpoch: 3 }).mockResolvedValueOnce(null);
    await expect(f.rpc(request)).rejects.toThrow();
    expect(f.execute).toHaveBeenCalledTimes(1);
  });
  it("withholds result after epoch changed", async () => {
    const f = fixture();
    f.readSession
      .mockResolvedValueOnce({ subject, officerEpoch: 3 })
      .mockResolvedValueOnce({ subject, officerEpoch: 4 });
    await expect(f.rpc(request)).rejects.toThrow();
  });
  it("revalidates every invocation without retries", async () => {
    const f = fixture();
    await f.rpc(request);
    f.readSession.mockResolvedValue(null);
    await expect(f.rpc(request)).rejects.toThrow();
    expect(f.execute).toHaveBeenCalledTimes(1);
  });
  it("freezes request and assertions before dispatcher receives them", async () => {
    const f = fixture();
    f.execute.mockImplementation(async () => {
      return { ok: true };
    });
    await f.rpc(request);
    const args = f.execute.mock.calls[0] as unknown as [object, object];
    expect(Object.isFrozen(args[0])).toBe(true);
    expect(Object.isFrozen(args[1])).toBe(true);
  });
  it("supports existing env identity without inventing officer epoch", async () => {
    const execute = vi.fn(async () => null);
    const rpc = bindExistingSessionScopedRpc("env:admin", {
      readSession: async () => ({ subject: "env:admin" }),
      execute,
    });
    await rpc({ ...request, p_actor: "env:admin" });
    expect(execute).toHaveBeenCalledWith(expect.anything(), {
      role: "authenticated",
      sub: "env:admin",
      clearance_subject: "env:admin",
    });
  });
  it("rejects environment session with injected officer epoch", async () => {
    const execute = vi.fn(async () => null);
    const rpc = bindExistingSessionScopedRpc("env:admin", {
      readSession: async () => ({ subject: "env:admin", officerEpoch: 1 }),
      execute,
    });
    await expect(rpc({ ...request, p_actor: "env:admin" })).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });
});
describe("existing application session resolver", () => {
  it("does not infer authenticated identity from an account's existence", async () => {
    mocks.accounts = [{ username: "admin", secure: false }];
    expect(await readExistingClearanceSession()).toBeNull();
  });
  it("returns verified environment identity", async () => {
    mocks.accounts = [{ username: "admin", secure: false }];
    mocks.jar.set("plain", "synthetic");
    mocks.validEnv = true;
    expect(await readExistingClearanceSession()).toEqual({ subject: "env:admin" });
  });
  it("rejects ambiguous plain and secure cookies", async () => {
    mocks.jar.set("plain", "a");
    mocks.jar.set("secure", "b");
    mocks.validEnv = true;
    expect(await readExistingClearanceSession()).toBeNull();
  });
  it("returns currently verified officer epoch", async () => {
    mocks.jar.set("plain", "synthetic");
    mocks.officer = { status: "valid", account: { id: "sample", sessionEpoch: 5 } };
    expect(await readExistingClearanceSession()).toEqual({ subject, officerEpoch: 5 });
  });
  it("does not swallow durable account unavailability", async () => {
    mocks.jar.set("plain", "synthetic");
    mocks.officer = { status: "unavailable", accountId: "sample" };
    await expect(readExistingClearanceSession()).rejects.toThrow("unavailable");
  });
  it("rejects ambiguous authenticated principals", async () => {
    mocks.accounts = [{ username: "admin", secure: false }];
    mocks.jar.set("plain", "synthetic");
    mocks.validEnv = true;
    mocks.officer = { status: "valid", account: { id: "sample", sessionEpoch: 1 } };
    expect(await readExistingClearanceSession()).toBeNull();
  });
  it("rejects wrong env account host", async () => {
    mocks.accounts = [{ username: "admin", secure: false }];
    mocks.jar.set("plain", "synthetic");
    mocks.validEnv = true;
    mocks.host = "wrong.invalid";
    expect(await readExistingClearanceSession()).toBeNull();
  });
});

describe("session-bound recovery observer", () => {
  const input = {
    p_case: "case",
    p_actor: subject,
    p_request: "request",
    p_digest: "a".repeat(64),
    p_expected_version: 0,
  };
  it("uses the same immutable assertion and pre/post checks for recovery reads", async () => {
    const f = fixture();
    const rpc = bindExistingSessionRecoveryRpc(subject, f);
    await rpc(input);
    expect(f.readSession).toHaveBeenCalledTimes(2);
    expect(f.execute).toHaveBeenCalledWith(
      input,
      expect.objectContaining({ clearance_session_epoch: "3" }),
    );
  });
  it("withholds recovery result after revocation", async () => {
    const f = fixture();
    f.readSession.mockResolvedValueOnce({ subject, officerEpoch: 3 }).mockResolvedValueOnce(null);
    await expect(bindExistingSessionRecoveryRpc(subject, f)(input)).rejects.toThrow();
  });
  it("rejects injected actor or mutation payload", async () => {
    const f = fixture();
    const rpc = bindExistingSessionRecoveryRpc(subject, f);
    await expect(rpc({ ...input, p_actor: "officer:other" })).rejects.toThrow();
    await expect(rpc({ ...input, action: "sign" } as typeof input)).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it.each(["A".repeat(64), "bad", null, ["a".repeat(64)]])(
    "rejects malformed digest %s",
    async (digest) => {
      const f = fixture();
      await expect(
        bindExistingSessionRecoveryRpc(subject, f)({ ...input, p_digest: digest } as typeof input),
      ).rejects.toThrow();
      expect(f.execute).not.toHaveBeenCalled();
    },
  );
  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
    "rejects invalid expected version %s",
    async (version) => {
      const f = fixture();
      await expect(
        bindExistingSessionRecoveryRpc(subject, f)({ ...input, p_expected_version: version }),
      ).rejects.toThrow();
      expect(f.execute).not.toHaveBeenCalled();
    },
  );
});

describe("transport object shape", () => {
  it("rejects an array carrying named scoped-request properties", async () => {
    const f = fixture();
    await expect(
      f.rpc(Object.assign([], request) as unknown as ScopedSourceRequest),
    ).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it("rejects an array carrying named recovery-request properties", async () => {
    const f = fixture();
    const value = {
      p_case: "case",
      p_actor: subject,
      p_request: "request",
      p_digest: "a".repeat(64),
      p_expected_version: 0,
    };
    await expect(
      bindExistingSessionRecoveryRpc(
        subject,
        f,
      )(Object.assign([], value) as unknown as typeof value),
    ).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
});
