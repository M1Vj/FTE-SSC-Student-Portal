import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  store: vi.fn(),
  storage: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: mocks.store }));
vi.mock("@/server/admin/trash-storage", () => ({ moveDeletedStorage: mocks.storage }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate, updateTag: vi.fn() }));

import { hardDeleteAction } from "@/server/admin/actions/hard-delete";
import type { HardDeleteKind } from "@/server/admin/hard-delete";
import { enqueueDeletionApproval, readDeletionApprovals } from "@/server/admin/deletion-approvals";
import { readFeedbackContact } from "@/server/admin/feedback-contacts";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";

const ctx = { actor: "operator", requestId: "hard-delete-test" };
const reason = "Remove the disposable test item.";
const portrait = "officer-portraits/A/00000000-0000-4000-8000-000000000001.jpg";

beforeEach(() => {
  vi.resetAllMocks();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteDeletionApprovals");
  mocks.guard.mockResolvedValue({ ok: true, mode: "sandbox", data: ctx });
});

describe("permanent-delete action", () => {
  it.each<HardDeleteKind>([
    "event",
    "project",
    "expense",
    "record",
    "meeting",
    "officer",
    "message",
    "term",
    "payable",
    "payment_submission",
    "attendance_event",
    "attendance_excuse",
  ])("returns the committed Trash ID for %s", async (kind) => {
    const id = "00000000-0000-4000-8000-000000000001";
    const trashId = "00000000-0000-4000-8000-000000000002";
    const hardDelete = vi.fn().mockResolvedValue({
      ok: true,
      mode: "live",
      data: { id, label: "Fixture", storagePaths: [], trashId },
    });
    mocks.store.mockReturnValue({ hardDelete });
    const version = [
      "payable",
      "payment_submission",
      "attendance_event",
      "attendance_excuse",
    ].includes(kind)
      ? 1
      : undefined;
    expect(await hardDeleteAction(kind, id, "Fixture", reason, version)).toEqual({
      ok: true,
      mode: "live",
      data: { id, trashId },
    });
  });
  it("rejects invalid input before authorization and a denied officer before reading the store", async () => {
    expect(await hardDeleteAction("officer", "A", "Officer", "Too short")).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(mocks.guard).not.toHaveBeenCalled();
    mocks.guard.mockResolvedValue({
      ok: false,
      error: { code: "forbidden", message: "Super admins only" },
    });
    expect(await hardDeleteAction("officer", "A", "Officer", reason)).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(mocks.guard).toHaveBeenCalledWith("admin-hard-delete");
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.storage).not.toHaveBeenCalled();
  });

  it("uses the server label, rejects stale rendered versions, and never deletes on either failure", async () => {
    const store = new SandboxAdminStore();
    mocks.store.mockReturnValue(store);
    const [officer] = await store.listOfficers();
    expect(await hardDeleteAction("officer", officer!.id, "Forged label", reason)).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { confirmText: expect.any(String) } },
    });
    expect(
      await hardDeleteAction("officer", officer!.id, officer!.name, reason, "2020-01-01T00:00:00Z"),
    ).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(await store.listOfficers()).toContainEqual(officer);
    expect(await store.listAudit(30, true)).toEqual([]);
    expect(mocks.storage).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("reports a committed delete with incomplete storage cleanup and invalidates affected caches", async () => {
    const store = new SandboxAdminStore();
    mocks.store.mockReturnValue(store);
    const officer = (await store.listOfficers()).find((row) => row.id === "A")!;
    const updated = await store.setOfficerPortrait(
      "A",
      portrait,
      officer.portraitPath ?? null,
      ctx,
    );
    expect(updated.ok).toBe(true);
    expect(await hardDeleteAction("officer", "A", officer.name, reason)).toMatchObject({
      ok: true,
      data: { id: "A", trashId: expect.any(String), storageCleanupIncomplete: true },
    });
    expect(mocks.storage).not.toHaveBeenCalled();
    for (const section of ["officers", "meetings", "settings", "trash"])
      expect(mocks.revalidate).toHaveBeenCalledWith(`/admin/${section}`);
    expect((await store.listOfficers()).some((row) => row.id === "A")).toBe(false);
    expect(await store.listAudit(30, true)).toEqual([
      expect.objectContaining({
        entityId: "A",
        tombstoneLabel: officer.name,
        before: null,
        after: null,
        reason,
      }),
    ]);
  });
});

describe("sandbox permanent deletes", () => {
  it("removes only the identifiable official record link from the project and audit history", async () => {
    vi.stubEnv("NODE_ENV", "development");
    try {
      const store = new SandboxAdminStore();
      const record = (await store.listRecords()).find(({ id }) => id === "RS-CUR-001")!;
      const project = await store.createProject(
        {
          name: "Record collision",
          status: "Completed",
          summary: "Check the links",
          published: true,
        },
        ctx,
      );
      if (!project.ok) throw new Error(project.error.message);
      const { id, slug, updatedAt } = project.data;
      const deletedLink = {
        id: record.id,
        label: "The official record",
        filePath: "/documents/RS-CUR-001.pdf",
      };
      const independentLink = {
        id: record.id,
        label: "Same ID, different document",
        filePath: "/documents/separate-report.pdf",
      };
      const sandbox = Reflect.get(globalThis, "__fteAdminSandbox");
      sandbox.projectDetails[id].documents = [deletedLink, independentLink];
      await store.saveAdminSettings({ allowCorrections: true }, ctx);
      expect(
        await store.correctEntity(
          "project",
          id,
          { description: "Capture both original links" },
          {
            ...ctx,
            expectedUpdatedAt: updatedAt,
            reason: "Document both original links.",
          },
        ),
      ).toMatchObject({ ok: true });
      expect(await sandboxPublicBoardRepository.getProjectStory(slug)).toMatchObject({
        project: { details: { documents: [deletedLink, independentLink] } },
      });

      expect(
        await store.hardDelete("record", record.id, { confirmText: record.title, reason }, ctx),
      ).toMatchObject({ ok: true });
      expect((await store.getAdminProject(slug))?.details.documents).toEqual([independentLink]);
      expect(await sandboxPublicBoardRepository.getProjectStory(slug)).toMatchObject({
        project: { details: { documents: [independentLink] } },
      });
      const projectHistory = (await store.listAudit(30, true)).filter(
        ({ entityId }) => entityId === id,
      );
      expect(projectHistory).toHaveLength(3);
      expect(projectHistory.slice(0, 2)).toEqual(
        ["project.update", "project.correct"].map((action) =>
          expect.objectContaining({
            action,
            before: expect.objectContaining({
              details: expect.objectContaining({ documents: [independentLink] }),
            }),
            after: expect.objectContaining({
              details: expect.objectContaining({ documents: [independentLink] }),
            }),
          }),
        ),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("preserves linked receipts on project deletion and unlinks and recomputes spend on receipt deletion", async () => {
    vi.stubEnv("NODE_ENV", "development");
    try {
      const store = new SandboxAdminStore();
      const project = await store.getAdminProject("project-basa");
      expect(project?.published).toBe(true);
      const receipt = project?.details.linkedReceipts?.[0];
      expect(receipt).toBeTruthy();
      expect(
        await store.hardDelete("project", project!.id, { confirmText: project!.name, reason }, ctx),
      ).toMatchObject({ ok: true });
      expect(await store.getAdminProject("project-basa")).toBeNull();
      expect((await store.listExpenses()).some((entry) => entry.receipt === receipt)).toBe(true);
      expect(await sandboxPublicBoardRepository.getProjectStory("project-basa")).toBeUndefined();
      let child = await store.createProject(
        { name: "Another Project", status: "Proposed", summary: "", published: false },
        ctx,
      );
      if (!child.ok) throw new Error(child.error.message);
      const retained = (await store.listExpenses()).find(
        (entry) => entry.receipt === "OR-2026-038",
      );
      expect(retained).toBeDefined();
      child = await store.updateProject(
        child.data.id,
        { linkedReceipts: [receipt!, retained!.receipt] },
        { ...ctx, expectedUpdatedAt: child.data.updatedAt },
      );
      if (!child.ok) throw new Error(child.error.message);
      expect(
        await store.hardDelete("expense", receipt!, { confirmText: receipt!, reason }, ctx),
      ).toMatchObject({ ok: true });
      expect((await store.getAdminProject(child.data.slug))?.details).toMatchObject({
        linkedReceipts: [retained!.receipt],
        budgetSpentCents: retained!.amountCents,
      });
      const current = await store.getCurrentTerm();
      expect(
        store.listPublishedExpensesForPublic(current.id).some((entry) => entry.receipt === receipt),
      ).toBe(false);
      expect(await store.listAudit(30, true)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ entityId: project!.id, before: null, after: null, reason }),
          expect.objectContaining({ entityId: receipt, before: null, after: null, reason }),
        ]),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses the current term and cascades a historical term's event contents", async () => {
    const store = new SandboxAdminStore();
    const active = await store.getCurrentTerm();
    expect(
      await store.hardDelete("term", active.id, { confirmText: active.label!, reason }, ctx),
    ).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    const old = (await store.listTerms()).find((term) => term.id !== active.id)!;
    expect((await store.listEvents(old.id)).length).toBeGreaterThan(0);
    expect(
      await store.hardDelete("term", old.id, { confirmText: old.label!, reason }, ctx),
    ).toMatchObject({ ok: true });
    expect(await store.listEvents(old.id)).toEqual([]);
    expect((await store.listTerms()).some((term) => term.id === old.id)).toBe(false);
  });

  it("purges historical term approvals and scoped feedback with its contact and audit", async () => {
    const store = new SandboxAdminStore();
    const active = await store.getCurrentTerm();
    const old = (await store.listTerms()).find((term) => term.id !== active.id)!;
    const requester = { accountId: "officer:fixture", actor: ctx.actor };
    const target = { kind: "project", id: "fixture", label: "Fixture", version: "1" } as const;
    const oldApproval = await enqueueDeletionApproval("sandbox", target, old.id, reason, requester);
    const currentApproval = await enqueueDeletionApproval(
      "sandbox",
      target,
      active.id,
      reason,
      requester,
    );
    expect(oldApproval).toEqual(expect.any(String));
    expect(currentApproval).toEqual(expect.any(String));

    const feedback = await store.submitFeedback({
      topic: "Term feedback",
      message: "Feedback about this specific academic term.",
      email: "scoped@example.invalid",
    });
    if (!feedback.ok) throw new Error(feedback.error.message);
    const messageId = feedback.data.id;
    const stored = Reflect.get(globalThis, "__fteAdminSandbox").messages.find(
      ({ id }: { id: string }) => id === messageId,
    );
    stored.termId = old.id;
    await store.appendAudit("message.update", "message", messageId, null, stored, ctx);
    const globalFeedback = (await store.listMessages()).filter(({ id }) => id !== messageId);
    expect(readFeedbackContact(messageId)).toBe("scoped@example.invalid");

    expect(
      await store.hardDelete("term", active.id, { confirmText: active.label!, reason }, ctx),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect((await readDeletionApprovals("sandbox")).map(({ id }) => id)).toEqual([
      currentApproval,
      oldApproval,
    ]);
    expect(
      await store.hardDelete("term", old.id, { confirmText: old.label!, reason }, ctx),
    ).toMatchObject({ ok: true });
    expect((await readDeletionApprovals("sandbox")).map(({ id }) => id)).toEqual([currentApproval]);
    expect(await store.listMessages()).toEqual(globalFeedback);
    expect(readFeedbackContact(messageId)).toBeNull();
    expect((await store.listAudit(30, true)).some(({ entityId }) => entityId === messageId)).toBe(
      false,
    );
  });
});

it("only sends the live RPC after resolving the exact label and version from the server", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json([{ title: "Server event", updated_at: "2026-11-01T00:00:00Z" }]),
    )
    .mockResolvedValueOnce(
      Response.json([{ title: "Server event", updated_at: "2026-11-01T00:00:00Z" }]),
    )
    .mockResolvedValueOnce(
      Response.json({
        id: "event",
        label: "Server event",
        storagePaths: [],
        trashId: "00000000-0000-4000-8000-000000000001",
      }),
    );
  vi.stubGlobal("fetch", request);
  try {
    const store = new SupabaseAdminStore("https://database.example.invalid", "test-key");
    expect(
      await store.hardDelete("event", "event", { confirmText: "Wrong", reason }, ctx),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(
      await store.hardDelete("event", "event", { confirmText: "Server event", reason }, ctx),
    ).toMatchObject({ ok: true });
    const [url, options] = request.mock.calls[2]!;
    expect(url).toMatch(/\/rpc\/admin_hard_delete$/);
    expect(options.headers["x-admin-storage-origin"]).toBe("https://database.example.invalid");
    expect(JSON.parse(options.body)).toEqual({
      p_kind: "event",
      p_id: "event",
      p_actor: ctx.actor,
      p_reason: reason,
      p_expected_updated_at: "2026-11-01T00:00:00Z",
      p_term_id: null,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([
  { expectedTermId: "term-a", rpc: "admin_hard_delete_scoped" },
  { expectedTermId: undefined, rpc: "admin_hard_delete" },
])(
  "binds a live officer deletion to the exact term through $rpc",
  async ({ expectedTermId, rpc }) => {
    const updatedAt = "2026-11-01T00:00:00Z";
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json([
          {
            id: "term-a",
            is_current: true,
            publication_status: "published",
            starts_on: "2000-01-01",
            ends_on: "2000-12-31",
          },
        ]),
      )
      .mockResolvedValueOnce(Response.json([{ name: "Officer A", updated_at: updatedAt }]))
      .mockResolvedValueOnce(
        Response.json({
          id: "A",
          label: "Officer A",
          storagePaths: [portrait],
          trashId: "00000000-0000-4000-8000-000000000001",
        }),
      );
    vi.stubGlobal("fetch", request);
    try {
      const store = new SupabaseAdminStore("https://database.example.invalid", "test-key");
      expect(
        await store.hardDelete(
          "officer",
          "A",
          { confirmText: "Officer A", reason, expectedTermId },
          { ...ctx, expectedUpdatedAt: updatedAt },
        ),
      ).toMatchObject({
        ok: true,
        data: { id: "A", label: "Officer A", storagePaths: [portrait] },
      });
      expect(request).toHaveBeenCalledTimes(3);
      expect(request.mock.calls[1]?.[0]).toContain(
        "/officers?id=eq.A&council_id=eq.fte-ssc&term_id=eq.term-a",
      );
      const [url, options] = request.mock.calls[2]!;
      expect(url).toBe(`https://database.example.invalid/rest/v1/rpc/${rpc}`);
      expect(JSON.parse(options.body)).toEqual({
        p_kind: "officer",
        p_id: "A",
        p_actor: ctx.actor,
        p_reason: reason,
        p_expected_updated_at: updatedAt,
        p_term_id: "term-a",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it("returns a term conflict from the live scoped deletion RPC after a successful preflight", async () => {
  const updatedAt = "2026-11-01T00:00:00Z";
  const message = "The current academic term changed.";
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json([
        {
          id: "term-a",
          is_current: true,
          publication_status: "published",
          starts_on: "2000-01-01",
          ends_on: "2000-12-31",
        },
      ]),
    )
    .mockResolvedValueOnce(Response.json([{ name: "Officer A", updated_at: updatedAt }]))
    .mockResolvedValueOnce(Response.json({ code: "PT409", message }, { status: 409 }));
  vi.stubGlobal("fetch", request);
  try {
    const store = new SupabaseAdminStore("https://database.example.invalid", "test-key");
    expect(
      await store.hardDelete(
        "officer",
        "A",
        { confirmText: "Officer A", reason, expectedTermId: "term-a" },
        { ...ctx, expectedUpdatedAt: updatedAt },
      ),
    ).toMatchObject({ ok: false, error: { code: "conflict", message } });
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[2]?.[0]).toMatch(/\/rpc\/admin_hard_delete_scoped$/);
  } finally {
    vi.unstubAllGlobals();
  }
});
