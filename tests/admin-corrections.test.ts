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
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: actionMocks.guardMutation }));
vi.mock("@/server/admin/permissions", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/server/admin/permissions")>();
  return {
    ...mod,
    requireSuperAdmin: vi.fn(async () => ({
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
      ],
      email: "admin@example.test",
      displayName: "admin",
    })),
  };
});

const ctx = { actor: "admin@example.test", requestId: "request-test" };
const reasonCtx = { ...ctx, reason: "Typo in receipt amount" };

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

// M3: corrections and deletes REQUIRE the version the client rendered.
// Dynamic import: the suite resets modules per test, so a static import
// would read versions from a stale module instance.
async function versionedCtx(kind: string, id: string) {
  const { readEntityVersion } = await import("@/server/admin/sandbox-store");
  const version = readEntityVersion(kind, id);
  if (!version) throw new Error(`Expected a version for ${kind}:${id}.`);
  return { ...reasonCtx, expectedUpdatedAt: version };
}

async function currentVersion(kind: string, id: string): Promise<string> {
  const { readEntityVersion } = await import("@/server/admin/sandbox-store");
  return readEntityVersion(kind, id) ?? "";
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

describe("admin corrections mode", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.guardMutation.mockReset();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  it("is off by default and blocks corrections", async () => {
    const store = await getStore();
    expect(await store.getAdminSettings()).toEqual({ allowCorrections: false });

    const result = await store.correctEntity(
      "expense",
      "OR-2026-041",
      { amountCents: 1000 },
      reasonCtx,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "forbidden", message: "Corrections are turned off in Settings." },
    });
  });

  it("corrects a published expense with a reason", async () => {
    const store = await enableCorrections();
    await store.publishExpense("OR-2026-041", {
      ...ctx,
      expectedUpdatedAt: await currentVersion("expense", "OR-2026-041"),
    });

    const result = await store.correctEntity(
      "expense",
      "OR-2026-041",
      { amountCents: 1000 },
      await versionedCtx("expense", "OR-2026-041"),
    );
    if (!result.ok) throw new Error("Expected the correction to save.");
    expect(result.data).toMatchObject({
      receipt: "OR-2026-041",
      amountCents: 1000,
      status: "Published",
    });

    const history = await store.listEntityHistory("expense", "OR-2026-041");
    const corrected = history.find((entry) => entry.label.startsWith("Corrected:"));
    expect(corrected).toMatchObject({
      label: "Corrected: amount",
      reason: "Typo in receipt amount",
    });
  });

  it("requires a reason of at least 10 characters", async () => {
    const store = await enableCorrections();

    const short = await store.voidExpense("OR-2026-041", "oops", ctx);
    expect(short).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });

    const missing = await store.correctEntity("expense", "OR-2026-041", { amountCents: 1000 }, ctx);
    expect(missing).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });
  });

  it("requires a reason to archive a record", async () => {
    const store = await getStore();
    const created = await store.createRecord(
      { title: "Session minutes", type: "Minutes", docDate: "2026-09-10" },
      ctx,
    );
    if (!created.ok) throw new Error("Expected a record.");
    const published = await store.setRecordStatus(created.data.id, "Published", {
      ...ctx,
      expectedUpdatedAt: created.data.updatedAt,
    });
    if (!published.ok) throw new Error("Expected the record to publish.");

    const without = await store.setRecordStatus(created.data.id, "Archived", ctx);
    expect(without).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });

    const archived = await store.setRecordStatus(created.data.id, "Archived", {
      ...ctx,
      reason: "Superseded by the corrected minutes",
      expectedUpdatedAt: published.data.updatedAt,
    });
    expect(archived.ok).toBe(true);
  });

  it("requires a reason to hide public project details", async () => {
    const store = await getStore();
    const projects = await store.listProjects();
    const project = projects.find((entry) => entry.id === "PROJ-2026-001");
    if (!project) throw new Error("Expected the fixture project.");

    const audit = await store.listAudit(10);
    const without = await store.updateProjectVisibility(
      project.id,
      { detailsPublic: false },
      {
        ...ctx,
        expectedUpdatedAt: project.updatedAt,
      },
    );
    expect(without).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });
    expect(await store.listAudit(10)).toEqual(audit);
    expect(await store.getAdminProject(project.slug)).toMatchObject({
      updatedAt: project.updatedAt,
    });
  });

  it("requires a reason to deactivate an officer", async () => {
    const store = await getStore();
    const officers = await store.listOfficers();
    const officer = officers[0];
    if (!officer) throw new Error("Expected a fixture officer.");

    const without = await store.setOfficerActive(officer.id, false, ctx);
    expect(without).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });

    const deactivated = await store.setOfficerActive(officer.id, false, {
      ...ctx,
      reason: "Resigned at the September assembly",
    });
    expect(deactivated.ok).toBe(true);
  });

  it("never deletes expenses: they are voided, not deleted", async () => {
    const store = await getStore();
    const off = await store.deleteEntity("expense", "OR-2026-041", reasonCtx);
    expect(off).toMatchObject({
      ok: false,
      error: { code: "forbidden", message: "Corrections are turned off in Settings." },
    });

    await enableCorrections();
    const noReason = await store.deleteEntity("expense", "OR-2026-041", ctx);
    expect(noReason).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });

    // DAL3c #05: published expenses are voided, never physically deleted.
    const blocked = await store.deleteEntity("expense", "OR-2026-041", reasonCtx);
    expect(blocked).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "Published expenses are voided, not deleted." },
    });
    const remaining = await store.listExpenses();
    expect(remaining.some((entry) => entry.receipt === "OR-2026-041")).toBe(true);

    const history = await store.listEntityHistory("expense", "OR-2026-041");
    expect(history.some((event) => event.label === "Deleted")).toBe(false);
  });

  it("blocks project deletes while an expense links to the project", async () => {
    const store = await enableCorrections();
    const target = (await store.listProjects()).find((entry) => entry.id === "PROJ-2026-001");
    if (!target) throw new Error("Expected the fixture project.");

    const blocked = await store.deleteEntity("project", target.id, {
      ...ctx,
      reason: "Duplicate project entry created twice",
      expectedUpdatedAt: await currentVersion("project", target.id),
    });
    expect(blocked).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "Unlink its expenses first." },
    });

    const created = await store.createProject(
      { name: "Unlinked test project", status: "Proposed", summary: "", published: false },
      ctx,
    );
    if (!created.ok) throw new Error("Expected a project.");
    const deleted = await store.deleteEntity("project", created.data.id, {
      ...ctx,
      reason: "Duplicate project entry created twice",
      expectedUpdatedAt: await currentVersion("project", created.data.id),
    });
    expect(deleted).toMatchObject({ ok: true, data: { id: created.data.id } });
  });

  it("cascades meeting deletes to attendance", async () => {
    const store = await enableCorrections();
    const meetings = await store.listMeetings();
    const meeting = meetings[0];
    if (!meeting) throw new Error("Expected a fixture meeting.");

    // DAL3c #05: meetings WITH attendance cannot be deleted.
    const blocked = await store.deleteEntity("meeting", meeting.id, {
      ...ctx,
      reason: "Double-booked meeting entry to remove",
      expectedUpdatedAt: await currentVersion("meeting", meeting.id),
    });
    expect(blocked).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "Meetings with attendance cannot be deleted." },
    });

    const created = await store.createMeeting(
      {
        title: "zz-DAL3c attendance-free sync",
        date: "2026-10-20",
        timeLabel: "10:00 AM",
        location: "Room 1",
        meetingType: "Regular",
      },
      reasonCtx,
    );
    if (!created.ok) throw new Error("Expected a meeting.");
    const deleted = await store.deleteEntity("meeting", created.data.id, {
      ...ctx,
      reason: "Double-booked meeting entry to remove",
      expectedUpdatedAt: await currentVersion("meeting", created.data.id),
    });
    expect(deleted.ok).toBe(true);
    expect((await store.listMeetings()).some((entry) => entry.id === created.data.id)).toBe(false);
  });
});

describe("correction reasons over live transport", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sends the reason as x-admin-reason-b64 on void", async () => {
    const seen: { headers: Record<string, string>; path: string }[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      seen.push({ headers: { ...(init?.headers as Record<string, string>) }, path: String(input) });
      const table = new URL(String(input)).pathname.split("/").at(-1);
      if (table === "academic_terms")
        return new Response(
          JSON.stringify([
            {
              id: "TERM-2026-2027-FIRST",
              starts_on: "2000-01-01",
              ends_on: "2100-12-31",
              is_current: true,
              publication_status: "published",
            },
          ]),
          { status: 200 },
        );
      const row = {
        receipt: "OR-2026-900",
        description: "New laboratory materials",
        category: "Learning facilities",
        transacted_on: "2026-09-01",
        posted_on: null,
        amount_cents: 1_245_050,
        status: "Approved",
        file_path: null,
        void_reason: null,
        voided_at: null,
        updated_at: "2026-09-30T00:00:00.000Z",
      };
      return new Response(JSON.stringify([row]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const result = await store.voidExpense("OR-2026-900", "Duplicate of OR-2026-040", {
      ...ctx,
      expectedUpdatedAt: "2026-09-30T00:00:00.000Z",
    });

    expect(result.ok).toBe(true);
    const patch = seen.find(
      (entry) => entry.path.includes("/expenses?") && entry.path.includes("status=in."),
    );
    if (!patch) throw new Error("Expected the void PATCH.");
    expect(patch.headers["x-admin-reason-b64"]).toBe(
      Buffer.from("Duplicate of OR-2026-040", "utf8").toString("base64"),
    );
  });
});

describe("correction migrations (SQL text)", () => {
  it("stores the audit reason from the request header", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const sql = readFileSync(
      join(process.cwd(), "supabase", "migrations", "20260929000003_audit_reason.sql"),
      "utf8",
    )
      .replace(/--[^\n]*/g, "")
      .toLowerCase();

    expect(sql).toContain("alter table public.admin_audit_log");
    expect(sql).toContain("reason text");
    expect(sql).toContain("x-admin-reason-b64");
    expect(sql).toContain("convert_from");
    expect(sql).toContain("academic_terms_admin_audit");
  });

  it("keeps corrections off-limits to anon and authenticated", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const sql = readFileSync(
      join(process.cwd(), "supabase", "migrations", "20260929000002_admin_settings.sql"),
      "utf8",
    )
      .replace(/--[^\n]*/g, "")
      .toLowerCase();

    expect(sql).toContain("alter table public.admin_settings enable row level security");
    expect(sql).toContain("grant select, insert, update on table public.admin_settings");
    expect(sql).toContain("to service_role");
    expect(sql).not.toContain("to anon");
    expect(sql).not.toContain("to authenticated");
  });
});

describe("correction and settings actions", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.guardMutation.mockReset();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  it("saves the corrections switch for the super admin", async () => {
    const { saveAdminSettingsAction } = await import("@/server/admin/actions/admin-settings");
    const form = new FormData();
    form.set("allowCorrections", "true");

    const result = await saveAdminSettingsAction(null, form);
    expect(result).toMatchObject({ ok: true, data: { allowCorrections: true } });
  });

  it("rejects corrections through actions while the switch is off", async () => {
    const { correctEntityAction } = await import("@/server/admin/actions/corrections");
    const form = new FormData();
    form.set("kind", "expense");
    form.set("id", "OR-2026-041");
    form.set("reason", "Typo in receipt amount");
    form.set("patch", JSON.stringify({ amountCents: 1000 }));

    expect(await correctEntityAction(null, form)).toMatchObject({
      ok: false,
      error: { code: "forbidden", message: "Corrections are turned off in Settings." },
    });
  });

  it("corrects through actions once the switch is on", async () => {
    const { saveAdminSettingsAction } = await import("@/server/admin/actions/admin-settings");
    const { correctEntityAction } = await import("@/server/admin/actions/corrections");
    const on = new FormData();
    on.set("allowCorrections", "true");
    await saveAdminSettingsAction(null, on);

    const form = new FormData();
    form.set("kind", "expense");
    form.set("id", "OR-2026-041");
    form.set("reason", "Typo in receipt amount");
    form.set("patch", JSON.stringify({ amountCents: 1000 }));
    form.set("expectedUpdatedAt", await currentVersion("expense", "OR-2026-041"));
    const corrected = await correctEntityAction(null, form);
    expect(corrected).toMatchObject({ ok: true });
  });

  it("retired the direct entity deletion action", async () => {
    const actions = await import("@/server/admin/actions/corrections");
    expect(actions).not.toHaveProperty("deleteEntityAction");
  });

  it("rejects unknown correction kinds and patches", async () => {
    const { correctEntityAction } = await import("@/server/admin/actions/corrections");
    const badKind = new FormData();
    badKind.set("kind", "budget");
    badKind.set("id", "OR-2026-041");
    badKind.set("reason", "Typo in receipt amount");
    badKind.set("patch", JSON.stringify({ amountCents: 1000 }));
    expect(await correctEntityAction(null, badKind)).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });

    const badPatch = new FormData();
    badPatch.set("kind", "expense");
    badPatch.set("id", "OR-2026-041");
    badPatch.set("reason", "Typo in receipt amount");
    badPatch.set("patch", "not json");
    expect(await correctEntityAction(null, badPatch)).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
  });
});
