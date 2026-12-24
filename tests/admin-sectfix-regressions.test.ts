import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

process.env.LOCAL_ADMIN_SESSION_SECRET = "c".repeat(64);

const CTX = { actor: "super-admin@example.test", requestId: "request-sectfix" };

function stubLiveEnv() {
  vi.stubEnv("SUPABASE_URL", "https://database.example.invalid");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://database.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-key");
}

function stubSandboxEnv() {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
}

async function accounts() {
  return import("../src/server/admin/admin-accounts");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  process.env.LOCAL_ADMIN_SESSION_SECRET = "c".repeat(64);
});

describe("SECFIX H2: concurrent access-off and invite resend", () => {
  it("ends Off with no claimable invite and exactly one conflicting write", async () => {
    stubLiveEnv();
    const stamp = "2026-10-01T01:00:00.000Z";
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(stamp));
    const mod = await accounts();
    const db: Record<string, unknown> = {
      id: "00000000-0000-4000-8000-000000000001",
      email: "officer@example.invalid",
      council_id: "fte-ssc",
      sections: ["dashboard"],
      active: true,
      session_epoch: 1,
      password_hash: null,
      setup_token_hash: " predecessor ",
      setup_expires_at: new Date(Date.now() + 3600_000).toISOString(),
      created_at: stamp,
      updated_at: stamp,
      version: 1,
    };
    const seen: { method: string; url: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: { method?: string; body?: string }) => {
        const raw = String(url);
        seen.push({ method: init.method ?? "GET", url: raw });
        if (!raw.includes("/rest/v1/")) return Response.json({});
        if ((init.method ?? "GET") === "GET") {
          // Faithful PostgREST stand-in: the duplicate-check query filters by
          // email; anything else reads the single row.
          const emailMatch = /email=eq\.([^&]*)/.exec(raw);
          if (emailMatch && decodeURIComponent(emailMatch[1]) !== db.email) {
            return Response.json([]);
          }
          return Response.json([{ ...db }]);
        }
        const body = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
        if (raw.includes("/rpc/")) {
          // Version-aware stand-in for the new database function: a stale
          // generation commits nothing, exactly like the SQL predicate.
          const account = (body.p_account ?? {}) as Record<string, unknown>;
          const expected = body.p_expected_version as number | null;
          if (expected === null || expected === undefined) {
            Object.assign(db, account, { version: 1, updated_at: stamp });
            return Response.json([{ ...db }]);
          }
          if (expected !== db.version) return Response.json([]);
          Object.assign(db, account, {
            version: (db.version as number) + 1,
            updated_at: stamp,
          });
          return Response.json([{ ...db }]);
        }
        const u = new URL(raw);
        const expected = u.searchParams.get("updated_at")?.slice(3);
        if (expected !== db.updated_at) return Response.json([]);
        Object.assign(db, body);
        return Response.json([{ ...db }]);
      }),
    );
    const invited = await mod.inviteAdmin(
      { email: "new-officer@example.invalid", sections: ["dashboard"] },
      CTX,
    );
    expect(invited.ok).toBe(true);
    const target = invited.ok ? invited.data.account.id : "missing";
    const [first, second] = await Promise.all([
      mod.updateAdminAccess(
        target,
        { active: false, sections: ["dashboard"] },
        { ...CTX, expectedUpdatedAt: stamp, reason: "Role ended; access revoked." },
      ),
      mod.resendInvite(target, { ...CTX, expectedUpdatedAt: stamp }),
    ]);
    const outcomes = [first, second];
    expect(outcomes.filter((entry) => entry.ok)).toHaveLength(1);
    expect(outcomes.some((entry) => !entry.ok)).toBe(true);
    expect(db.active).toBe(false);
    expect(db.setup_token_hash).toBeNull();
    const setup = await mod.completeSetup("00000000-0000-4000-8000-000000000099", "nope");
    expect(setup.ok).toBe(false);
  });
});

describe("SECFIX H4: default-public Completed project cannot be deleted", () => {
  it("refuses the policy for null detail visibility with published false", async () => {
    const policy = await import("../src/server/admin/delete-policy");
    const verdict = policy.deletePolicy("project", {
      status: "Completed",
      detailsPublic: null,
      published: false,
      hasLinkedExpenses: false,
    });
    expect(verdict.allowed).toBe(false);
  });

  it("sends no DELETE request for the live null-visibility Completed row", async () => {
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://database.example.invalid", "synthetic");
    const calls: { method: string; url: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: { method?: string }) => {
        calls.push({ method: init?.method ?? "GET", url: String(url) });
        return Response.json([
          { id: "legacy", status: "Completed", details_public: null, details: {} },
        ]);
      }),
    );
    store.getAdminSettings = async () => ({ allowCorrections: true }) as never;
    (store as unknown as Record<string, unknown>).currentTermId = async () => "term";
    const deleted = await store.deleteEntity("project", "legacy", {
      ...CTX,
      reason: "Synthetic deletion reason for the regression test.",
      expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
    });
    expect(deleted.ok).toBe(false);
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
    expect(calls.some((call) => String(call.url).includes("admin_delete_project"))).toBe(false);
  });
});

describe("SECFIX M1: failed revocation fails closed", () => {
  it("rejects the copied officer session after a confirmed durable epoch bump", async () => {
    stubLiveEnv();
    const mod = await accounts();
    const row = {
      id: "00000000-0000-4000-8000-000000000002",
      email: "copied@example.invalid",
      council_id: "fte-ssc",
      sections: ["dashboard"],
      active: true,
      session_epoch: 1,
      password_hash: null,
      setup_token_hash: null,
      setup_expires_at: null,
      created_at: "2026-10-01T00:00:00.000Z",
      updated_at: "2026-10-01T00:00:00.000Z",
    };
    let revoked = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: { method?: string; body?: string }) => {
        if (!String(url).includes("/rest/v1/")) return Response.json({});
        if ((init?.method ?? "GET") === "GET")
          return Response.json([
            { ...row, session_epoch: revoked ? 2 : 1, version: revoked ? 2 : 1 },
          ]);
        if (String(url).includes("/rpc/admin_save_officer_account")) {
          revoked = true;
          return Response.json([{ ...row, session_epoch: 2, version: 2 }]);
        }
        return Response.json([]);
      }),
    );
    const { issueOfficerSession } = await import("../src/lib/auth/officer-session");
    const session = await issueOfficerSession(row.id, row.session_epoch);
    expect(session).not.toBeNull();
    expect(await mod.resolveOfficerSession(session ?? "")).not.toBeNull();
    const revokedResult = await mod.revokeOfficerSessions(row.id);
    expect(revokedResult.ok).toBe(true);
    const resolved = await mod.resolveOfficerSession(session ?? "");
    expect(resolved).toBeNull();
  });

  it("reports an error when the durable revocation cannot be confirmed", async () => {
    stubLiveEnv();
    const mod = await accounts();
    const row = {
      id: "00000000-0000-4000-8000-000000000003",
      email: "unconfirmed@example.invalid",
      council_id: "fte-ssc",
      version: 1,
      sections: ["dashboard"],
      active: true,
      session_epoch: 1,
      password_hash: null,
      setup_token_hash: null,
      setup_expires_at: null,
      created_at: "2026-10-01T00:00:00.000Z",
      updated_at: "2026-10-01T00:00:00.000Z",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown) => {
        if (!String(url).includes("/rest/v1/")) return Response.json({});
        if (String(url).includes("/rpc/")) return Response.json([]);
        return Response.json([{ ...row }]);
      }),
    );
    const result = await mod.revokeOfficerSessions(row.id);
    expect(result.ok).toBe(false);
  });
});

describe("SECFIX M3: stale project edit conflicts on the RPC path", () => {
  it("returns a conflict and changes nothing for a stale version", async () => {
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://database.example.invalid", "synthetic");
    const bodies: Record<string, unknown>[] = [];
    const live: Record<string, unknown> = {
      id: "project",
      slug: "project",
      name: "Current",
      status: "Proposed",
      published: false,
      summary: "Synthetic",
      details: {},
      updated_at: "2026-09-30T00:00:00.000Z",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: { method?: string; body?: string }) => {
        const raw = String(url);
        if (!raw.includes("/rest/v1/")) return Response.json({});
        if ((init?.method ?? "GET") === "GET") return Response.json([{ ...live }]);
        const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
        if (raw.includes("/rpc/admin_update_project")) {
          bodies.push(body);
          if (!("p_expected_updated_at" in body)) return Response.json([{ ...live }]);
          if (body.p_expected_updated_at !== live.updated_at) return Response.json([]);
          return Response.json([{ ...live, ...(body.p_patch as object) }]);
        }
        return Response.json([{ ...live }]);
      }),
    );
    store.getAdminSettings = async () => ({ allowCorrections: true }) as never;
    (store as unknown as Record<string, unknown>).currentTermId = async () => "term";
    const result = await store.correctEntity(
      "project",
      "project",
      { name: "Changed" },
      {
        ...CTX,
        reason: "Synthetic correction reason for the regression test.",
        expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("conflict");
    expect(bodies.length).toBe(1);
    expect(bodies[0]).toMatchObject({ p_expected_updated_at: "2000-01-01T00:00:00.000Z" });
    expect(live.name).toBe("Current");
  });
});

describe("SECFIX M6: no account or email change without its audit", () => {
  it("rolls back a sandbox invite when the audit append fails", async () => {
    stubSandboxEnv();
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const store = getAdminStore();
    const spy = vi.spyOn(store, "appendAudit").mockRejectedValue(new Error("audit outage"));
    try {
      const result = await mod.inviteAdmin(
        { email: "audit@example.invalid", sections: ["dashboard"] },
        CTX,
      );
      expect(result.ok).toBe(false);
      expect(await mod.listAdminAccounts()).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  it("rolls back sandbox access, resend and revoke writes when the audit fails", async () => {
    stubSandboxEnv();
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    const invited = await mod.inviteAdmin(
      { email: "rollback@example.invalid", sections: ["dashboard"] },
      CTX,
    );
    expect(invited.ok).toBe(true);
    const id = invited.ok ? invited.data.account.id : "missing";
    const before = await mod.listAdminAccounts();
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const store = getAdminStore();
    const spy = vi.spyOn(store, "appendAudit").mockRejectedValue(new Error("audit outage"));
    try {
      const changed = await mod.updateAdminAccess(
        id,
        { active: false, sections: ["dashboard"] },
        {
          ...CTX,
          expectedUpdatedAt: before[0].updatedAt,
          reason: "Synthetic rollback reason for tests.",
        },
      );
      expect(changed.ok).toBe(false);
      const resent = await mod.resendInvite(id, { ...CTX, expectedUpdatedAt: before[0].updatedAt });
      expect(resent.ok).toBe(false);
      await mod.revokeOfficerSessions(id);
      expect(await mod.listAdminAccounts()).toEqual(before);
    } finally {
      spy.mockRestore();
    }
  });

  it("rolls back a sandbox email-settings save when the audit fails", async () => {
    stubSandboxEnv();
    const email = await import("../src/server/admin/email");
    email.__resetEmailForTests();
    const baseline = await email.getEmailSettings();
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const store = getAdminStore();
    const spy = vi.spyOn(store, "appendAudit").mockRejectedValue(new Error("audit outage"));
    try {
      const result = await email.saveEmailSettings(
        { emailFrom: "council@example.invalid" },
        undefined,
        CTX,
      );
      expect(result.ok).toBe(false);
      expect(await email.getEmailSettings()).toEqual(baseline);
    } finally {
      spy.mockRestore();
    }
  });

  it("commits a live invite and its audit in one request", async () => {
    stubLiveEnv();
    const mod = await accounts();
    const posts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: { method?: string; body?: string }) => {
        const raw = String(url);
        if (!raw.includes("/rest/v1/")) return Response.json({});
        if ((init?.method ?? "GET") === "GET") return Response.json([]);
        if ((init?.method ?? "GET") === "POST" && raw.includes("/rest/v1/")) {
          posts.push(raw);
          return Response.json([], { status: 503 });
        }
        return Response.json([]);
      }),
    );
    const result = await mod.inviteAdmin(
      { email: "live-audit@example.invalid", sections: ["dashboard"] },
      CTX,
    );
    expect(result.ok).toBe(false);
    const mutations = posts.filter((path) => path.includes("/rest/v1/"));
    expect(mutations).toHaveLength(1);
    expect(mutations[0]).toContain("/rpc/");
  });

  it("rolls back a sandbox email-key removal when the audit fails", async () => {
    stubSandboxEnv();
    const email = await import("../src/server/admin/email");
    email.__resetEmailForTests();
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const store = getAdminStore();
    const spy = vi.spyOn(store, "appendAudit").mockRejectedValue(new Error("audit outage"));
    try {
      const result = await email.removeEmailKey(CTX, true);
      expect(result.ok).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  const savedAt = "2026-10-01T01:02:03.000Z";
  async function saveAccess(reply?: { council_id: string | undefined }) {
    stubLiveEnv();
    const mod = await accounts();
    const stamp = "2026-10-01T01:00:00.000Z";
    const db: Record<string, unknown> = {
      id: "00000000-0000-4000-8000-000000000003",
      email: "atomic@example.invalid",
      council_id: "fte-ssc",
      sections: ["dashboard"],
      active: true,
      session_epoch: 1,
      password_hash: null,
      setup_token_hash: null,
      setup_expires_at: null,
      created_at: stamp,
      updated_at: stamp,
      version: 4,
    };
    const mutations: Array<{ method: string; url: string; body: unknown }> = [];
    const saveUrl = "https://database.example.invalid/rest/v1/rpc/admin_save_officer_account";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
        const raw = String(url);
        if (!raw.includes("/rest/v1/")) return Response.json({});
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "GET") return Response.json([{ ...db }]);
        const mutation = { method, url: raw, body: null as unknown };
        mutations.push(mutation);
        if (init?.body) mutation.body = JSON.parse(init.body) as unknown;
        if (raw !== saveUrl || method !== "POST") return Response.json([], { status: 500 });
        if (!reply) return Response.json([], { status: 503 });
        return Response.json([
          { ...db, ...reply, active: false, session_epoch: 2, version: 5, updated_at: savedAt },
        ]);
      }),
    );
    const result = await mod.updateAdminAccess(
      db.id as string,
      { active: false, sections: ["dashboard"] },
      { ...CTX, expectedUpdatedAt: stamp, reason: "Synthetic atomicity probe reason." },
    );
    expect(mutations).toMatchObject([
      {
        method: "POST",
        url: saveUrl,
        body: {
          p_expected_version: 4,
          p_action: "account.access",
          p_account: { id: db.id, council_id: "fte-ssc", active: false, session_epoch: 2 },
        },
      },
    ]);
    return { result, db };
  }

  it("reports an upstream error when the access save returns 503", async () => {
    const { result } = await saveAccess();
    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    expect(result).not.toHaveProperty("data");
  });

  it("exposes the confirmed timestamp of a local access save", async () => {
    const { result, db } = await saveAccess({ council_id: "fte-ssc" });
    expect(result).toMatchObject({
      ok: true,
      data: { id: db.id, active: false, sessionEpoch: 2, updatedAt: savedAt },
    });
  });

  it.each(["other-council", undefined])(
    "rejects an access save returned with council %s",
    async (council_id) => {
      const { result } = await saveAccess({ council_id });
      expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
      expect(result).not.toHaveProperty("data");
    },
  );

  it("commits a live email-settings save and its audit in one request", async () => {
    stubLiveEnv();
    const email = await import("../src/server/admin/email");
    email.__resetEmailForTests();
    const settingsRow = {
      council_id: "fte-ssc",
      email_from: "council@example.invalid",
      email_notify_to: [],
      notify_on_feedback: false,
      allow_email_replies: false,
      ask_email_on_feedback: false,
    };
    const posts: string[] = [];
    let failAudit = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: { method?: string; body?: string }) => {
        const raw = String(url);
        if (!raw.includes("/rest/v1/")) return Response.json({});
        if ((init?.method ?? "GET") === "GET") return Response.json([{ ...settingsRow }]);
        if (raw.includes("/rpc/")) {
          posts.push(raw);
          if (failAudit) return Response.json([], { status: 503 });
          return Response.json([{ ...settingsRow }]);
        }
        return Response.json([]);
      }),
    );
    const failed = await email.saveEmailSettings(
      { emailFrom: "board@example.invalid" },
      undefined,
      CTX,
    );
    expect(failed.ok).toBe(false);
    expect(posts.filter((path) => path.includes("/rpc/"))).toHaveLength(1);
    failAudit = false;
    const saved = await email.saveEmailSettings(
      { emailFrom: "board@example.invalid" },
      undefined,
      CTX,
    );
    expect(saved.ok).toBe(true);
  });
});

describe("SECFIX M7: feedback limit is per client", () => {
  it("accepts another client after five submissions from the first", async () => {
    const feedback = await import("../src/server/admin/feedback");
    feedback.__resetFeedbackThrottleForTests();
    const first = "192.0.2.10";
    for (let index = 0; index < 5; index += 1) {
      expect(feedback.checkFeedbackRate(`ip:${first}`, 1000)).toBe(true);
    }
    expect(feedback.checkFeedbackRate("ip:192.0.2.11", 1000)).toBe(true);
  });

  it("does not let the shared fallback bucket deny ordinary users", async () => {
    const feedback = await import("../src/server/admin/feedback");
    feedback.__resetFeedbackThrottleForTests();
    for (let index = 0; index < 5; index += 1) {
      expect(feedback.checkFeedbackRate("direct", 1000)).toBe(true);
    }
    expect(feedback.checkFeedbackRate("direct", 1000)).toBe(true);
  });
});

describe("SECFIX M8: invalid attendance writes nothing live", () => {
  it("validates before any write and returns invalid input", async () => {
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://database.example.invalid", "synthetic");
    let mutations = 0;
    store.updateMeeting = (async () => {
      mutations += 1;
      return { ok: false, error: { code: "upstream_error", message: "must not be called" } };
    }) as never;
    store.getAdminSettings = async () => ({ allowCorrections: true }) as never;
    (store as unknown as Record<string, unknown>).currentTermId = async () => "term";
    const result = await store.correctEntity(
      "meeting",
      "MEET-2026-001",
      { title: "New Title", attendance: "not-an-array" },
      {
        ...CTX,
        reason: "Synthetic correction reason for the regression test.",
        expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("invalid_input");
    expect(mutations).toBe(0);
  });
});

describe("SECFIX fix round 2: ordering, preservation and mandatory CAS", () => {
  it("H2 reverse order (resend first) ends Off with no claimable invite", async () => {
    const { __resetOfficerAccountsForTests } = await import("../src/server/admin/admin-accounts");
    __resetOfficerAccountsForTests();
    const mod = await import("../src/server/admin/admin-accounts");
    const invited = await mod.inviteAdmin(
      { email: "reverse@example.invalid", sections: ["dashboard"] },
      {
        actor: "super-admin@example.test",
        requestId: "h2-reverse-invite",
        reason: "H2 reverse ordering probe.",
      },
    );
    expect(invited.ok).toBe(true);
    if (!invited.ok) return;
    const id = invited.data.account.id;
    // Resend first, then access-off: the single mutation queue serializes
    // them, so exactly one outcome is Off with no token and the other
    // conflicts or is refused.
    const resendFirst = await mod.resendInvite(id, {
      actor: "super-admin@example.test",
      requestId: "h2-reverse-resend",
      expectedUpdatedAt: invited.data.account.updatedAt,
      reason: "H2 reverse resend probe.",
    });
    const offSecond = await mod.updateAdminAccess(
      id,
      { active: false },
      {
        actor: "super-admin@example.test",
        requestId: "h2-reverse-off",
        expectedUpdatedAt: resendFirst.ok
          ? resendFirst.data.account.updatedAt
          : invited.data.account.updatedAt,
        reason: "H2 reverse off probe, 10+ chars.",
      },
    );
    expect(offSecond.ok).toBe(true);
    const accounts = await mod.listAdminAccounts();
    const row = accounts.find((entry) => entry.id === id);
    expect(row?.active).toBe(false);
    // The winner turned access off; resend either won first (then off cleared
    // its token) or conflicted. Either way no claimable token may remain.
    const { peekSetupToken } = await import("../src/server/admin/admin-accounts");
    const claimable = resendFirst.ok
      ? await peekSetupToken(
          (resendFirst as unknown as { data: { setupUrl: string } }).data.setupUrl.split(
            "token=",
          )[1] ?? "",
        )
      : { valid: false };
    expect(claimable.valid).toBe(false);
  });

  it("M6 concurrent invite + access-off with failing audit leaves no partial invite", async () => {
    const { __resetOfficerAccountsForTests } = await import("../src/server/admin/admin-accounts");
    __resetOfficerAccountsForTests();
    const store = (await import("../src/server/admin/get-store")).getAdminStore();
    const audit = store.appendAudit;
    store.appendAudit = async () => {
      throw new Error("audit outage");
    };
    try {
      const mod = await import("../src/server/admin/admin-accounts");
      const first = await mod.inviteAdmin(
        { email: "race@example.invalid", sections: ["dashboard"] },
        { actor: "super-admin@example.test", requestId: "m6-race-1", reason: "M6 race probe one." },
      );
      const second = await mod.inviteAdmin(
        { email: "race@example.invalid", sections: ["dashboard"] },
        { actor: "super-admin@example.test", requestId: "m6-race-2", reason: "M6 race probe two." },
      );
      expect(first.ok).toBe(false);
      expect(second.ok).toBe(false);
      expect(await mod.listAdminAccounts()).toHaveLength(0);
    } finally {
      store.appendAudit = audit;
    }
  });

  it("M6 failed key removal preserves a saved key", async () => {
    stubSandboxEnv();
    const email = await import("../src/server/admin/email");
    email.__resetEmailForTests();
    const store = (await import("../src/server/admin/get-store")).getAdminStore();
    const saved = await email.saveEmailSettings(
      { emailFrom: "key-saved@example.invalid", emailNotifyTo: ["key-saved@example.invalid"] },
      "re-key-12345678901234567890abcdef",
      { actor: "super-admin@example.test", requestId: "m6-key-save" },
    );
    expect(saved.ok).toBe(true);
    const audit = store.appendAudit;
    store.appendAudit = async () => {
      throw new Error("audit outage");
    };
    try {
      const removed = await email.removeEmailKey(
        { actor: "super-admin@example.test", requestId: "m6-key-remove" },
        true,
      );
      expect(removed.ok).toBe(false);
    } finally {
      store.appendAudit = audit;
    }
    const after = await email.getEmailSettings();
    expect(after.keyConfigured).toBe(true);
    expect(after.emailFrom).toBe("key-saved@example.invalid");
  });

  it("M7 rejected per-client attempts do not consume global capacity", async () => {
    const { checkFeedbackRate, __resetFeedbackThrottleForTests } =
      await import("../src/server/admin/feedback");
    __resetFeedbackThrottleForTests();
    const now = Date.now();
    for (let i = 0; i < 5; i += 1) expect(checkFeedbackRate("trusted-a", now)).toBe(true);
    expect(checkFeedbackRate("trusted-a", now)).toBe(false);
    expect(checkFeedbackRate("trusted-a", now)).toBe(false);
    // Two extra rejections must not exhaust the 300/minute global ceiling:
    // 295 fresh clients still pass.
    for (let i = 0; i < 295; i += 1) expect(checkFeedbackRate(`fresh-${i}`, now)).toBe(true);
  });

  it("M3 NULL version is rejected for corrections and direct edits", async () => {
    stubSandboxEnv();
    const store = (await import("../src/server/admin/get-store")).getAdminStore();
    await (
      store as unknown as { saveAdminSettings: (patch: unknown, ctx: unknown) => Promise<unknown> }
    ).saveAdminSettings(
      { allowCorrections: true },
      { actor: "super-admin@example.test", requestId: "m3-null-setup" },
    );
    const noVersion = { actor: "super-admin@example.test", requestId: "m3-null" } as never;
    const corrected = await store.correctEntity("project", "p1", { name: "x" }, noVersion);
    expect(corrected.ok).toBe(false);
    if (!corrected.ok) expect(corrected.error.code).toBe("invalid_input");
    // Live direct edits enforce the same mandatory CAS at the store boundary;
    // the check runs before any network, so no fetch mock is needed.
    stubLiveEnv();
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const live = new SupabaseAdminStore(
      "https://database.example.invalid",
      "synthetic-service-key",
    );
    const direct = await live.updateProject("p1", { name: "x" } as never, noVersion);
    expect(direct.ok).toBe(false);
    if (!direct.ok) expect(direct.error.code).toBe("invalid_input");
  });
});
