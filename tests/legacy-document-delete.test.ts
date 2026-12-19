import { beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_PUBLICATION } from "@/domain/public-board-fixture";
import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";
import { deleteLegacyDocumentAction } from "@/server/admin/actions/legacy-documents";
import { listLegacyDocumentCatalog } from "@/server/admin/legacy-documents";
import { scopedReader } from "@/server/admin/reader";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { listSandboxTrash, restoreSandboxTrash } from "@/server/admin/sandbox-trash";

const state = vi.hoisted(() => ({
  mode: "sandbox" as "sandbox" | "live",
  isSuperAdmin: true,
  hasOfficerSession: true,
  getStore: vi.fn(),
  revalidate: vi.fn(),
  backend: vi.fn(() => ({ base: "https://test.invalid", headers: {} })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "http://localhost:3002", host: "localhost:3002" }),
  cookies: async () => ({ get: vi.fn() }),
}));
vi.mock("@/server/admin/actor", () => ({
  getAdminActor: async () =>
    state.isSuperAdmin ? { actor: "test-admin", requestId: "test-request" } : null,
  resolveRequestId: () => "test-request",
}));
vi.mock("@/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: async () => [{ username: "test-admin", universal: true }],
}));
vi.mock("@/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => (state.hasOfficerSession ? "synthetic" : null),
  resolveOfficerSession: async () =>
    state.hasOfficerSession ? { sections: ["finances", "records"], email: "test-officer" } : null,
}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: state.mode }),
  getAdminStore: state.getStore,
}));
vi.mock("@/server/admin/data-mode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/data-mode")>()),
  getDataMode: () => state.mode,
}));
vi.mock("@/server/admin/document-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/document-storage")>()),
  documentBackend: state.backend,
}));
vi.mock("@/server/admin/revalidate", () => ({
  revalidateAfterAdminChange: state.revalidate,
  revalidateTrashList: vi.fn(),
}));

const reason = "Correct the catalog entry.";
const catalogSections = ["finances", "records"] as const;
const store = new SandboxAdminStore();

beforeEach(() => {
  vi.clearAllMocks();
  state.mode = "sandbox";
  state.isSuperAdmin = true;
  state.hasOfficerSession = true;
  state.getStore.mockReturnValue(store);
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});

describe("legacy finance and report deletion", () => {
  it.each(catalogSections)(
    "denies %s officers and anonymous requests before reading the store",
    async (section) => {
      state.isSuperAdmin = false;
      expect(
        await deleteLegacyDocumentAction(section, "TERM", "DOC-01", "A document", reason),
      ).toMatchObject({ ok: false, error: { code: "forbidden" } });
      state.hasOfficerSession = false;
      expect(
        await deleteLegacyDocumentAction(section, "TERM", "DOC-01", "A document", reason),
      ).toMatchObject({ ok: false, error: { code: "unauthorized" } });
      expect(state.getStore).not.toHaveBeenCalled();
      expect(state.revalidate).not.toHaveBeenCalled();
    },
  );

  it("rejects unsupported catalogs, invalid identifiers and missing reasons before writes", async () => {
    for (const [section, termId, id, title, deletionReason] of [
      ["official_records", "TERM", "DOC-01", "A document", reason],
      ["finances", "TERM", "DOC-01,OTHER", "A document", reason],
      ["finances", "TERM", " DOC-01 ", "A document", reason],
      ["finances", "TERM", "DOC-01", "A document", "short"],
      ["finances", "TERM", "DOC-01", "", reason],
    ] as const)
      expect(
        await deleteLegacyDocumentAction(section, termId, id, title, deletionReason),
      ).toMatchObject({
        error: { code: "invalid_input" },
      });
    expect(state.getStore).not.toHaveBeenCalled();
  });

  it.each(catalogSections)(
    "removes exactly the matching %s entry from sandbox admin and public lists and audits the reason",
    async (section) => {
      const catalog = await listLegacyDocumentCatalog(section);
      const entry = catalog.entries.find(
        ({ fileKind, status }) => fileKind === "bundled" && status === "Published",
      )!;
      expect(entry).toBeDefined();
      expect(
        await deleteLegacyDocumentAction(section, "OTHER-TERM", entry.id, entry.title, reason),
      ).toMatchObject({ error: { code: "conflict" } });
      expect(
        await deleteLegacyDocumentAction(
          section,
          catalog.termId,
          entry.id,
          entry.title + " old",
          reason,
        ),
      ).toMatchObject({ error: { code: "conflict" } });
      expect(await store.listAudit(10)).toEqual([]);
      expect(await listLegacyDocumentCatalog(section)).toEqual(catalog);

      const removed = await deleteLegacyDocumentAction(
        section,
        catalog.termId,
        entry.id,
        entry.title,
        reason,
      );
      expect(removed).toMatchObject({
        ok: true,
        data: { id: entry.id, trashId: expect.any(String) },
      });
      const remaining = catalog.entries.filter(({ id }) => id !== entry.id);
      expect((await listLegacyDocumentCatalog(section)).entries).toEqual(remaining);
      expect(await store.listAudit(10)).toMatchObject([
        {
          entityId: entry.id,
          entityType: section === "finances" ? "finance_documents" : "reports",
          before: { term_id: catalog.termId },
          reason,
        },
      ]);
      expect(state.revalidate).toHaveBeenCalledWith(section);

      vi.stubEnv("NODE_ENV", "development");
      try {
        const result = await sandboxPublicBoardRepository.getPublicBoard();
        expect(result.state).toBe("ready");
        if (result.state !== "ready") throw new Error("Expected the sandbox board to be ready.");
        const items =
          section === "finances" ? result.publication.financeDocuments : result.publication.reports;
        expect(items.map(({ id }) => id)).toEqual(remaining.map(({ id }) => id));
      } finally {
        vi.unstubAllEnvs();
      }
      expect(state.backend).not.toHaveBeenCalled();
      if (!removed.ok) throw new Error(removed.error.message);
      const trashId = removed.data.trashId;
      expect(listSandboxTrash({ kind: "legacy_document" })).toContainEqual(
        expect.objectContaining({ id: trashId }),
      );
      expect(await restoreSandboxTrash(trashId, "Fixture")).toMatchObject({ ok: true });
      expect(await listLegacyDocumentCatalog(section)).toEqual(catalog);
    },
  );

  it("removes the legacy finance document from the admin editor and public fixture project", async () => {
    const id = "LIQ-2026-033";
    const slug = "learning-access-toolkit";
    const catalog = await listLegacyDocumentCatalog("finances");
    const entry = catalog.entries.find((row) => row.id === id)!;
    const project = await store.getAdminProject(slug);
    expect(project?.details.documents).toEqual(
      expect.arrayContaining([expect.objectContaining({ id })]),
    );

    expect(
      await deleteLegacyDocumentAction("finances", catalog.termId, id, entry.title, reason),
    ).toMatchObject({ ok: true });
    const updated = await store.getAdminProject(slug);
    expect(updated?.details).toEqual({
      ...project?.details,
      documents: project?.details.documents?.filter((document) => document.id !== id),
    });
    expect(updated?.updatedAt).not.toBe(project?.updatedAt);
    expect(state.revalidate.mock.calls).toEqual([["finances"], ["projects"]]);

    vi.stubEnv("NODE_ENV", "development");
    try {
      const result = await sandboxPublicBoardRepository.getProjectStory(slug);
      expect(result?.state).toBe("ready");
      if (result?.state !== "ready") throw new Error("Expected the sandbox story to be ready.");
      expect(result.project.details?.documents).toEqual(updated?.details.documents);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("preserves an independent same-ID project file when the report has no URL", async () => {
    vi.stubEnv("NODE_ENV", "development");
    try {
      const { termId, entries } = await listLegacyDocumentCatalog("records");
      const report = entries.find(({ title }) => title === "Semester evidence index")!;
      const project = await store.createProject(
        { name: "Report links", status: "Completed", summary: "Check both links", published: true },
        { actor: "test-admin", requestId: "test-request" },
      );
      if (!project.ok) throw new Error(project.error.message);
      const { id, slug } = project.data;
      const independent = {
        id: report.id,
        label: "Independent project file",
        filePath: "/documents/independent.pdf",
      };
      const reference = { id: report.id, label: "URL-less report reference" };
      const sandbox = Reflect.get(globalThis, "__fteAdminSandbox");
      sandbox.projectDetails[id].documents = [independent, reference];

      expect(await sandboxPublicBoardRepository.getProjectStory(slug)).toMatchObject({
        project: { details: { documents: [independent, reference] } },
      });
      expect(
        await deleteLegacyDocumentAction("records", termId, report.id, report.title, reason),
      ).toMatchObject({ ok: true });
      expect((await store.getAdminProject(slug))?.details.documents).toEqual([independent]);
      expect(await sandboxPublicBoardRepository.getProjectStory(slug)).toMatchObject({
        project: { details: { documents: [independent] } },
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("resolves the Project Basa links against the same current-term records shown in admin", async () => {
    const reader = scopedReader({
      isSuperAdmin: true,
      sections: ["projects", "records"],
      email: "test-admin@example.invalid",
      displayName: "Synthetic administrator",
    });
    const project = await reader.getProject("project-basa");
    const records = await reader.listRecords();
    const picker = await reader.listRecordPicker();
    for (const id of ["PR-CUR-001", "RS-CUR-001"]) {
      const fixture = CURRENT_PUBLICATION.records.find((record) => record.id === id)!;
      expect(project?.details.documents).toEqual(
        expect.arrayContaining([expect.objectContaining({ id })]),
      );
      expect(records.find((record) => record.id === id)).toMatchObject({
        id,
        title: fixture.title,
        status: "Published",
        updatedAt: expect.any(String),
      });
      expect(picker.find((record) => record.id === id)?.title).toBe(fixture.title);
    }
    expect(records.map(({ id }) => id)).toEqual(CURRENT_PUBLICATION.records.map(({ id }) => id));
  });

  it.each(catalogSections)(
    "issues one atomic %s RPC without reading the current term or calling storage",
    async (section) => {
      state.mode = "live";
      const termId = (await store.getCurrentTerm()).id;
      const title = 'Accounts, "A & B" (résumé)';
      const id = "LEGACY-01";
      const transport = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
        Response.json({
          status: "deleted",
          projectsChanged: true,
          trashId: "00000000-0000-4000-8000-000000000001",
          storagePaths: [],
        }),
      );
      vi.stubGlobal("fetch", transport);
      try {
        expect(await deleteLegacyDocumentAction(section, termId, id, title, reason)).toMatchObject({
          ok: true,
          data: { id },
        });
        expect(transport).toHaveBeenCalledTimes(1);
        const [requestUrl, request] = transport.mock.calls[0]!;
        const url = new URL(requestUrl);
        expect(url.pathname).toBe("/rest/v1/rpc/admin_delete_legacy_document");
        expect(url.search).toBe("");
        expect(JSON.parse(request.body as string)).toEqual({
          p_section: section,
          p_term_id: termId,
          p_id: id,
          p_title: title,
        });
        expect(request.method).toBe("POST");
        expect(state.getStore).not.toHaveBeenCalled();
        expect(state.revalidate.mock.calls).toEqual([[section], ["projects"]]);
        const headers = new Headers(request.headers);
        expect(headers.get("prefer")).toBe("return=representation");
        expect(headers.get("x-admin-actor")).toBe("test-admin");
        expect(headers.get("x-request-id")).toBe("test-request");
        expect(Buffer.from(headers.get("x-admin-reason-b64")!, "base64").toString()).toBe(reason);
        for (const status of ["term_changed", "entry_changed"]) {
          state.revalidate.mockClear();
          transport.mockResolvedValueOnce(Response.json({ status }));
          expect(
            await deleteLegacyDocumentAction(section, termId, id, title, reason),
          ).toMatchObject({ error: { code: "conflict" } });
          expect(state.revalidate.mock.calls).toEqual([[section]]);
        }
        state.revalidate.mockClear();
        transport.mockRejectedValueOnce(new Error("Synthetic connection loss"));
        expect(await deleteLegacyDocumentAction(section, termId, id, title, reason)).toMatchObject({
          error: { code: "upstream_error" },
        });
        expect(state.revalidate.mock.calls).toEqual([[section], ["projects"]]);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
});
