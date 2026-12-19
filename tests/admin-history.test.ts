import { beforeEach, describe, expect, it, vi } from "vitest";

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

const ctx = { actor: "admin@example.test", requestId: "request-test" };

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

// M3: corrections REQUIRE the rendered version.
async function currentVersion(kind: string, id: string): Promise<string> {
  const { readEntityVersion } = await import("@/server/admin/sandbox-store");
  const version = readEntityVersion(kind, id);
  if (!version) throw new Error(`Expected a version for ${kind}:${id}.`);
  return version;
}

async function getStore() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  return getAdminStore();
}

async function enableCorrections() {
  const store = await getStore();
  const saved = await store.saveAdminSettings({ allowCorrections: true }, ctx);
  if (!saved.ok) throw new Error("Expected corrections to turn on.");
  return store;
}

describe("entity history", () => {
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
  });

  it("hides routine edits and returns newest first", async () => {
    const store = await getStore();
    const created = await store.createExpense(
      {
        receipt: "OR-2026-900",
        description: "New laboratory materials",
        category: "Learning facilities",
        transactedOn: "2026-09-10",
        amountCents: 50000,
      },
      ctx,
    );
    if (!created.ok) throw new Error("Expected a new expense.");
    // Lane DAL2 item E1: expense writes carry the rendered version.
    const editedOnce = await store.updateExpense(
      "OR-2026-900",
      { description: "First edit" },
      { ...ctx, expectedUpdatedAt: created.data.updatedAt },
    );
    if (!editedOnce.ok) throw new Error("Expected the first edit.");
    const editedTwice = await store.updateExpense(
      "OR-2026-900",
      { description: "Second edit" },
      { ...ctx, expectedUpdatedAt: editedOnce.data.updatedAt },
    );
    if (!editedTwice.ok) throw new Error("Expected the second edit.");
    const published = await store.publishExpense("OR-2026-900", {
      ...ctx,
      expectedUpdatedAt: editedTwice.data.updatedAt,
    });
    if (!published.ok) throw new Error("Expected the publish.");
    await store.voidExpense("OR-2026-900", "Duplicate entry written twice", {
      ...ctx,
      expectedUpdatedAt: published.data.updatedAt,
    });

    const history = await store.listEntityHistory("expense", "OR-2026-900");

    expect(history.map((entry) => entry.label)).toEqual(["Voided", "Published", "Created"]);
    expect(history[0]?.reason).toBe("Duplicate entry written twice");
  });

  it("shows record status moves as Status: Draft to Public", async () => {
    const store = await getStore();
    const created = await store.createRecord(
      { title: "Session minutes", type: "Minutes", docDate: "2026-09-10" },
      ctx,
    );
    if (!created.ok) throw new Error("Expected a new record.");
    // Lane DAL2 item R3: status changes carry the rendered version.
    const published = await store.setRecordStatus(created.data.id, "Published", {
      ...ctx,
      expectedUpdatedAt: created.data.updatedAt,
    });
    if (!published.ok) throw new Error("Expected the record to publish.");

    const history = await store.listEntityHistory("record", created.data.id);

    expect(history.map((entry) => entry.label)).toEqual(["Status: Draft → Published", "Created"]);
  });

  it("shows corrections with the changed fields and the reason", async () => {
    const store = await enableCorrections();
    const listed = await store.listExpenses();
    const stamp = listed.find((entry) => entry.receipt === "OR-2026-041")?.updatedAt;
    if (!stamp) throw new Error("Expected an expense version.");
    await store.publishExpense("OR-2026-041", { ...ctx, expectedUpdatedAt: stamp });
    const corrected = await store.correctEntity(
      "expense",
      "OR-2026-041",
      { amountCents: 1000 },
      {
        ...ctx,
        reason: "Typo in receipt amount",
        expectedUpdatedAt: await currentVersion("expense", "OR-2026-041"),
      },
    );
    if (!corrected.ok) throw new Error("Expected the correction to save.");

    const history = await store.listEntityHistory("expense", "OR-2026-041");

    expect(history.map((entry) => entry.label)).toEqual(["Corrected: amount", "Published"]);
    expect(history[0]?.reason).toBe("Typo in receipt amount");
  });

  it("shows deletes and deactivations, and hides message notes", async () => {
    const store = await enableCorrections();
    await store.addMessageNote("FB-001", "Follow up with the sender", ctx);
    const resolved = await store.correctEntity(
      "message",
      "FB-001",
      { status: "Resolved" },
      {
        ...ctx,
        reason: "Answered by email already",
        expectedUpdatedAt: await currentVersion("message", "FB-001"),
      },
    );
    if (!resolved.ok) throw new Error("Expected the message to resolve.");

    const history = await store.listEntityHistory("message", "FB-001");

    expect(history.map((entry) => entry.label)).toEqual(["Status: New → Resolved"]);

    const officers = await store.listOfficers();
    const officer = officers[0];
    if (!officer) throw new Error("Expected a fixture officer.");
    const deactivated = await store.setOfficerActive(officer.id, false, {
      ...ctx,
      reason: "Stepped down at midyear break",
    });
    if (!deactivated.ok) throw new Error("Expected the officer to deactivate.");
    const officerHistory = await store.listEntityHistory("officer", officer.id);
    expect(officerHistory.map((entry) => entry.label)).toEqual(["Deactivated"]);
  });

  it("respects the history limit", async () => {
    const store = await getStore();
    const created = await store.createExpense(
      {
        receipt: "OR-2026-900",
        description: "New laboratory materials",
        category: "Learning facilities",
        transactedOn: "2026-09-10",
        amountCents: 50000,
      },
      ctx,
    );
    if (!created.ok) throw new Error("Expected a new expense.");
    const history = await store.listEntityHistory("expense", "OR-2026-900", 1);
    expect(history).toHaveLength(1);
    expect(history[0]?.label).toBe("Created");
  });
});

describe("describeAuditEntry", () => {
  it("maps every critical kind and drops routine edits", async () => {
    const { describeAuditEntry } = await import("@/server/admin/history");
    const base = {
      id: "audit-1",
      occurredAt: "2026-09-29T00:00:00.000Z",
      actor: "admin@example.test",
      entityId: "OR-2026-041",
      before: null,
      after: {},
      requestId: "request-test",
      reason: null,
    };
    expect(
      describeAuditEntry("expense", { ...base, action: "expense.create", entityType: "expense" })
        ?.label,
    ).toBe("Created");
    expect(
      describeAuditEntry("expense", { ...base, action: "expenses.insert", entityType: "expenses" })
        ?.label,
    ).toBe("Created");
    expect(
      describeAuditEntry("expense", {
        ...base,
        action: "expense.update",
        entityType: "expense",
        before: { description: "a" },
        after: { description: "b" },
      }),
    ).toBeNull();
    expect(
      describeAuditEntry("expense", {
        ...base,
        action: "expenses.update",
        entityType: "expenses",
        before: { status: "Published" },
        after: { status: "Voided" },
        reason: "Duplicate",
      })?.label,
    ).toBe("Voided");
    expect(
      describeAuditEntry("record", {
        ...base,
        action: "official_records.update",
        entityType: "official_records",
        before: { status: "Draft" },
        after: { status: "Published" },
      })?.label,
    ).toBe("Status: Draft → Published");
    expect(
      describeAuditEntry("meeting", {
        ...base,
        action: "attendance.set",
        entityType: "meeting_attendance",
        entityId: "MEET-1:OFF-1",
      }),
    ).toBeNull();
    expect(
      describeAuditEntry("meeting", {
        ...base,
        action: "meeting_attendance.update",
        entityType: "meeting_attendance",
        entityId: "MEET-1:OFF-1",
        before: { status: "Present" },
        after: { status: "Late" },
        reason: "Late arrival confirmed",
      })?.label,
    ).toBe("Corrected: attendance");
    expect(
      describeAuditEntry("officer", { ...base, action: "officer.delete", entityType: "officer" })
        ?.label,
    ).toBe("Deleted");
  });
});

describe("history action", () => {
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
  });

  it("rejects an unknown history kind without a session", async () => {
    const { loadEntityHistoryAction } = await import("@/server/admin/actions/history");

    const result = await loadEntityHistoryAction("invoice", "X-1");
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });

  it("redirects to sign-in without a session", async () => {
    const { loadEntityHistoryAction } = await import("@/server/admin/actions/history");

    await expect(loadEntityHistoryAction("expense", "OR-2026-041")).rejects.toThrow(
      "redirect:/access",
    );
  });
});
