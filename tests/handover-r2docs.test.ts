import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublishedDocumentRows } from "@/components/public/published-document-uploads";
import { GET, POST } from "../app/api/admin/documents/route";
import { GET as download } from "../app/api/documents/[section]/[id]/route";
import { loadDocuments, uploadDocument } from "@/components/admin/shared/document-upload-client";
import { DOCUMENT_CHUNK_BYTES } from "@/domain/document-uploads";

const store = vi.hoisted(() => ({
  getCurrentTerm: vi.fn(),
  getAdminProject: vi.fn(),
  listTerms: vi.fn(),
  appendAudit: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
const mode = vi.hoisted(() => vi.fn(() => "sandbox"));
vi.mock("@/server/admin/data-mode", () => ({ getDataMode: mode }));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: async () => ({ sections: ["projects"] }),
}));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: { actor: "test", requestId: "test" } }),
}));
vi.mock("@/server/admin/sandbox-store", () => ({ sandboxHasDocumentParent: () => true }));
vi.mock("@/lib/files/compress-upload", () => ({
  MAX_RAW_UPLOAD_BYTES: 25 * 1024 * 1024,
  compressUploadFile: async (file: File) => ({ file }),
}));

const parent = { section: "projects", id: "same-slug", projectId: "P1", termId: "A" } as const;
const id = "11111111-1111-4111-8111-111111111111";
const params = Promise.resolve({ section: "projects", id });
function request(query: string, method: "GET" | "POST") {
  const url = new URL("https://unit.invalid/api/admin/documents?section=projects&parent=same-slug");
  url.search += "&" + query;
  if (method === "GET") return GET(new Request(url));
  url.search += `&name=test.pdf&upload=${id}&index=0&size=8`;
  return POST(
    new Request(url, {
      method,
      headers: { "Content-Type": "application/pdf" },
      body: "%PDF-1.7",
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("project documents belong to the rendered project and term", () => {
  beforeEach(() => {
    store.getCurrentTerm.mockResolvedValue({ id: "B" });
    store.getAdminProject.mockResolvedValue({ id: "P2", slug: parent.id, published: false });
    store.appendAudit.mockClear();
  });

  it.each(["GET", "POST"] as const)(
    "rejects stale or unbound %s before reading files or writing",
    async (method) => {
      for (const query of [
        "projectId=P1&termId=A",
        "projectId=P2&termId=A",
        "projectId=P1&termId=B",
        "projectId=P2",
        "termId=B",
        "",
      ]) {
        const response = await request(query, method);
        expect(response.status).toBe(409);
        expect((await response.json()).error.message).toMatch(/reload/i);
      }
      expect(store.appendAudit).not.toHaveBeenCalled();
    },
  );

  it("allows a matching rendered project", async () => {
    expect((await request("projectId=P2&termId=B", "GET")).status).toBe(200);
    expect((await request("projectId=P2&termId=B", "POST")).status).toBe(201);
    expect(store.appendAudit).toHaveBeenCalledOnce();
  });

  it("requires an editor reload for missing or stale bindings instead of retrying the same query", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ ok: false, error: { message: "Reload the editor." } }, { status: 409 }),
    );
    vi.stubGlobal("fetch", fetch);
    const signal = new AbortController().signal;
    await expect(loadDocuments({ ...parent, termId: null }, signal)).rejects.toMatchObject({
      retryable: false,
    });
    expect(fetch).not.toHaveBeenCalled();
    await expect(loadDocuments(parent, signal)).rejects.toMatchObject({ retryable: false });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("sends the same project and term on list and every chunk", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return Response.json({ ok: true, data: [] });
    });
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload = {};
        status = 202;
        response = { ok: true, data: { id } };
        onload!: () => void;
        open(_method: string, url: string) {
          urls.push(url);
          if (url.includes("index=1")) this.status = 201;
        }
        setRequestHeader() {}
        send() {
          this.onload();
        }
      },
    );
    await loadDocuments(parent, new AbortController().signal);
    const file = new File([new Uint8Array(DOCUMENT_CHUNK_BYTES + 1)], "a.pdf", {
      type: "application/pdf",
    });
    await uploadDocument(parent, id, file, vi.fn());
    expect(urls).toHaveLength(3);
    for (const url of urls) {
      expect(Object.fromEntries(new URL(url, "https://unit.invalid").searchParams)).toMatchObject({
        parent: parent.id,
        projectId: parent.projectId,
        termId: parent.termId,
      });
    }
  });
});

describe("public download recovery", () => {
  it("distinguishes identically named downloads without exposing their IDs in labels", () => {
    const file = { name: "Agenda.pdf", type: "application/pdf", bytes: 100 } as const;
    const html = renderToStaticMarkup(
      createElement(PublishedDocumentRows, {
        section: "meetings",
        documents: [
          { ...file, id },
          { ...file, id: "22222222-2222-4222-8222-222222222222" },
        ],
      }),
    );
    expect(html).toContain('aria-label="Download Agenda.pdf (1 of 2)"');
    expect(html).toContain('aria-label="Download Agenda.pdf (2 of 2)"');
  });

  it("treats an unavailable backend as temporary, without signing a file", async () => {
    mode.mockReturnValueOnce("unavailable");
    const response = await download(new Request("https://unit.invalid"), { params });
    expect(response.status).toBe(503);
    expect(response.headers.get("location")).toBeNull();
  });

  it.each([404, 503])("provides a safe recovery page for %i", async (status) => {
    if (status === 404) store.listTerms.mockResolvedValueOnce([]);
    else store.listTerms.mockRejectedValueOnce(new Error("private backend detail"));
    const response = await download(new Request("https://unit.invalid"), { params });
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("<h1>");
    expect(html).toContain('href="/"');
    expect(html).not.toContain("private backend detail");
    if (status === 503) expect(html).toContain("Try again");
  });
});
