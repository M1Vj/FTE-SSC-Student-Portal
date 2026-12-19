import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { termLabel } from "@/domain/terms";
import type { UploadedDocument } from "@/domain/document-uploads";
import {
  DOCUMENT_BUCKET,
  documentObjectPath,
  removeDocumentBytes,
  sandboxDocumentResponse,
  signDocument,
  storeDocumentBytes,
} from "@/server/admin/document-storage";
import { isTrashObjectPath } from "@/server/admin/hard-delete-storage";
import {
  listSandboxTrash,
  purgeSandboxTrash,
  restoreSandboxTrash,
} from "@/server/admin/sandbox-trash";
import { sandboxDocumentRows, type DocumentScope } from "@/server/admin/sandbox-documents";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";

vi.mock("server-only", () => ({}));

const actor = { actor: "Synthetic admin", requestId: "document-parent-delete" };
const reason = "Remove this disposable document parent.";

it("cleans each parent after commit and preserves the sibling's rows, objects and audit", async () => {
  const store = new SandboxAdminStore();
  const current = await store.getCurrentTerm();
  const old = (await store.listTerms()).find(({ id }) => id !== current.id)!;
  const [project, sibling] = await store.listProjects();
  const [meeting] = await store.listMeetings();
  const created: UploadedDocument[] = [];
  async function seed(scope: DocumentScope, entity: string) {
    const doc: UploadedDocument = {
      id: randomUUID(),
      name: "Attachment.pdf",
      type: "application/pdf",
      bytes: 8,
      removing: false,
      isPublic: false,
      wasPublic: false,
    };
    created.push(doc);
    await storeDocumentBytes(doc, new TextEncoder().encode("%PDF-1.7"));
    sandboxDocumentRows.set(doc.id, { ...doc, scope });
    await store.appendAudit(
      "document.insert",
      entity,
      scope.id,
      null,
      { ...doc, term_id: scope.termId },
      actor,
    );
    return doc;
  }
  function readSigned(doc: UploadedDocument, token: string) {
    return sandboxDocumentResponse(documentObjectPath(doc), new URL(token, "http://localhost"));
  }
  async function remove(
    kind: "project" | "meeting" | "term",
    id: string,
    label: string,
    docs: UploadedDocument[],
  ) {
    const links = await Promise.all(docs.map(signDocument));
    const result = await store.hardDelete(kind, id, { confirmText: label, reason }, actor);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(
      result.data.storagePaths.filter((path) => path.startsWith(DOCUMENT_BUCKET)).sort(),
    ).toEqual(docs.map((doc) => `${DOCUMENT_BUCKET}/${documentObjectPath(doc)}`).sort());
    expect(result.data.trashId).toEqual(expect.any(String));
    docs.forEach((doc, index) => {
      expect(sandboxDocumentRows.has(doc.id)).toBe(false);
      expect(readSigned(doc, links[index]!).status).toBe(404);
    });
    return result.data.trashId;
  }
  try {
    const projectDoc = await seed(
      { section: "projects", id: project!.id, termId: current.id, locked: false },
      "project",
    );
    const siblingDoc = await seed(
      { section: "projects", id: sibling!.id, termId: current.id, locked: false },
      "project",
    );
    const meetingDoc = await seed(
      { section: "meetings", id: meeting!.id, termId: current.id, locked: true },
      "meeting",
    );
    sandboxDocumentRows.get(meetingDoc.id)!.removing = true;
    const financeDoc = await seed(
      { section: "finances", id: old.id, termId: old.id, locked: false },
      "finance_documents",
    );
    const historicProject = await seed(
      { section: "projects", id: "historic-project", termId: old.id, locked: false },
      "project",
    );
    const historicMeeting = await seed(
      { section: "meetings", id: "historic-meeting", termId: old.id, locked: false },
      "meeting",
    );
    const siblingLink = await signDocument(siblingDoc);

    const before = {
      projects: await store.listProjects(),
      meetings: await store.listMeetings(),
      terms: await store.listTerms(),
    };
    const projectTrash = await remove("project", project!.id, project!.name, [projectDoc]);
    const meetingTrash = await remove("meeting", meeting!.id, meeting!.title, [meetingDoc]);
    const termTrash = await remove("term", old.id, old.label || termLabel(old), [
      financeDoc,
      historicProject,
      historicMeeting,
    ]);
    expect(sandboxDocumentRows.has(siblingDoc.id)).toBe(true);
    expect(readSigned(siblingDoc, siblingLink).status).toBe(200);
    const audit = await store.listAudit(50, true);
    expect(
      audit.filter((entry) => entry.action === "document.insert").map(({ entityId }) => entityId),
    ).toEqual([sibling!.id]);
    expect(
      audit
        .filter((entry) => entry.action.endsWith(".hard_delete"))
        .map(({ entityId }) => entityId),
    ).toEqual(expect.arrayContaining([project!.id, meeting!.id, old.id]));
    for (const trashId of [projectTrash, meetingTrash, termTrash]) {
      expect(listSandboxTrash({})).toContainEqual(expect.objectContaining({ id: trashId }));
      await expect(restoreSandboxTrash(trashId, actor.actor)).resolves.toMatchObject({
        ok: true,
        data: { skippedLinks: [], unavailableFiles: 0 },
      });
    }
    expect(await store.listProjects()).toEqual(before.projects);
    expect(await store.listMeetings()).toEqual(before.meetings);
    expect(await store.listTerms()).toEqual(before.terms);
    for (const doc of [projectDoc, meetingDoc, financeDoc, historicProject, historicMeeting]) {
      expect(sandboxDocumentRows.has(doc.id)).toBe(true);
      expect(sandboxDocumentRows.get(doc.id)?.removing).toBe(false);
      expect(readSigned(doc, await signDocument(doc)).status).toBe(200);
    }
  } finally {
    for (const doc of created) {
      sandboxDocumentRows.delete(doc.id);
      await removeDocumentBytes(documentObjectPath(doc), "sandbox");
    }
  }
});

it("accepts only allowlisted document storage object keys", () => {
  const key = `${randomUUID()}.pdf`;
  expect(isTrashObjectPath(DOCUMENT_BUCKET, key)).toBe(true);
  expect(isTrashObjectPath(DOCUMENT_BUCKET, "../elsewhere.pdf")).toBe(false);
  expect(
    isTrashObjectPath("admin-public-media", `https://outside.example.invalid/events/${key}`),
  ).toBe(false);
});

it("given two sandbox projects share a file, the first restore keeps its bytes when the second is purged", async () => {
  const store = new SandboxAdminStore();
  const doc: UploadedDocument = {
    id: randomUUID(),
    type: "application/pdf",
    name: "Shared.pdf",
    bytes: 15,
    isPublic: false,
    wasPublic: false,
    removing: false,
  };
  const bytes = new TextEncoder().encode("%PDF-1.7\nshared");
  const path = documentObjectPath(doc);
  const reference = `${DOCUMENT_BUCKET}/${path}`;
  await storeDocumentBytes(doc, bytes);
  const token = new URL(await signDocument(doc), "http://localhost");
  const ids = [];
  try {
    for (const name of ["First shared project", "Second shared project"]) {
      const project = await store.createProject(
        { name, status: "Completed", summary: "Shared bytes", published: true },
        actor,
      );
      if (!project.ok) throw new Error(project.error.message);
      const state = Reflect.get(globalThis, "__fteAdminSandbox");
      state.projectDetails[project.data.id].documents = [
        { id: doc.id, label: doc.name, filePath: reference },
      ];
      ids.push(project.data.id);
    }
    const first = await store.hardDelete(
      "project",
      ids[0]!,
      { confirmText: "First shared project", reason },
      actor,
    );
    expect(first).toMatchObject({ ok: true, data: { storagePaths: [] } });
    expect(sandboxDocumentResponse(path, token).status).toBe(200);
    const second = await store.hardDelete(
      "project",
      ids[1]!,
      { confirmText: "Second shared project", reason },
      actor,
    );
    expect(second).toMatchObject({ ok: true, data: { storagePaths: [reference] } });
    expect(sandboxDocumentResponse(path, token).status).toBe(404);
    if (!first.ok || !second.ok) throw new Error("Fixture could not be deleted.");
    expect(await restoreSandboxTrash(first.data.trashId, actor.actor)).toMatchObject({
      ok: true,
      data: { unavailableFiles: 0 },
    });
    expect(purgeSandboxTrash(second.data.trashId)).toEqual([second.data.trashId]);
    const restored = sandboxDocumentResponse(path, token);
    expect(restored.status).toBe(200);
    expect(new Uint8Array(await restored.arrayBuffer())).toEqual(bytes);
  } finally {
    await removeDocumentBytes(path, "sandbox");
  }
});
