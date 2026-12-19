import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { DELETION_RECONCILIATION_WAIT_MINUTES } from "@/domain/deletion-approvals";
import { paymentFixtures } from "@/domain/payments-fixture";
import { paymentSandbox } from "@/server/payments/store";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ guard: vi.fn(), access: vi.fn(), removeStorage: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/permissions", () => ({ getAdminAccess: mocks.access }));
vi.mock("@/server/admin/trash-storage", () => ({ moveDeletedStorage: mocks.removeStorage }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/server/admin/revalidate", () => ({
  revalidateAfterAdminChange: vi.fn(),
  revalidateAfterHardDelete: vi.fn(),
  revalidateTrashList: vi.fn(),
}));

import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { documentScope, saveDocument } from "@/server/admin/document-uploads";
import { documentObjectPath, removeDocumentBytes } from "@/server/admin/document-storage";
import * as trashStorage from "@/server/admin/hard-delete-storage";
import * as approvalQueue from "@/server/admin/deletion-approvals";
import { transitionDeletionApproval } from "@/server/admin/deletion-approvals";
import { listLegacyDocumentCatalog } from "@/server/admin/legacy-documents";
import { sandboxDocumentRows } from "@/server/admin/sandbox-documents";
import {
  decideDeletionAction,
  listDeletionApprovals,
  reconcileDeletionAction,
  requestDeletionAction,
} from "@/server/admin/actions/deletion-approvals";

const ctx = { actor: "operator@example.invalid", requestId: "deletion-approval-test" };
const reason = "Remove the disposable fixture.";
const store = new SandboxAdminStore();

function useOfficer(section = "admin-expenses") {
  mocks.access.mockResolvedValue({ isSuperAdmin: false, accountId: "officer:fixture" });
  mocks.guard.mockImplementation(async (namespace: string) =>
    namespace === section
      ? { ok: true, mode: "sandbox", data: ctx }
      : { ok: false, error: { code: "forbidden" } },
  );
}

function useSuperAdmin() {
  mocks.access.mockResolvedValue({ isSuperAdmin: true, accountId: "env:fixture" });
  mocks.guard.mockResolvedValue({ ok: true, mode: "sandbox", data: ctx });
}

async function expenseTarget() {
  const [expense] = await store.listExpenses();
  return {
    kind: "expense",
    id: expense!.receipt,
    label: expense!.receipt,
    version: expense!.updatedAt,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteDeletionApprovals");
  mocks.removeStorage.mockImplementation(async (trashId) => ({ trashId }));
  useOfficer();
});

it("scopes the officer request, rejects forged fields and versions, and keeps the target intact", async () => {
  const target = await expenseTarget();
  expect(await requestDeletionAction({ ...target, requestedBy: "forged" }, reason)).toMatchObject({
    ok: false,
    error: { code: "invalid_input" },
  });
  expect(
    await requestDeletionAction({ ...target, version: "2000-01-01T00:00:00Z" }, reason),
  ).toMatchObject({ ok: false, error: { code: "conflict" } });
  const requested = await requestDeletionAction(target, reason);
  expect(requested).toMatchObject({ ok: true });
  expect(mocks.guard).toHaveBeenCalledWith("admin-expenses", undefined, { officersOnly: true });
  expect(await requestDeletionAction(target, reason)).toMatchObject({
    ok: false,
    error: { code: "conflict" },
  });
  expect(await listDeletionApprovals()).toMatchObject({ ok: false, error: { code: "forbidden" } });
  if (!requested.ok) throw new Error("Fixture request failed.");
  expect(await decideDeletionAction(requested.data.id, "approve", target.label)).toMatchObject({
    ok: false,
    error: { code: "forbidden" },
  });
  expect((await store.listExpenses()).some(({ receipt }) => receipt === target.id)).toBe(true);
  expect(mocks.removeStorage).not.toHaveBeenCalled();
});

it("requires the exact title and claims a request only once under concurrent approvals", async () => {
  const target = await expenseTarget();
  const requested = await requestDeletionAction(target, reason);
  if (!requested.ok) throw new Error("Fixture request failed.");
  useSuperAdmin();
  const { id } = requested.data;
  expect(await decideDeletionAction(id, "approve", ` ${target.label}`)).toMatchObject({
    ok: false,
    error: { code: "invalid_input" },
  });
  const decisions = await Promise.all([
    decideDeletionAction(id, "approve", target.label),
    decideDeletionAction(id, "approve", target.label),
  ]);
  expect(decisions.filter((result) => result.ok)).toHaveLength(1);
  expect(decisions.find((result) => result.ok)).toMatchObject({
    data: { trashId: expect.any(String) },
  });
  expect(await listDeletionApprovals()).toMatchObject({
    ok: true,
    data: [{ id, status: "approved", requestedBy: ctx.actor, reviewedBy: ctx.actor }],
  });
  expect((await store.listExpenses()).some(({ receipt }) => receipt === target.id)).toBe(false);
  expect(mocks.removeStorage).not.toHaveBeenCalled();
});

it("approves a committed deletion with a Trash ID and a file reconciliation warning", async () => {
  const officer = (await store.listOfficers()).find(({ id }) => id === "A")!;
  const portrait = "officer-portraits/A/00000000-0000-4000-8000-000000000001.jpg";
  const updated = await store.setOfficerPortrait(
    officer.id,
    portrait,
    officer.portraitPath ?? null,
    ctx,
  );
  if (!updated.ok) throw new Error(updated.error.message);
  useOfficer("admin-officers");
  const request = await requestDeletionAction(
    { kind: "officer", id: officer.id, label: officer.name, version: updated.data.updatedAt },
    reason,
  );
  if (!request.ok) throw new Error(request.error.message);
  useSuperAdmin();
  const { id } = request.data;
  const deletion = vi.spyOn(SandboxAdminStore.prototype, "hardDelete");
  const reviewNote = "The item moved to Trash. File storage is still being reconciled.";
  try {
    expect(await decideDeletionAction(id, "approve", officer.name)).toMatchObject({
      ok: true,
      data: { trashId: expect.any(String), storageCleanupIncomplete: true },
    });
    expect(await listDeletionApprovals()).toMatchObject({
      ok: true,
      data: [{ id, status: "approved", reviewNote, canReconcile: false }],
    });
    expect((await store.listOfficers()).some(({ id }) => id === officer.id)).toBe(false);
    expect(await decideDeletionAction(id, "approve", officer.name)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(deletion).toHaveBeenCalledTimes(1);
    expect(mocks.removeStorage).not.toHaveBeenCalled();
  } finally {
    deletion.mockRestore();
  }
});

it("records a decline and keeps the selected target", async () => {
  const target = await expenseTarget();
  const requested = await requestDeletionAction(target, reason);
  if (!requested.ok) throw new Error("Fixture request failed.");
  useSuperAdmin();
  const { id } = requested.data;
  expect(await decideDeletionAction(id, "decline", "")).toMatchObject({
    ok: false,
    error: { code: "invalid_input" },
  });
  expect(await decideDeletionAction(id, "decline", "", "Keep this record.")).toMatchObject({
    ok: true,
  });
  expect(await listDeletionApprovals()).toMatchObject({
    ok: true,
    data: [{ id, status: "declined", reviewNote: "Keep this record." }],
  });
  expect((await store.listExpenses()).some(({ receipt }) => receipt === target.id)).toBe(true);
  expect(mocks.removeStorage).not.toHaveBeenCalled();
});

it("preserves a project upload's slug through approval when its database ID differs", async () => {
  const project = (await store.listProjects()).find(({ slug, id }) => slug !== id);
  expect(project).toBeDefined();
  const parent = { section: "projects" as const, id: project!.slug };
  const scope = await documentScope(parent);
  expect(scope.id).toBe(project!.id);
  const doc = await saveDocument(
    scope,
    "Fixture.pdf",
    {
      type: "application/pdf",
      bytes: new TextEncoder().encode("%PDF-1.7"),
    },
    ctx,
    randomUUID(),
  );
  try {
    useOfficer("admin-documents-projects");
    const request = await requestDeletionAction(
      {
        kind: "uploaded-document",
        id: doc.id,
        label: doc.name,
        parent,
      },
      reason,
    );
    if (!request.ok) throw new Error(request.error.message);
    expect(sandboxDocumentRows.has(doc.id)).toBe(true);
    useSuperAdmin();
    expect(await decideDeletionAction(request.data.id, "approve", doc.name)).toMatchObject({
      ok: true,
    });
    expect(sandboxDocumentRows.has(doc.id)).toBe(false);
  } finally {
    sandboxDocumentRows.delete(doc.id);
    await removeDocumentBytes(documentObjectPath(doc));
  }
});

it("fails a scoped approval after a term switch and preserves the same receipt in both terms", async () => {
  const original = await store.getCurrentTerm();
  const [expense] = await store.listExpenses();
  const target = await expenseTarget();
  const request = await requestDeletionAction(target, reason);
  if (!request.ok) throw new Error(request.error.message);
  const created = await store.createTerm(
    {
      academicYear: "2027-2028",
      semester: "First Semester",
      startsOn: "2027-08-09",
      endsOn: "2027-12-18",
      openingCents: 5000000,
    },
    ctx,
  );
  if (!created.ok) throw new Error(created.error.message);
  const published = await store.publishTerm(created.data.id, {
    ...ctx,
    expectedUpdatedAt: created.data.updatedAt,
  });
  if (!published.ok) throw new Error(published.error.message);
  const switched = await store.setCurrentTerm(created.data.id, {
    ...ctx,
    expectedUpdatedAt: published.data.updatedAt,
  });
  if (!switched.ok) throw new Error(switched.error.message);
  const duplicate = await store.createExpense(
    {
      receipt: target.id,
      description: "Same receipt ID in a different term",
      category: expense!.category,
      transactedOn: expense!.transactedOn,
      amountCents: 123,
    },
    ctx,
  );
  if (!duplicate.ok) throw new Error(JSON.stringify(duplicate.error.fieldErrors));
  const duplicateRequest = await requestDeletionAction(await expenseTarget(), reason);
  if (!duplicateRequest.ok) throw new Error(duplicateRequest.error.message);

  useSuperAdmin();
  expect(await decideDeletionAction(request.data.id, "approve", target.label)).toMatchObject({
    ok: false,
    error: { code: "conflict" },
  });
  expect(await listDeletionApprovals()).toMatchObject({
    ok: true,
    data: [
      { id: duplicateRequest.data.id, status: "pending", termId: created.data.id },
      { id: request.data.id, status: "failed", termId: original.id },
    ],
  });
  expect(
    (await store.listExpenses(true, switched.data.id)).some(({ receipt }) => receipt === target.id),
  ).toBe(true);
  expect(
    (await store.listExpenses(true, original.id)).some(({ receipt }) => receipt === target.id),
  ).toBe(true);
});

it("leaves a lost execution response in processing and never executes it again", async () => {
  const target = await expenseTarget();
  const request = await requestDeletionAction(target, reason);
  if (!request.ok) throw new Error(request.error.message);
  useSuperAdmin();
  const originalDelete = SandboxAdminStore.prototype.hardDelete;
  const deleteSpy = vi
    .spyOn(SandboxAdminStore.prototype, "hardDelete")
    .mockImplementationOnce(async function (this: SandboxAdminStore, ...args) {
      const result = await originalDelete.apply(this, args);
      if (!result.ok) throw new Error(result.error.message);
      throw new Error("Simulated lost response after deletion");
    });
  try {
    const { id } = request.data;
    expect(await decideDeletionAction(id, "approve", target.label)).toMatchObject({
      ok: false,
      error: { code: "upstream_error" },
    });
    expect(await listDeletionApprovals()).toMatchObject({
      ok: true,
      data: [{ id, status: "processing", reviewNote: expect.stringContaining("audit history") }],
    });
    expect(await decideDeletionAction(id, "approve", target.label)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect((await store.listExpenses()).some(({ receipt }) => receipt === target.id)).toBe(false);
  } finally {
    deleteSpy.mockRestore();
  }
});

it("lets only a council admin close an aged claim with an exact title and a durable outcome", async () => {
  const target = await expenseTarget();
  const request = await requestDeletionAction(target, reason);
  if (!request.ok) throw new Error(request.error.message);
  const { id } = request.data;
  expect(
    await transitionDeletionApproval("sandbox", id, {
      from: "pending",
      to: "processing",
      reviewer: { accountId: "env:original", actor: "Original reviewer" },
    }),
  ).toBe(true);
  const note = "Receipt remains present.\nI found no completed deletion audit entry.";
  const reconcile = () => reconcileDeletionAction(id, target.label, "unresolved", note);
  mocks.guard.mockResolvedValueOnce({ ok: false, error: { code: "unauthorized" } });
  expect(await reconcile()).toMatchObject({ ok: false, error: { code: "unauthorized" } });
  mocks.guard.mockResolvedValueOnce({ ok: true, mode: "sandbox", data: ctx });
  expect(await reconcile()).toMatchObject({ ok: false, error: { code: "forbidden" } });
  useSuperAdmin();
  expect(await reconcile()).toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(await listDeletionApprovals()).toMatchObject({
    data: [{ id, status: "processing", canReconcile: false }],
  });

  const age = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.now() + (DELETION_RECONCILIATION_WAIT_MINUTES + 1) * 60_000);
  const deletion = vi.spyOn(SandboxAdminStore.prototype, "hardDelete");
  try {
    expect(await listDeletionApprovals()).toMatchObject({
      data: [{ id, status: "processing", canReconcile: true }],
    });
    for (const attempt of [
      reconcileDeletionAction(id, ` ${target.label}`, "unresolved", note),
      reconcileDeletionAction(id, target.label, "approved", note),
      reconcileDeletionAction(id, target.label, "unresolved", "   "),
      reconcileDeletionAction(id, target.label, "unresolved", "First line\tSecond line"),
    ])
      expect(await attempt).toMatchObject({ ok: false, error: { code: "invalid_input" } });

    const outcomes = await Promise.all([reconcile(), reconcile()]);
    expect(outcomes.filter((result) => result.ok)).toHaveLength(1);
    expect(outcomes.filter((result) => !result.ok)).toEqual([
      expect.objectContaining({ error: expect.objectContaining({ code: "conflict" }) }),
    ]);
    expect(await listDeletionApprovals()).toMatchObject({
      ok: true,
      data: [
        {
          id,
          status: "reconciled",
          canReconcile: false,
          reviewedBy: "Original reviewer",
          reconciliation: {
            disposition: "unresolved",
            by: ctx.actor,
            at: new Date(Date.now()).toISOString(),
            note,
          },
        },
      ],
    });
    expect(
      await transitionDeletionApproval("sandbox", id, { from: "processing", to: "approved" }),
    ).toBe(false);
    expect(await decideDeletionAction(id, "approve", target.label)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    useOfficer();
    expect(await requestDeletionAction(target, reason)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(deletion).not.toHaveBeenCalled();
    expect(mocks.removeStorage).not.toHaveBeenCalled();
    expect((await store.listExpenses()).some(({ receipt }) => receipt === target.id)).toBe(true);
  } finally {
    age.mockRestore();
    deletion.mockRestore();
  }
});

it("skips deletion when the original success response arrives after reconciliation", async () => {
  const target = await expenseTarget();
  const request = await requestDeletionAction(target, reason);
  if (!request.ok) throw new Error(request.error.message);
  const { id } = request.data;
  useSuperAdmin();
  const { promise: committed, resolve: signalCommit } = Promise.withResolvers<void>();
  const { promise: response, resolve: releaseResponse } = Promise.withResolvers<void>();
  const originalTransition = approvalQueue.transitionDeletionApproval;
  const transition = vi
    .spyOn(approvalQueue, "transitionDeletionApproval")
    .mockImplementationOnce(async (...args) => {
      const result = await originalTransition(...args);
      signalCommit();
      await response;
      return result;
    });
  const deletion = vi.spyOn(SandboxAdminStore.prototype, "hardDelete");
  const age = vi.spyOn(Date, "now");
  const originalDecision = decideDeletionAction(id, "approve", target.label);
  try {
    await Promise.race([
      committed,
      originalDecision.then(() => {
        throw new Error("Claim did not pause.");
      }),
    ]);
    age.mockReturnValue(Date.now() + (DELETION_RECONCILIATION_WAIT_MINUTES + 1) * 60_000);
    expect(
      await reconcileDeletionAction(
        id,
        target.label,
        "unresolved",
        "The receipt is still present.",
      ),
    ).toMatchObject({ ok: true });
    releaseResponse();
    expect(await originalDecision).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(deletion).not.toHaveBeenCalled();
  } finally {
    releaseResponse();
    await originalDecision;
    age.mockRestore();
    deletion.mockRestore();
    transition.mockRestore();
  }
});

it("keeps an in-flight upload reserved after its operator records an observed deletion", async () => {
  const [project] = await store.listProjects();
  const parent = { section: "projects" as const, id: project!.slug };
  const scope = await documentScope(parent);
  const doc = await saveDocument(
    scope,
    "Reconcile.pdf",
    {
      type: "application/pdf",
      bytes: new TextEncoder().encode("%PDF-1.7"),
    },
    ctx,
    randomUUID(),
  );
  const originalCapture = trashStorage.captureSandboxTrashFiles;
  const { promise: bytesRemoved, resolve: signalBytesRemoved } = Promise.withResolvers<void>();
  const { promise: finish, resolve: resume } = Promise.withResolvers<void>();
  const deletion = vi
    .spyOn(trashStorage, "captureSandboxTrashFiles")
    .mockImplementationOnce(async (...args) => {
      const result = await originalCapture(...args);
      signalBytesRemoved();
      await finish;
      return result;
    });
  let originalDecision: ReturnType<typeof decideDeletionAction> | undefined;
  const age = vi.spyOn(Date, "now");
  try {
    useOfficer("admin-documents-projects");
    const target = { kind: "uploaded-document", id: doc.id, label: doc.name, parent };
    const request = await requestDeletionAction(target, reason);
    if (!request.ok) throw new Error(request.error.message);
    const { id } = request.data;
    useSuperAdmin();
    originalDecision = decideDeletionAction(id, "approve", doc.name);
    await Promise.race([
      bytesRemoved,
      originalDecision.then(() => {
        throw new Error("Upload deletion did not pause.");
      }),
    ]);
    expect(sandboxDocumentRows.has(doc.id)).toBe(false);
    age.mockReturnValue(Date.now() + (DELETION_RECONCILIATION_WAIT_MINUTES + 1) * 60_000);
    const note = "Checked the stored file and captured the current audit state.";
    expect(await reconcileDeletionAction(id, doc.name, "observed_deleted", note)).toMatchObject({
      ok: true,
    });
    expect(deletion).toHaveBeenCalledTimes(1);
    resume();
    expect(await originalDecision).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    expect(sandboxDocumentRows.has(doc.id)).toBe(false);
    expect(await listDeletionApprovals()).toMatchObject({
      data: [
        { id, status: "reconciled", reconciliation: { disposition: "observed_deleted", note } },
      ],
    });
    expect(deletion).toHaveBeenCalledTimes(1);
  } finally {
    resume();
    await originalDecision;
    age.mockRestore();
    deletion.mockRestore();
    sandboxDocumentRows.delete(doc.id);
    await removeDocumentBytes(documentObjectPath(doc));
  }
});

it("uses the captured term in both the live lookup and mutation RPC", async () => {
  const activeTerm = {
    id: "requested-term",
    starts_on: "2025-01-01",
    ends_on: "2026-01-01",
    publication_status: "published",
    is_current: true,
  };
  const updatedAt = "2026-10-01T00:00:00Z";
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json([{ ...activeTerm, id: "replacement-term" }]))
    .mockResolvedValueOnce(Response.json([activeTerm]))
    .mockResolvedValueOnce(Response.json([{ receipt: "R-SHARED", updated_at: updatedAt }]))
    .mockResolvedValueOnce(
      Response.json({ id: "R-SHARED", label: "R-SHARED", storagePaths: [], trashId: randomUUID() }),
    );
  vi.stubGlobal("fetch", fetch);
  try {
    const live = new SupabaseAdminStore("https://database.example.invalid", "test-only-key");
    const input = { confirmText: "R-SHARED", reason, expectedTermId: activeTerm.id };
    const mutation = { ...ctx, expectedUpdatedAt: updatedAt };
    expect(await live.hardDelete("expense", "R-SHARED", input, mutation)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await live.hardDelete("expense", "R-SHARED", input, mutation)).toMatchObject({
      ok: true,
    });
    const lookup = new URL(String(fetch.mock.calls[2]?.[0]));
    expect(lookup.searchParams.get("term_id")).toBe(`eq.${activeTerm.id}`);
    expect(JSON.parse(fetch.mock.calls[3]?.[1].body)).toMatchObject({
      p_kind: "expense",
      p_id: "R-SHARED",
      p_term_id: activeTerm.id,
      p_expected_updated_at: updatedAt,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("routes an exact current-term legacy entry through the existing catalog deletion", async () => {
  const { entries, termId } = await listLegacyDocumentCatalog("finances");
  const [entry, neighbor] = entries;
  expect(neighbor).toBeDefined();
  const request = await requestDeletionAction(
    {
      kind: "legacy-document",
      id: entry!.id,
      label: entry!.title,
      section: "finances",
      termId,
    },
    reason,
  );
  if (!request.ok) throw new Error(request.error.message);
  expect((await listLegacyDocumentCatalog("finances")).entries).toContainEqual(entry);
  useSuperAdmin();
  expect(await decideDeletionAction(request.data.id, "approve", entry!.title)).toMatchObject({
    ok: true,
  });
  const remaining = (await listLegacyDocumentCatalog("finances")).entries;
  expect(remaining).not.toContainEqual(entry);
  expect(remaining).toContainEqual(neighbor);
});

it("captures and checks a globally scoped payable's numeric version", async () => {
  const payable = {
    ...paymentFixtures()[0]!,
    id: randomUUID(),
    title: "Synthetic payable",
    version: 1,
  };
  const payments = paymentSandbox();
  payments.payables.push(payable);
  try {
    useOfficer("admin-payments-roster");
    const target = {
      kind: "payable",
      id: payable.id,
      label: payable.title,
      version: payable.version,
    };
    const request = await requestDeletionAction(target, reason);
    if (!request.ok) throw new Error(request.error.message);
    payable.version++;
    useSuperAdmin();
    expect(await decideDeletionAction(request.data.id, "approve", target.label)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(payments.payables).toContain(payable);
    expect(await listDeletionApprovals()).toMatchObject({
      ok: true,
      data: [{ id: request.data.id, target: { version: 1 }, status: "failed" }],
    });
  } finally {
    payments.payables = payments.payables.filter(({ id }) => id !== payable.id);
  }
});
