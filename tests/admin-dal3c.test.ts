import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSection } from "../src/components/admin/ui/sections";
import type { AdminAccess } from "../src/server/admin/permissions";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

const nav = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));
vi.mock("next/navigation", () => nav);

const net = vi.hoisted(() => ({
  origin: "http://localhost:3002",
  host: "localhost:3002",
  officerToken: undefined as string | undefined,
  cookieName: "fte-local-admin",
  sets: [] as { name: string; value: string; options: Record<string, unknown> }[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    // Model the name actually issued for the configured origin (#94).
    get: (name: string) =>
      net.officerToken && name === net.cookieName ? { value: net.officerToken } : undefined,
    set: (name: string, value: string, options: Record<string, unknown>) => {
      net.sets.push({ name, value, options });
    },
    delete: vi.fn(),
  }),
  headers: async () => ({
    get: (name: string) => {
      if (name === "origin") return net.origin;
      if (name === "host") return net.host;
      if (name === "x-forwarded-for" || name === "x-real-ip") return null;
      return null;
    },
  }),
}));

const actorMock = vi.hoisted(() => ({
  actor: null as { actor: string; requestId: string } | null,
}));
vi.mock("@/server/admin/actor", () => ({
  resolveRequestId: () => "request-dal3c-test",
  normalizeIdempotencyKey: () => undefined,
  withIdempotencyKey: (ctx: unknown) => ctx,
  getAdminActor: async () => actorMock.actor,
}));

const ctx = { actor: "super-admin@example.test", requestId: "request-dal3c-test" };
const reasonCtx = { ...ctx, reason: "Correction for the September assembly review" };

function resetState(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteOfficerAccounts");
  net.sets.length = 0;
  net.officerToken = undefined;
  net.cookieName = "fte-local-admin";
  net.origin = "http://localhost:3002";
  net.host = "localhost:3002";
  actorMock.actor = null;
}

async function getStore() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  return getAdminStore();
}

async function enableCorrections() {
  const store = await getStore();
  const saved = await store.saveAdminSettings({ allowCorrections: true }, ctx);
  if (!saved.ok) throw new Error("Expected corrections to switch on.");
  return store;
}

async function officerToken(sections: string[]): Promise<string> {
  const mod = await import("../src/server/admin/admin-accounts");
  mod.__resetOfficerAccountsForTests();
  const invited = await mod.inviteAdmin({ email: "dal3c@vsu.edu.ph", sections }, ctx);
  if (!invited.ok) throw new Error("invite failed");
  const raw = invited.data.setupUrl.split("token=")[1] ?? "";
  const done = await mod.completeSetup(raw, "a-strong-passphrase-12");
  if (!done.ok) throw new Error("setup failed");
  return done.data.sessionToken;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  process.env.LOCAL_ADMIN_SESSION_SECRET = "d".repeat(64);
  resetState();
});

describe("B1 officer cookie policy", () => {
  it("uses the Secure __Host- cookie on https and the plain cookie on loopback http", async () => {
    const mod = await import("../src/lib/auth/officer-session");
    expect(
      mod.officerSessionCookieName({
        LOCAL_ADMIN_ORIGIN: "https://council.example.test",
      } as unknown as NodeJS.ProcessEnv),
    ).toBe("__Host-fte-local-admin");
    expect(
      mod.officerSessionCookieFlags({
        LOCAL_ADMIN_ORIGIN: "https://council.example.test",
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual({ name: "__Host-fte-local-admin", secure: true });
    expect(
      mod.officerSessionCookieName({
        LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
      } as unknown as NodeJS.ProcessEnv),
    ).toBe("fte-local-admin");
    expect(
      mod.officerSessionCookieFlags({
        LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual({ name: "fte-local-admin", secure: false });
  });
});

describe("B2 officer origin rule", () => {
  it("accepts the configured site origin and rejects foreign and loopback origins in production", async () => {
    process.env.LOCAL_ADMIN_USERNAME = "superadmin";
    process.env.LOCAL_ADMIN_PASSWORD_HASH = `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`;
    process.env.LOCAL_ADMIN_ORIGIN = "https://council.example.test";
    process.env.NEXT_PUBLIC_SITE_URL = "https://council.example.test";
    net.officerToken = await officerToken(["dashboard", "records"]);
    net.cookieName = "__Host-fte-local-admin";
    const { guardMutation } = await import("../src/server/admin/guard");
    net.origin = "https://council.example.test";
    net.host = "council.example.test";
    expect((await guardMutation("admin-records")).ok).toBe(true);
    net.origin = "https://evil.example.test";
    const foreign = await guardMutation("admin-records");
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.error.code).toBe("forbidden_origin");
    net.origin = "http://localhost:3002";
    net.host = "council.example.test";
    const loopback = await guardMutation("admin-records");
    expect(loopback.ok).toBe(false);
    if (!loopback.ok) expect(loopback.error.code).toBe("forbidden_origin");
    delete process.env.LOCAL_ADMIN_USERNAME;
    delete process.env.LOCAL_ADMIN_PASSWORD_HASH;
    delete process.env.LOCAL_ADMIN_ORIGIN;
    delete process.env.NEXT_PUBLIC_SITE_URL;
  });
});

describe("B3 setup clears the env identity", () => {
  it("completing setup clears both env cookie names and sets the officer name", async () => {
    process.env.LOCAL_ADMIN_ORIGIN = "http://localhost:3002";
    const accounts = await import("../src/server/admin/admin-accounts");
    accounts.__resetOfficerAccountsForTests();
    const invited = await accounts.inviteAdmin(
      { email: "fixation@vsu.edu.ph", sections: ["dashboard"] },
      ctx,
    );
    if (!invited.ok) throw new Error("invite failed");
    const raw = invited.data.setupUrl.split("token=")[1] ?? "";
    const { completeSetupAction } = await import("../src/server/admin/actions/access");
    const form = new FormData();
    form.set("token", raw);
    form.set("newPassword", "a-strong-passphrase-12");
    form.set("confirmPassword", "a-strong-passphrase-12");
    await expect(completeSetupAction("", form)).rejects.toThrow("redirect:/admin");
    const cleared = net.sets
      .filter((entry) => entry.options.maxAge === 0)
      .map((entry) => entry.name);
    expect(cleared).toContain("fte-local-admin");
    expect(cleared).toContain("__Host-fte-local-admin");
    delete process.env.LOCAL_ADMIN_ORIGIN;
  });
});

describe("FIX65code m2 exhaustive error mapping", () => {
  it("maps every AdminErrorCode on both routes with a 503 upstream fallback", async () => {
    const projects = await import("../app/api/admin/projects/route");
    const settings = await import("../app/api/admin/site-settings/route");
    const expected: Record<string, number> = {
      invalid_input: 400,
      not_found: 404,
      conflict: 409,
      upstream_error: 503,
      unauthorized: 401,
      forbidden: 403,
      forbidden_origin: 403,
      rate_limited: 429,
    };
    for (const [code, status] of Object.entries(expected)) {
      for (const fn of [projects.storeErrorResponse, settings.storeErrorResponse]) {
        const res = fn(code as never);
        expect(res.status).toBe(status);
        const body = (await res.json()) as { error: string };
        expect(typeof body.error).toBe("string");
      }
    }
    const fallback = projects.storeErrorResponse("never-happens" as never);
    expect(fallback.status).toBe(503);
    expect(((await fallback.json()) as { error: string }).error).toBe("upstream_error");
  });
});

describe("#05 corrections policy and conflicts", () => {
  it("never deletes expenses: they are voided, not deleted", async () => {
    const store = await enableCorrections();
    const deleted = await store.deleteEntity("expense", "OR-2026-041", reasonCtx);
    expect(deleted).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "Published expenses are voided, not deleted." },
    });
    const remaining = await store.listExpenses();
    expect(remaining.some((entry) => entry.receipt === "OR-2026-041")).toBe(true);
  });

  it("rejects stale corrections with a conflict", async () => {
    const store = await enableCorrections();
    const sandbox = await import("../src/server/admin/sandbox-store");
    sandbox.__resetEntityVersionsForTests();
    // M3: every correction carries the rendered version; stale replays fail.
    const seed = sandbox.readEntityVersion("expense", "OR-2026-041");
    if (!seed) throw new Error("Expected a seeded version.");
    const first = await store.correctEntity(
      "expense",
      "OR-2026-041",
      { description: "First correction pass" },
      { ...reasonCtx, expectedUpdatedAt: seed },
    );
    expect(first.ok).toBe(true);
    const fresh = sandbox.readEntityVersion("expense", "OR-2026-041");
    expect(typeof fresh).toBe("string");
    const second = await store.correctEntity(
      "expense",
      "OR-2026-041",
      { description: "Second correction pass" },
      { ...reasonCtx, expectedUpdatedAt: fresh ?? "" },
    );
    expect(second.ok).toBe(true);
    const stale = await store.correctEntity(
      "expense",
      "OR-2026-041",
      { description: "Stale correction pass" },
      { ...reasonCtx, expectedUpdatedAt: fresh ?? "" },
    );
    expect(stale).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "Someone changed this item. Reload and review." },
    });
  });

  it("hides Delete exactly where the policy forbids it", async () => {
    const { deletePolicy } = await import("../src/server/admin/delete-policy");
    expect(deletePolicy("expense", { status: "Published" }).allowed).toBe(false);
    expect(deletePolicy("record", { status: "Draft" }).allowed).toBe(true);
    expect(deletePolicy("record", { status: "Published" }).allowed).toBe(false);
    expect(deletePolicy("meeting", { attendanceCount: 0 }).allowed).toBe(true);
    expect(deletePolicy("meeting", { attendanceCount: 3 }).allowed).toBe(false);
    // L4: project and officer policy require explicit link evidence; missing
    // evidence means "not allowed".
    expect(
      deletePolicy("project", { status: "Proposed", published: false, hasLinkedExpenses: false })
        .allowed,
    ).toBe(true);
    expect(
      deletePolicy("project", {
        status: "Completed",
        detailsPublic: true,
        hasLinkedExpenses: false,
      }).allowed,
    ).toBe(false);
    // Legacy Completed rows with details_public NULL are public (H4).
    expect(deletePolicy("project", { status: "Completed", hasLinkedExpenses: false }).allowed).toBe(
      false,
    );
    expect(deletePolicy("project", { published: false }).allowed).toBe(false);
    expect(deletePolicy("officer", { attendanceCount: 0, hasAccount: false }).allowed).toBe(true);
    expect(deletePolicy("officer", {}).allowed).toBe(false);
    expect(deletePolicy("officer", { attendanceCount: 1 }).allowed).toBe(false);
  });
});

describe("#06 terms are super-admin-only and finance rules are explicit", () => {
  it("denies an attendance officer without Settings access a direct privacy-default write", async () => {
    vi.stubEnv("LOCAL_ADMIN_ORIGIN", "http://localhost:3002");
    net.officerToken = await officerToken(["dashboard", "event-attendance"]);
    const store = await getStore();
    const settings = await store.getSiteSettings();
    const { PUT } = await import("../app/api/admin/site-settings/route");
    const response = await PUT(
      new Request("http://localhost:3002/api/admin/site-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3002" },
        body: JSON.stringify({
          ...settings,
          attendancePrivacyNotice: {
            ...settings.attendancePrivacyNotice,
            version: "restricted-edit",
          },
        }),
      }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(await store.getSiteSettings()).toEqual(settings);
  });

  it("maps admin-terms to the super-admin rule while reads stay open", async () => {
    const { GUARD_NAMESPACE_SECTION } = await import("../src/server/admin/permissions");
    expect(GUARD_NAMESPACE_SECTION["admin-terms"]).toBe("super");
    process.env.LOCAL_ADMIN_ORIGIN = "http://localhost:3002";
    net.officerToken = await officerToken(["dashboard", "settings"]);
    const { guardMutation } = await import("../src/server/admin/guard");
    const terms = await guardMutation("admin-terms");
    expect(terms.ok).toBe(false);
    if (!terms.ok) expect(terms.error.code).toBe("forbidden");
    const settings = await guardMutation("site-settings");
    expect(settings.ok).toBe(true);
    const store = await getStore();
    await expect(store.listTerms()).resolves.toBeDefined();
    delete process.env.LOCAL_ADMIN_ORIGIN;
  });

  it("documents disjoint finance rules with a checked example", async () => {
    const finance = await import("../src/server/admin/finance");
    expect(finance.FINANCE_RULES.voidedCounts).toBe(false);
    expect(finance.FINANCE_RULES.approvedUnpublishedCounts).toBe(true);
    expect(finance.FINANCE_RULES.committedOverlapsSpent).toBe(false);
    const openingCents = 100000;
    const inflowCents = 50000;
    const committedCents = 20000;
    const expenses = [
      { amountCents: 10000, status: "Approved" as const },
      { amountCents: 5000, status: "Published" as const },
      { amountCents: 99999, status: "Voided" as const },
    ];
    const result = finance.computeTermFinance(
      expenses,
      { openingCents, inflowCents, committedCents },
      false,
    );
    expect(result.spentCents).toBe(15000);
    expect(result.balanceCents).toBe(openingCents + inflowCents - 15000 - committedCents);
    const live = await finance.getTermFinance();
    expect(live.balanceCents).toBe(
      live.openingCents + live.inflowCents - live.spentCents - live.committedCents,
    );
    const pub = await finance.getPublicFinance();
    expect(pub.spentCents).toBeLessThanOrEqual(live.spentCents);
  });

  it("allows a finance officer to publish terms' funds and denies a records-only officer", async () => {
    vi.stubEnv("LOCAL_ADMIN_ORIGIN", "http://localhost:3002");
    const { savePublicFundsAction } = await import("../src/server/admin/actions/public-funds");
    const { updateTag } = await import("next/cache");
    const store = await getStore();
    const term = await store.getCurrentTerm();
    const initial = await store.getPublicFunds(term.id);
    const form = new FormData();
    for (const [key, value] of Object.entries({
      termId: term.id,
      updatedAt: initial.updatedAt,
      openingCents: "125000",
      inflowCents: "20000",
      committedCents: "17000",
      spentMode: "manual",
      spentOverrideCents: "105000",
    }))
      form.set(key, value);
    await expect(savePublicFundsAction(form)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { spentNote: expect.any(String) } },
    });
    form.set("spentNote", "Includes reconciled late posting.");
    net.officerToken = await officerToken(["dashboard", "records"]);
    await expect(savePublicFundsAction(form)).resolves.toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    await expect(store.getPublicFunds(term.id)).resolves.toEqual(initial);
    net.officerToken = await officerToken(["dashboard", "finances"]);
    form.set("termId", "not-the-current-term");
    await expect(savePublicFundsAction(form)).resolves.toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    await expect(store.getPublicFunds(term.id)).resolves.toEqual(initial);
    form.set("termId", term.id);
    const first = await savePublicFundsAction(form);
    expect(first).toMatchObject({
      ok: true,
      data: {
        termId: term.id,
        openingCents: 12_500_000,
        inflowCents: 2_000_000,
        committedCents: 1_700_000,
        spentOverrideCents: 10_500_000,
        spentNote: "Includes reconciled late posting.",
      },
    });
    expect(updateTag).toHaveBeenCalledWith("public-finances");
    form.set("openingCents", "150000");
    await expect(savePublicFundsAction(form)).resolves.toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    const audit = (await store.listAudit(20)).filter((entry) => entry.entityType === "term_funds");
    expect(audit).toMatchObject([
      {
        actor: "dal3c@vsu.edu.ph",
        action: "term_funds.update",
        entityId: term.id,
        before: initial,
        after: { openingCents: 12_500_000 },
      },
    ]);
    await expect(store.getPublicFunds(term.id)).resolves.toEqual(first.ok && first.data);
  });
});

describe("#15 dashboard respects permissions", () => {
  it("withholds finance, messages and officers from a records-only officer", async () => {
    const dashboard = await import("../src/server/admin/dashboard");
    const access: AdminAccess = {
      isSuperAdmin: false,
      sections: ["dashboard", "records"],
      email: "guard@vsu.edu.ph",
      displayName: "Guard",
    };
    const snapshot = await dashboard.getDashboardData(access);
    expect(snapshot.finance).toBeNull();
    expect(snapshot.messages).toBeNull();
    expect(snapshot.officers).toBeNull();
    expect(snapshot.sections).toEqual(["dashboard", "records"]);
    const mixed = [
      { action: "record.create", entityType: "official_record" },
      { action: "expense.update", entityType: "expense" },
      { action: "account.invite", entityType: "account" },
    ];
    expect(dashboard.filterAuditByAccess(mixed, access)).toHaveLength(1);
    const superAccess = {
      ...access,
      isSuperAdmin: true,
      sections: [
        "dashboard",
        "messages",
        "projects",
        "finances",
        "records",
        "meetings",
        "officers",
        "settings",
      ] as AdminSection[],
    };
    expect(dashboard.filterAuditByAccess(mixed, superAccess)).toHaveLength(3);
  });
});

describe("#16 access lifecycle", () => {
  it("blocks turning off your own access and requires a reason to revoke", async () => {
    const mod = await import("../src/server/admin/admin-accounts");
    mod.__resetOfficerAccountsForTests();
    const invited = await mod.inviteAdmin(
      { email: "lifecycle@vsu.edu.ph", sections: ["dashboard"] },
      ctx,
    );
    if (!invited.ok) throw new Error("invite failed");
    expect(invited.data.emailStatus).toBe("test_mode");
    expect(typeof invited.data.account.inviteExpiresAt).toBe("string");
    expect(invited.data.account.state).toBe("invited");
    const id = invited.data.account.id;
    const reviewed = { ...ctx, expectedUpdatedAt: invited.data.account.updatedAt };
    const self = await mod.updateAdminAccess(
      id,
      { active: false },
      { ...reviewed, actor: "lifecycle@vsu.edu.ph", reason: "Leaving the council soon" },
    );
    expect(self).toMatchObject({ ok: false, error: { code: "forbidden" } });
    const noReason = await mod.updateAdminAccess(id, { active: false }, reviewed);
    expect(noReason).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    const off = await mod.updateAdminAccess(
      id,
      { active: false },
      { ...reviewed, reason: "Graduated this semester" },
    );
    expect(off.ok).toBe(true);
    if (off.ok) expect(off.data.state).toBe("off");
  });
});

describe("#17 email in test mode", () => {
  it("never calls the provider for invites, tests, replies and notifications", async () => {
    const calls: unknown[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (...args: unknown[]) => {
      calls.push(args);
      throw new Error("provider must not be called");
    }) as unknown as typeof fetch;
    try {
      const email = await import("../src/server/admin/email");
      email.__resetEmailForTests();
      const keyed = await email.saveEmailSettings(
        { notifyOnFeedback: false },
        "re_dal3c_testkey_0123456789",
        ctx,
      );
      expect(keyed.ok).toBe(true);
      const accounts = await import("../src/server/admin/admin-accounts");
      accounts.__resetOfficerAccountsForTests();
      const invited = await accounts.inviteAdmin(
        { email: "nomail@vsu.edu.ph", sections: ["dashboard"] },
        ctx,
      );
      expect(invited.ok).toBe(true);
      if (invited.ok) expect(invited.data.emailStatus).toBe("test_mode");
      const tested = await email.sendTestEmail("super-admin@example.test", ctx);
      expect(tested.ok).toBe(true);
      const replied = await email.sendEmail({
        to: "reader@vsu.edu.ph",
        subject: "Re: feedback",
        text: "Thanks for writing.",
      });
      expect(replied.ok).toBe(true);
      const feedback = await import("../src/server/admin/feedback");
      const notified = await feedback.notifyFeedbackReceived({
        id: "FB-TEST",
        sender: "Anon",
        topic: "Suggestion",
        message: "More water stations.",
        status: "New",
        date: "Sep 29, 2026",
      });
      expect(notified).toBeUndefined();
      expect(calls).toHaveLength(0);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("tracks test status and requires confirmation to remove the key", async () => {
    const email = await import("../src/server/admin/email");
    email.__resetEmailForTests();
    expect((await email.getEmailTestStatus()).state).toBe("not_configured");
    const denied = await email.removeEmailKey(ctx, false);
    expect(denied).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    const keyed = await email.saveEmailSettings(
      { notifyOnFeedback: false },
      "re_dal3c_testkey_0123456789",
      ctx,
    );
    expect(keyed.ok).toBe(true);
    expect((await email.getEmailTestStatus()).state).toBe("configured_untested");
    const tested = await email.sendTestEmail("super-admin@example.test", ctx);
    expect(tested.ok).toBe(true);
    if (tested.ok) expect(tested.data.state).toBe("test_succeeded");
  });
});

describe("#18 history paging", () => {
  it("pages newest-first with a before cursor and resolves display names", async () => {
    const store = await enableCorrections();
    const history = await import("../src/server/admin/history");
    expect(history.resolveActorDisplayName("")).toBe("Unknown admin");
    expect(history.resolveActorDisplayName("  ")).toBe("Unknown admin");
    for (let index = 0; index < 23; index += 1) {
      const sandbox = await import("../src/server/admin/sandbox-store");
      const version = sandbox.readEntityVersion("expense", "OR-2026-041");
      if (!version) throw new Error("Expected a seeded version.");
      const result = await store.correctEntity(
        "expense",
        "OR-2026-041",
        { description: `History seed entry ${index}` },
        { ...reasonCtx, expectedUpdatedAt: version },
      );
      expect(result.ok).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const page1 = await store.listEntityHistoryPage("expense", "OR-2026-041", { limit: 10 });
    expect(page1.events).toHaveLength(10);
    expect(page1.hasOlder).toBe(true);
    expect(page1.events[0]?.actorDisplayName).toBe("Super Admin");
    const cursor = page1.events[page1.events.length - 1]?.at ?? "";
    const page2 = await store.listEntityHistoryPage("expense", "OR-2026-041", {
      limit: 10,
      before: cursor,
    });
    expect(page2.events).toHaveLength(10);
    expect(page2.hasOlder).toBe(true);
    const cursor2 = page2.events[page2.events.length - 1]?.at ?? "";
    const page3 = await store.listEntityHistoryPage("expense", "OR-2026-041", {
      limit: 10,
      before: cursor2,
    });
    expect(page3.events).toHaveLength(3);
    expect(page3.hasOlder).toBe(false);
  });
});

describe("FIX65code m6 upstream mapping", () => {
  it("keeps real 409 conflicts at conflict and maps unparseable bodies to upstream_error", async () => {
    const { mapRestStatusToAdminCode } = await import("../src/server/admin/supabase-store");
    expect(mapRestStatusToAdminCode(409)).toBe("conflict");
    expect(mapRestStatusToAdminCode(500)).toBe("upstream_error");
    process.env.SUPABASE_URL = "https://supabase.example.test";
    process.env.SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
    const original = globalThis.fetch;
    const currentRow = {
      id: "FB-001",
      sender: "Sender",
      topic: "Question",
      message: "Please follow up.",
      status: "New",
      created_at: "2026-09-28T00:00:00.000Z",
      internal_notes: [],
      updated_at: "2026-10-03T08:00:00.000Z",
    };
    // Lane DAL4: every status write pre-reads the row, so each call consumes
    // a check body and (when it gets that far) a patch body.
    const bodies: unknown[] = [[currentRow], [{ unexpected: true }], [], [currentRow], [123]];
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => bodies.shift() ?? [],
    })) as unknown as typeof fetch;
    try {
      const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
      const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
      const versioned = { ...ctx, expectedUpdatedAt: "2026-10-03T08:00:00.000Z" };
      const garbled = await store.setMessageStatus("FB-001", "In review", versioned);
      expect(garbled).toMatchObject({ ok: false, error: { code: "upstream_error" } });
      const missing = await store.setMessageStatus("FB-001", "In review", versioned);
      expect(missing).toMatchObject({ ok: false, error: { code: "not_found" } });
      // A non-record element is equally unparseable: oneRow yields null on
      // non-empty data, which must also map to upstream_error, never 409.
      const nonRecord = await store.setMessageStatus("FB-001", "In review", versioned);
      expect(nonRecord).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    } finally {
      globalThis.fetch = original;
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_ANON_KEY;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
  });
});
