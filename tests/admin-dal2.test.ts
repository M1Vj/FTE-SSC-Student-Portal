import { beforeEach, describe, expect, it, vi } from "vitest";

const actionMocks = vi.hoisted(() => ({
  guardMutation: vi.fn(async () => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { actor: "admin@example.test", requestId: "request-action" },
  })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: actionMocks.guardMutation }));

const cookieSets = vi.hoisted(() => ({
  sets: [] as { name: string; value: string; options: Record<string, unknown> }[],
}));
const officerRevoke = vi.hoisted(() => ({
  session: null as { id: string } | null,
  result: null as unknown,
  calls: 0,
}));
const logEvents = vi.hoisted(() => ({ warns: [] as { event: string }[] }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: (name: string, value: string, options: Record<string, unknown>) => {
      cookieSets.sets.push({ name, value, options });
    },
  }),
  headers: async () => ({
    get: () => null,
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/auth/local-auth", () => ({
  allowedRequestOriginForAccount: () => true,
  clearAccountLoginFailures: vi.fn(),
  normalizeAdminEmail: (value: string) => value,
  trustedClientThrottleKey: () => "test",
  consumeLoginAttempt: () => true,
  createAccountSession: () => "session",
  isAccountLoginLocked: () => false,
  recordFailedAccountLogin: vi.fn(),
  readAdminAccounts: () => [],
  reportUnavailableAdminConfig: vi.fn(),
  revokeAccountSession: vi.fn(),
  sessionCookieName: () => "fte-local-admin",
  SESSION_COOKIE: "fte-local-admin",
  SECURE_SESSION_COOKIE: "__Host-fte-local-admin",
  SESSION_SECONDS: 3600,
  verifyAccountCredentials: vi.fn(),
  verifyAccountSession: () => undefined,
}));
vi.mock("@/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => (officerRevoke.session ? "officer-token" : undefined),
  resolveOfficerSession: async () => officerRevoke.session,
  resolveOfficerLogoutSession: async () =>
    officerRevoke.session
      ? { status: "valid", account: officerRevoke.session }
      : { status: "invalid" },
  revokeOfficerSessions: async () => {
    officerRevoke.calls += 1;
    return officerRevoke.result;
  },
}));
vi.mock("@/lib/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: (event: string) => {
      logEvents.warns.push({ event });
    },
    error: vi.fn(),
  },
}));

const ctx = { actor: "admin@example.test", requestId: "request-test" };
const UNPUBLISH_REASON = "Superseded by the corrected minutes posted today";

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

async function getStore() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  return getAdminStore();
}

async function makePublishedRecord() {
  const store = await getStore();
  const records = await store.listRecords();
  const existing = records[0];
  if (!existing) throw new Error("Expected a fixture record.");
  const created = await store.createRecord(
    { title: "zz-dal2 correction workflow", type: existing.type, docDate: "2026-09-01" },
    ctx,
  );
  if (!created.ok) throw new Error("Expected the record to be created.");
  if (!created.data.updatedAt) throw new Error("Expected created records to carry updatedAt.");
  const published = await store.setRecordStatus(created.data.id, "Published", {
    ...ctx,
    expectedUpdatedAt: created.data.updatedAt,
  });
  if (!published.ok) throw new Error("Expected the record to publish.");
  if (!published.data.updatedAt) throw new Error("Expected published records to carry updatedAt.");
  return { store, id: created.data.id, version: published.data.updatedAt };
}

async function makeApprovedExpense(receipt: string) {
  const store = await getStore();
  const expenses = await store.listExpenses();
  const existing = expenses[0];
  if (!existing) throw new Error("Expected a fixture expense.");
  const created = await store.createExpense(
    {
      receipt,
      description: "zz-dal2 laboratory materials",
      category: existing.category,
      transactedOn: "2026-09-01",
      amountCents: 1000,
    },
    ctx,
  );
  if (!created.ok) throw new Error("Expected the expense to be created.");
  if (!created.data.updatedAt) throw new Error("Expected created expenses to carry updatedAt.");
  return { store, receipt, version: created.data.updatedAt };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  resetSandbox();
  cookieSets.sets.length = 0;
  officerRevoke.session = null;
  officerRevoke.result = null;
  officerRevoke.calls = 0;
  logEvents.warns.length = 0;
  actionMocks.guardMutation.mockReset();
  actionMocks.guardMutation.mockResolvedValue({
    ok: true,
    mode: "sandbox",
    data: { actor: "admin@example.test", requestId: "request-action" },
  });
});

describe("lane DAL2 queued server changes", () => {
  it("R1 rejects ordinary metadata edits on a Published record without the correction context", async () => {
    const { store, id } = await makePublishedRecord();
    const rejected = await store.updateRecord(id, { title: "zz-dal2 silent rewrite" }, ctx);
    expect(rejected).toMatchObject({ ok: false, error: { code: "invalid_input" } });

    const records = await store.listRecords();
    expect(records.find((entry) => entry.id === id)?.title).toBe("zz-dal2 correction workflow");
  });

  it("R1 allows the same edit inside the authorized correction flow", async () => {
    const { store, id, version } = await makePublishedRecord();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const corrected = await store.updateRecord(
      id,
      { title: "zz-dal2 corrected title" },
      { ...ctx, reason: "Correct the misspelled program title", expectedUpdatedAt: version },
    );
    expect(corrected.ok).toBe(true);
    const records = await store.listRecords();
    expect(records.find((entry) => entry.id === id)?.title).toBe("zz-dal2 corrected title");
  });

  it("R2 unpublishes a Published record to Draft with a reason in its history", async () => {
    const { store, id, version } = await makePublishedRecord();
    const unpublished = await store.setRecordStatus(id, "Draft", {
      ...ctx,
      reason: UNPUBLISH_REASON,
      expectedUpdatedAt: version,
    });
    expect(unpublished.ok).toBe(true);
    expect(unpublished.ok && unpublished.data.status).toBe("Draft");

    const history = await store.listEntityHistory("record", id);
    expect(history.some((event) => event.reason === UNPUBLISH_REASON)).toBe(true);
  });

  it("R2 rejects an unpublish reason that is too short and changes nothing", async () => {
    const { store, id, version } = await makePublishedRecord();
    const rejected = await store.setRecordStatus(id, "Draft", {
      ...ctx,
      reason: "oops",
      expectedUpdatedAt: version,
    });
    expect(rejected).toMatchObject({ ok: false, error: { code: "invalid_input" } });

    const records = await store.listRecords();
    expect(records.find((entry) => entry.id === id)?.status).toBe("Published");
  });

  it("R3 exposes updatedAt on records and rejects stale or missing versions", async () => {
    const { store, id, version } = await makePublishedRecord();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);

    const edited = await store.updateRecord(
      id,
      { title: "zz-dal2 corrected title" },
      { ...ctx, reason: "Correct the misspelled program title", expectedUpdatedAt: version },
    );
    expect(edited.ok).toBe(true);

    const staleRetry = await store.updateRecord(
      id,
      { title: "zz-dal2 stale rewrite" },
      { ...ctx, reason: "Correct the misspelled program title", expectedUpdatedAt: version },
    );
    expect(staleRetry).toMatchObject({ ok: false, error: { code: "conflict" } });

    const missing = await store.setRecordStatus(id, "Archived", {
      ...ctx,
      reason: "Superseded by the corrected minutes posted today",
    });
    expect(missing).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });

    const records = await store.listRecords();
    expect(records.find((entry) => entry.id === id)?.status).toBe("Published");
  });

  it("E1 exposes updatedAt on expenses and enforces it on edit, publish and void", async () => {
    const { store, receipt, version } = await makeApprovedExpense("OR-2026-901");

    const edited = await store.updateExpense(
      receipt,
      { description: "zz-dal2 revised materials" },
      { ...ctx, expectedUpdatedAt: version },
    );
    expect(edited.ok).toBe(true);
    expect(edited.ok && edited.data.updatedAt).not.toBe(version);

    const staleEdit = await store.updateExpense(
      receipt,
      { description: "zz-dal2 stale materials" },
      { ...ctx, expectedUpdatedAt: version },
    );
    expect(staleEdit).toMatchObject({ ok: false, error: { code: "conflict" } });

    const missingPublish = await store.publishExpense(receipt, ctx);
    expect(missingPublish).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });

    const fresh = (await store.listExpenses()).find((entry) => entry.receipt === receipt);
    const stalePublish = await store.publishExpense(receipt, {
      ...ctx,
      expectedUpdatedAt: version,
    });
    expect(stalePublish).toMatchObject({ ok: false, error: { code: "conflict" } });

    const published = await store.publishExpense(receipt, {
      ...ctx,
      expectedUpdatedAt: fresh?.updatedAt as string,
    });
    expect(published.ok).toBe(true);

    const staleVoid = await store.voidExpense(receipt, "Duplicate of OR-2026-040", {
      ...ctx,
      expectedUpdatedAt: version,
    });
    expect(staleVoid).toMatchObject({ ok: false, error: { code: "conflict" } });

    const expenses = await store.listExpenses();
    expect(expenses.find((entry) => entry.receipt === receipt)?.status).toBe("Published");
  });

  it("V4 rejects a meeting edit that arrives without a version instead of re-reading", async () => {
    const store = await getStore();
    const meetings = await store.listMeetings();
    const meeting = meetings[0];
    if (!meeting) throw new Error("Expected a fixture meeting.");
    const { updateMeetingAction } = await import("@/server/admin/actions/meetings");

    const form = new FormData();
    form.set("id", meeting.id);
    form.set("title", "zz-dal2 meeting retitle");
    const rejected = await updateMeetingAction(null, form);
    expect(rejected).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });

    const blank = new FormData();
    blank.set("id", meeting.id);
    blank.set("title", "zz-dal2 meeting retitle");
    blank.set("version", "");
    const blankRejected = await updateMeetingAction(null, blank);
    expect(blankRejected).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });

    const after = await store.listMeetings();
    expect(after.find((entry) => entry.id === meeting.id)?.title).toBe(meeting.title);
  });

  it("V4 rejects a project edit that arrives without a version instead of re-reading", async () => {
    const store = await getStore();
    const projects = await store.listProjects();
    const project = projects[0];
    if (!project) throw new Error("Expected a fixture project.");
    const { updateProjectAction } = await import("@/server/admin/actions/projects");

    const form = new FormData();
    form.set("id", project.id);
    form.set("name", "zz-dal2 project rename");
    const rejected = await updateProjectAction(null, form);
    expect(rejected).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });

    const blank = new FormData();
    blank.set("id", project.id);
    blank.set("name", "zz-dal2 project rename");
    blank.set("version", "");
    const blankRejected = await updateProjectAction(null, blank);
    expect(blankRejected).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });

    const after = await store.listProjects();
    expect(after.find((entry) => entry.id === project.id)?.name).toBe(project.name);
  });

  it("S1 reports a failed global sign-out on the access page while still clearing cookies", async () => {
    officerRevoke.session = { id: "officer-1" };
    officerRevoke.result = { ok: false, error: { code: "upstream_error", message: "boom" } };
    const { logout } = await import("../app/(site)/(public)/access/actions");

    let target: string | null = null;
    try {
      await logout();
    } catch (error) {
      target = String(error).replace(/^Error: redirect:/, "");
    }
    expect(target).toBe("/access?signout=partial");
    const names = cookieSets.sets.map((entry) => entry.name);
    expect(names).toContain("fte-local-admin");
    expect(names).toContain("__Host-fte-local-admin");
    expect(cookieSets.sets.every((entry) => entry.value === "")).toBe(true);
    expect(cookieSets.sets.every((entry) => (entry.options.maxAge as number) === 0)).toBe(true);
    expect(logEvents.warns.length).toBeGreaterThan(0);
  });

  it("S1 signs out quietly to the public homepage when the global revoke succeeds", async () => {
    officerRevoke.session = { id: "officer-1" };
    officerRevoke.result = {
      ok: true,
      mode: "sandbox",
      data: { id: "officer-1", sessionEpoch: 2 },
    };
    const { logout } = await import("../app/(site)/(public)/access/actions");

    let target: string | null = null;
    try {
      await logout();
    } catch (error) {
      target = String(error).replace(/^Error: redirect:/, "");
    }
    expect(target).toBe("/");
    expect(logEvents.warns.length).toBe(0);
  });

  it("S1 renders the partial-sign-out notice only for the failure flag", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { AccessEntry } = await import("@/components/public/access-entry");

    const hidden = renderToStaticMarkup(createElement(AccessEntry, { signoutPartial: false }));
    expect(hidden).not.toContain('role="status"');
    const shown = renderToStaticMarkup(createElement(AccessEntry, { signoutPartial: true }));
    expect(shown).toContain('role="status"');
    expect(shown).toMatch(/signed out (here|on this (browser|device))|signed out of this browser/i);
    expect(shown).toMatch(/other sessions may still be active/i);
    expect(shown).toMatch(/sign in again.*sign out again/i);
    expect(shown).toMatch(/contact.*admin/i);
  });
});
