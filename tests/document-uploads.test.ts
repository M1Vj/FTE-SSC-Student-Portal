import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listDocuments, POST } from "../app/api/admin/documents/route";
import { GET } from "../app/api/documents/[section]/[id]/route";
import {
  documentDownloadAction,
  removeDocumentAction,
  setDocumentVisibilityAction,
} from "@/server/admin/actions/documents";
import {
  DOCUMENT_LINK_SECONDS,
  safeDocumentName,
  sandboxDocumentResponse,
  validateDocumentBytes,
} from "@/server/admin/document-storage";
import { getAdminStore } from "@/server/admin/get-store";
import { publicUploadedDocuments } from "@/server/admin/document-uploads";
import { listSandboxTrash, restoreSandboxTrash } from "@/server/admin/sandbox-trash";

const state = vi.hoisted(() => ({
  sections: ["projects", "finances", "meetings"],
  superAdmin: true,
  published: true,
  siteSections: ["funds", "documents"],
  projectDocuments: true,
  allowCorrections: false,
  throttleKey: "",
  activeTerm: "term",
}));
const proof = "application/pdf";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      origin: "http://localhost:3002",
      host: "localhost:3002",
      "x-admin-storage-origin": "https://untrusted.example.invalid",
      "x-admin-actor": "untrusted actor",
    }),
  cookies: async () => ({ get: vi.fn() }),
}));
vi.mock("@/lib/auth/local-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/local-auth")>()),
  trustedClientThrottleKey: () => state.throttleKey,
}));
beforeEach(() => {
  state.throttleKey = randomUUID();
});
vi.mock("@/server/admin/actor", () => ({
  getAdminActor: async () => null,
  resolveRequestId: () => "test",
}));
vi.mock("@/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => "synthetic",
  resolveOfficerSession: async () => ({ sections: state.sections, email: "test-officer" }),
}));
vi.mock("@/server/admin/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/permissions")>()),
  getAdminAccess: async () => ({
    isSuperAdmin: state.superAdmin,
    sections: state.sections,
  }),
}));
vi.mock("@/server/admin/revalidate", () => ({
  revalidateAfterAdminChange: vi.fn(),
  revalidateTrashList: vi.fn(),
}));
vi.mock("@/server/admin/sandbox-store", () => ({
  sandboxDocumentParent: (_term: string, section: string) =>
    state.published && (section !== "projects" || state.projectDocuments)
      ? "Council meeting"
      : null,
  sandboxHasDocumentParent: () => true,
}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: "sandbox", reason: "no_supabase" }),
  getAdminStore: () => ({
    getCurrentTerm: async () => ({ id: state.activeTerm }),
    getAdminProject: async () => ({
      id: "project",
      status: "Completed",
      published: state.published,
    }),
    listMeetings: async () => [{ id: "held", status: "Held" }],
    listTerms: async () => [
      { id: "term", publicationStatus: state.published ? "published" : "draft" },
    ],
    getAdminSettings: async () => ({ allowCorrections: state.allowCorrections }),
    getSiteSettings: async () => ({ sections: state.siteSections }),
    appendAudit: appended,
  }),
}));

const appended = vi.hoisted(() => vi.fn());
const project = { section: "projects", id: "project" } as const;
const finance = { section: "finances", id: "term" } as const;
const meeting = { section: "meetings", id: "held" } as const;
type Parent = typeof project | typeof finance | typeof meeting;
const pdf = new TextEncoder().encode("%PDF-1.7\nreceipt");
const reason = "Correct the published budget.";

function upload(
  parent: Parent,
  bytes: Uint8Array<ArrayBuffer> = pdf,
  size = bytes.length,
  index = 0,
  id: string = randomUUID(),
) {
  const params = new URLSearchParams({
    section: parent.section,
    parent: parent.id,
    ...(parent.section === "projects" && { projectId: parent.id, termId: "term" }),
    name: "Report.pdf",
    size: String(size),
    index: String(index),
    upload: id,
  });
  return POST(
    new Request(`http://localhost/api/admin/documents?${params}`, {
      method: "POST",
      headers: { "Content-Type": proof },
      body: bytes,
    }),
  );
}

function publicDownload(parent: Parent, id: string) {
  return GET(new Request("http://localhost"), {
    params: Promise.resolve({ section: parent.section, id }),
  });
}

describe("document upload boundaries", () => {
  it("rejects invalid content and oversized bodies before saving; sanitizes filenames", async () => {
    appended.mockClear();
    expect((await upload(project, new TextEncoder().encode("MZ fake"), 7)).status).toBe(400);
    expect((await upload(project, pdf, 12 * 1024 * 1024)).status).toBe(400);
    expect(() => validateDocumentBytes(pdf, "image/png")).toThrow("valid PDF");
    expect(safeDocumentName("../ledger<>.jpg", "image/webp")).toBe("ledger.webp");
    expect(appended).not.toHaveBeenCalled();
  });

  it("refuses four section-scoped operations before fetching the document", async () => {
    const sections = state.sections;
    state.sections = ["records"];
    try {
      const id = randomUUID();
      for (const parent of [project, finance, meeting]) {
        expect((await upload(parent)).status).toBe(403);
        const query = new URLSearchParams({ section: parent.section, parent: parent.id });
        expect(
          (await listDocuments(new Request(`http://localhost/api/admin/documents?${query}`)))
            .status,
        ).toBe(403);
        for (const result of await Promise.all([
          setDocumentVisibilityAction(parent, id, true),
          documentDownloadAction(parent, id),
          removeDocumentAction(parent, id),
        ]))
          expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } });
      }
    } finally {
      state.sections = sections;
    }
  });

  it.each([project, finance, meeting])(
    "keeps $section private by default and enforces parent publication on download",
    async (parent) => {
      const uploaded = await upload(parent);
      expect(uploaded.status).toBe(201);
      const { data } = await uploaded.json();
      expect(data).toMatchObject({ isPublic: false, name: "Report.pdf" });
      expect((await publicDownload(parent, data.id)).status).toBe(404);
      expect(await setDocumentVisibilityAction(parent, data.id, true)).toMatchObject({
        data: { isPublic: true },
      });
      expect((await publicDownload(parent, data.id)).status).toBe(307);
      state.published = false;
      try {
        expect((await publicDownload(parent, data.id)).status).toBe(404);
      } finally {
        state.published = true;
      }
      expect(await removeDocumentAction(parent, data.id, reason)).toMatchObject({ ok: true });
    },
  );

  it("assembles valid chunks and gives a short lived signed URL; delete removes bytes and audits", async () => {
    const token = randomUUID();
    const size = 10 * 1024 * 1024;
    const chunk = new Uint8Array(4 * 1024 * 1024);
    chunk.set(pdf);
    expect((await upload(project, chunk, size, 0, token)).status).toBe(202);
    expect((await upload(project, chunk, size, 1, token)).status).toBe(202);
    const complete = await upload(project, chunk.slice(0, 2 * 1024 * 1024), size, 2, token);
    expect(complete.status).toBe(201);
    const {
      data: { id },
    } = await complete.json();
    expect(id).not.toBe(token);
    const signed = await documentDownloadAction(project, id);
    expect(signed.ok).toBe(true);
    if (!signed.ok) throw new Error(signed.error.message);
    const url = new URL(signed.data, "http://localhost");
    const object = url.pathname.split("/").at(-1)!;
    const expires = Number(url.searchParams.get("expires"));
    expect(expires - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(DOCUMENT_LINK_SECONDS);
    expect(expires - Math.floor(Date.now() / 1000)).toBeGreaterThan(0);
    expect(sandboxDocumentResponse(object, new URL(url.pathname, url)).status).toBe(404);
    const response = sandboxDocumentResponse(object, url);
    expect(response.status).toBe(200);
    expect((await response.arrayBuffer()).byteLength).toBe(size);
    const clock = vi.spyOn(Date, "now").mockReturnValue(expires * 1000);
    const expired = sandboxDocumentResponse(object, url);
    expect(expired.status).toBe(404);
    expect(await expired.text()).toContain("Document unavailable");
    clock.mockRestore();
    expect(await removeDocumentAction(project, id)).toMatchObject({ ok: true });
    expect(sandboxDocumentResponse(object, url).status).toBe(404);
    expect(await documentDownloadAction(project, id)).toMatchObject({
      error: { code: "not_found" },
    });
    expect(getAdminStore().appendAudit).toHaveBeenCalledWith(
      "document.delete",
      "project",
      "project",
      expect.objectContaining({ id }),
      null,
      expect.objectContaining({ actor: "test-officer" }),
    );
  });

  it("rejects direct removal by a Meeting-only officer even with corrections enabled", async () => {
    const { data } = await (await upload(meeting)).json();
    const sections = state.sections;
    state.sections = ["meetings"];
    state.superAdmin = false;
    state.allowCorrections = true;
    try {
      expect(await removeDocumentAction(meeting, data.id, reason)).toMatchObject({
        error: { code: "forbidden" },
      });
      expect(await documentDownloadAction(meeting, data.id)).toMatchObject({ ok: true });
    } finally {
      state.sections = sections;
      state.superAdmin = true;
      state.allowCorrections = false;
    }
    expect(await removeDocumentAction(meeting, data.id)).toMatchObject({ ok: true });
  });

  it("keeps the client retry token separate from the identity of a removed upload", async () => {
    const token = randomUUID();
    const original = (await (await upload(project, pdf, pdf.length, 0, token)).json()).data;
    const retried = (await (await upload(project, pdf, pdf.length, 0, token)).json()).data;
    expect(original.id).not.toBe(token);
    expect(retried.id).toBe(original.id);

    const removed = await removeDocumentAction(project, original.id, reason);
    if (!removed.ok) throw new Error(removed.error.message);
    const other = (await (await upload(finance, pdf, pdf.length, 0, token)).json()).data;
    expect(other.id).not.toBe(original.id);
    expect(await restoreSandboxTrash(removed.data.trashId, "Fixture")).toMatchObject({
      ok: true,
      data: { unavailableFiles: 0 },
    });
    expect(await documentDownloadAction(project, original.id)).toMatchObject({ ok: true });
  });

  it("requires the approved term and exact file name before removing an upload", async () => {
    const { data } = await (await upload(finance)).json();
    const expected = { termId: finance.id, name: data.name };
    for (const stale of [
      { ...expected, termId: "other-term" },
      { ...expected, name: "Other.pdf" },
    ])
      expect(await removeDocumentAction(finance, data.id, reason, stale)).toMatchObject({
        ok: false,
        error: { code: "conflict" },
      });
    expect(await documentDownloadAction(finance, data.id)).toMatchObject({ ok: true });
    const removed = await removeDocumentAction(finance, data.id, reason, expected);
    expect(removed).toMatchObject({
      ok: true,
      data: { trashId: expect.any(String) },
    });
    expect(await documentDownloadAction(finance, data.id)).toMatchObject({
      error: { code: "not_found" },
    });
    if (!removed.ok) throw new Error(removed.error.message);
    const trashId = removed.data.trashId;
    expect(listSandboxTrash({ kind: "uploaded_document" })).toContainEqual(
      expect.objectContaining({ id: trashId }),
    );
    expect(await restoreSandboxTrash(trashId, "Fixture")).toMatchObject({
      ok: true,
      data: { unavailableFiles: 0 },
    });
    const restored = await documentDownloadAction(finance, data.id);
    if (!restored.ok) throw new Error(restored.error.message);
    const url = new URL(restored.data, "http://localhost:3002");
    const bytes = await sandboxDocumentResponse(`${data.id}.pdf`, url).arrayBuffer();
    expect(new Uint8Array(bytes)).toEqual(pdf);
  });

  it.each([project, finance])(
    "given a $section upload, uses one Trash RPC for direct and approved deletion and rejects an approval after a term switch",
    async (parent) => {
      const id = randomUUID();
      const name = 'Council budget, "final".pdf';
      const isFinance = parent.section === "finances";
      const table = isFinance ? "finance_documents" : "council_document_attachments";
      const removing = isFinance ? "upload_removing" : "removing";
      const original = {
        id,
        term_id: "term",
        [removing]: false,
        first_published_at: "2026-11-20T02:00:00Z",
        ...(isFinance
          ? { title: name, format: proof, upload_bytes: pdf.length, status: "Published" }
          : { name, mime: proof, bytes: pdf.length, is_public: true, project_id: parent.id }),
      };
      let row: (typeof original & Partial<Record<typeof removing, boolean>>) | undefined = {
        ...original,
      };
      const storedBytes = pdf;
      let switchOnRead = true;
      const trashId = randomUUID();
      const transport = vi.fn(async (url: string, init: RequestInit) => {
        const path = new URL(url).pathname;
        if (path === `/rest/v1/${table}` && init.method === "GET") {
          const response = Response.json(row ? [row] : []);
          if (switchOnRead) state.activeTerm = "other-term";
          return response;
        }
        if (path === "/rest/v1/rpc/admin_trash_uploaded_document") {
          const body = JSON.parse(init.body as string);
          if (body.p_term_id !== state.activeTerm) return Response.json({ status: "term_changed" });
          row = undefined;
          return Response.json({
            status: "deleted",
            trashId,
            storagePaths: [`council-documents/${id}.pdf`],
          });
        }
        if (path === "/rest/v1/rpc/admin_trash_claim_storage")
          return Response.json({
            lease: randomUUID(),
            objects: [
              {
                bucket: "council-documents",
                path: `${id}.pdf`,
                trash_path: `${trashId}/council-documents/${id}.pdf`,
                state: "pending",
              },
            ],
          });
        if (path === "/storage/v1/object/move") return new Response(null, { status: 500 });
        if (path === `/storage/v1/object/info/council-documents/${id}.pdf`)
          return Response.json({});
        if (path === "/rest/v1/rpc/admin_trash_object_state") {
          expect(JSON.parse(init.body as string).p_states).toEqual([]);
          return Response.json({ trashId });
        }
        throw new Error(`Unexpected ${init.method} ${path}`);
      });
      vi.stubEnv("SUPABASE_URL", "https://documents.test.invalid");
      vi.stubEnv("SUPABASE_ANON_KEY", "test-anon");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service");
      vi.stubGlobal("fetch", transport);
      try {
        const expected = { termId: "term", name };
        const approve = () => removeDocumentAction(parent, id, reason, expected);
        expect(await approve()).toMatchObject({
          ok: false,
          error: {
            code: "conflict",
            message: "The document term has changed. Review the request again.",
          },
        });
        expect(row).toEqual(original);
        expect(storedBytes).toEqual(pdf);
        expect(transport).toHaveBeenCalledTimes(2);
        const [rpcUrl, rpc] = transport.mock.calls[1]!;
        expect(new URL(rpcUrl).pathname).toBe("/rest/v1/rpc/admin_trash_uploaded_document");
        expect(new Headers(rpc.headers).get("x-admin-storage-origin")).toBe(
          "https://documents.test.invalid",
        );
        expect(rpc.method).toBe("POST");
        expect(JSON.parse(rpc.body as string)).toEqual({
          p_section: parent.section,
          p_parent_id: parent.id,
          p_term_id: "term",
          p_document_id: id,
          p_name: name,
          p_mime: proof,
          p_bytes: pdf.length,
          p_is_public: true,
          p_was_public: true,
          p_approval_scoped: true,
        });

        state.activeTerm = "term";
        switchOnRead = false;
        expect(await approve()).toMatchObject({
          ok: true,
          data: { trashId, storageCleanupIncomplete: true },
        });
        expect(row).toBeUndefined();
        expect(storedBytes).toEqual(pdf);
        expect(await documentDownloadAction(parent, id)).toMatchObject({
          ok: false,
          error: { code: "not_found" },
        });
        expect(
          transport.mock.calls.some(([, request]) => ["PATCH", "DELETE"].includes(request.method!)),
        ).toBe(false);
        row = { ...original };
        transport.mockClear();
        expect(await removeDocumentAction(parent, id, reason)).toMatchObject({
          ok: true,
          data: { trashId, storageCleanupIncomplete: true },
        });
        const [directUrl, direct] = transport.mock.calls[1]!;
        expect(new URL(directUrl).pathname).toBe("/rest/v1/rpc/admin_trash_uploaded_document");
        expect(JSON.parse(direct.body as string)).toMatchObject({ p_approval_scoped: false });
        expect(new Headers(direct.headers).get("x-admin-actor")).toBe("test-officer");
        expect(
          transport.mock.calls.some(([, request]) => ["PATCH", "DELETE"].includes(request.method!)),
        ).toBe(false);
      } finally {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        state.activeTerm = "term";
      }
    },
  );

  it.each([
    ["finances", "funds"],
    ["meetings", "documents"],
    ["projects", null],
  ] as const)(
    "keeps %s listings and downloads in sync when their public section is switched off",
    async (section, setting) => {
      const parent = { finances: finance, meetings: meeting, projects: project }[section];
      const {
        data: { id },
      } = await (await upload(parent)).json();
      expect(await setDocumentVisibilityAction(parent, id, true)).toMatchObject({ ok: true });
      const listed = () =>
        publicUploadedDocuments(section, { termId: "term", parentId: parent.id });
      try {
        expect(await listed()).toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
        expect((await publicDownload(parent, id)).status).toBe(307);
        if (setting) state.siteSections = state.siteSections.filter((value) => value !== setting);
        else state.projectDocuments = false;
        expect(await listed()).not.toEqual(
          expect.arrayContaining([expect.objectContaining({ id })]),
        );
        expect((await publicDownload(parent, id)).status).toBe(404);
      } finally {
        state.siteSections = ["funds", "documents"];
        state.projectDocuments = true;
        await removeDocumentAction(parent, id, reason);
      }
    },
  );

  it("lets officers unpublish with corrections and a reason, and reserves removal for super admins", async () => {
    const {
      data: { id },
    } = await (await upload(finance)).json();
    const forbidden = { ok: false, error: { code: "forbidden" } };
    try {
      expect(await setDocumentVisibilityAction(finance, id, true)).toMatchObject({ ok: true });
      state.superAdmin = false;
      expect(await setDocumentVisibilityAction(finance, id, false, reason)).toMatchObject(
        forbidden,
      );
      expect(await removeDocumentAction(finance, id, reason)).toMatchObject(forbidden);
      state.allowCorrections = true;
      expect(await setDocumentVisibilityAction(finance, id, false)).toMatchObject(forbidden);
      expect(await setDocumentVisibilityAction(finance, id, false, reason)).toMatchObject({
        ok: true,
        data: { isPublic: false, wasPublic: true },
      });
      expect(await removeDocumentAction(finance, id)).toMatchObject(forbidden);
      state.allowCorrections = false;
      expect(await removeDocumentAction(finance, id, reason)).toMatchObject(forbidden);
      state.allowCorrections = true;
      expect(await removeDocumentAction(finance, id, reason)).toMatchObject(forbidden);
      state.superAdmin = true;
      expect(await removeDocumentAction(finance, id, reason)).toMatchObject({ ok: true });
      expect(appended).toHaveBeenCalledWith(
        "document.update",
        "finance_documents",
        "term",
        expect.objectContaining({ id, isPublic: true }),
        expect.objectContaining({ id, isPublic: false, wasPublic: true }),
        expect.objectContaining({ reason }),
      );
      expect(appended).toHaveBeenCalledWith(
        "document.delete",
        "finance_documents",
        "term",
        expect.objectContaining({ id, isPublic: false, wasPublic: true }),
        null,
        expect.objectContaining({ reason }),
      );
    } finally {
      state.superAdmin = true;
      state.allowCorrections = false;
      await removeDocumentAction(finance, id, reason);
    }
  });

  it("requires a valid reason from a super admin and audits both changes with corrections off", async () => {
    const {
      data: { id },
    } = await (await upload(finance)).json();
    const forbidden = { ok: false, error: { code: "forbidden" } };
    expect(await setDocumentVisibilityAction(finance, id, true)).toMatchObject({ ok: true });
    expect(await removeDocumentAction(finance, id)).toMatchObject(forbidden);
    for (const invalid of [undefined, "too short", "a".repeat(501)]) {
      expect(await setDocumentVisibilityAction(finance, id, false, invalid)).toMatchObject(
        forbidden,
      );
    }
    expect(await setDocumentVisibilityAction(finance, id, false, reason)).toMatchObject({
      ok: true,
      data: { isPublic: false, wasPublic: true },
    });
    for (const invalid of [undefined, "too short", "a".repeat(501)]) {
      expect(await removeDocumentAction(finance, id, invalid)).toMatchObject(forbidden);
    }
    expect(await removeDocumentAction(finance, id, reason)).toMatchObject({ ok: true });
    expect(appended).toHaveBeenCalledWith(
      "document.update",
      "finance_documents",
      "term",
      expect.objectContaining({ id, isPublic: true }),
      expect.objectContaining({ id, isPublic: false }),
      expect.objectContaining({ reason }),
    );
    expect(appended).toHaveBeenCalledWith(
      "document.delete",
      "finance_documents",
      "term",
      expect.objectContaining({ id, isPublic: false }),
      null,
      expect.objectContaining({ reason }),
    );
  });
});
