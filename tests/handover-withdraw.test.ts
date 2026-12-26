import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/documents/[section]/[id]/route";
import { documentScope, publicUploadedDocuments } from "@/server/admin/document-uploads";

const { entries, store } = vi.hoisted(() => ({
  entries: new Map<string, unknown>(),
  store: { getCurrentTerm: vi.fn(), getAdminProject: vi.fn(), listMeetings: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
vi.mock("next/cache", () => ({
  unstable_cache:
    (read: (...args: unknown[]) => Promise<unknown>) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify(args);
      if (!entries.has(key)) entries.set(key, await read(...args));
      return entries.get(key);
    },
}));

const id = "11111111-1111-4111-8111-111111111111";
const row = { id, name: "Report.pdf", mime: "application/pdf", bytes: 123, project_details: {} };
const path = `/object/sign/council-documents/${id}.pdf`;
const download = (section: string) =>
  GET(new Request(`https://portal.invalid/api/documents/${section}/${id}`), {
    params: Promise.resolve({ section, id }),
  });

describe("public document withdrawal", () => {
  const eligibility = vi.fn<() => Response | Promise<Response>>();
  const ready = vi.fn<() => boolean>();
  const sign = vi.fn<() => Response>();
  beforeEach(() => {
    entries.clear();
    vi.stubEnv("SUPABASE_URL", "https://documents.invalid");
    vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
    eligibility.mockImplementation(() => Response.json([row]));
    ready.mockReturnValue(true);
    sign.mockImplementation(() => Response.json({ signedURL: `${path}?test=1` }));
    const transport = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.cache).toBe("no-store");
      switch (new URL(url).pathname) {
        case "/rest/v1/rpc/public_uploaded_documents":
          return eligibility();
        case "/rest/v1/rpc/admin_document_download_ready":
          expect(JSON.parse(init.body as string)).toEqual({ p_path: id + ".pdf" });
          return Response.json(ready());
        case `/storage/v1${path}`:
          return sign();
        default:
          throw new Error("Unexpected document request");
      }
    });
    vi.stubGlobal("fetch", transport);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });

  it.each(["projects", "meetings", "finances"] as const)(
    "keeps %s lists cached but rechecks publication on every download",
    async (section) => {
      const list = () => publicUploadedDocuments(section, { termId: "published-term" });
      expect(await list()).toHaveLength(1);
      expect(await list()).toHaveLength(1);
      expect(eligibility).toHaveBeenCalledTimes(1);
      const first = await download(section);
      expect(first.status).toBe(307);
      expect(first.headers.get("location")).toContain(path);
      expect(first.headers.get("cache-control")).toContain("no-store");
      const request = vi.mocked(fetch).mock.calls[1]![1]!;
      expect(JSON.parse(request.body as string)).toEqual({
        p_section: section,
        p_term_id: null,
        p_parent_id: null,
        p_document_id: id,
      });

      // The RPC no longer finds the upload under a published term and visible parent.
      eligibility.mockReturnValueOnce(Response.json([]));
      const withdrawn = await download(section);
      expect(withdrawn.status).toBe(404);
      expect(withdrawn.headers.get("location")).toBeNull();
      expect(withdrawn.headers.get("cache-control")).toContain("no-store");
      expect(ready).toHaveBeenCalledTimes(2);
      expect(sign).toHaveBeenCalledTimes(1);
      expect((await download(section)).status).toBe(307);
      expect(eligibility).toHaveBeenCalledTimes(6);
    },
  );

  it.each(["projects", "meetings", "finances"])(
    "withholds the %s redirect if publication is withdrawn while signing",
    async (section) => {
      sign.mockImplementationOnce(() => {
        eligibility.mockReturnValueOnce(Response.json([]));
        return Response.json({ signedURL: path + "?token=withdrawn" });
      });
      const response = await download(section);
      expect(sign).toHaveBeenCalledOnce();
      expect(response.status).toBe(404);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).not.toContain("withdrawn");
    },
  );

  it.each(["outage", "hold", "replacement"])("fails closed after signing on %s", async (fault) => {
    sign.mockImplementationOnce(() => {
      if (fault === "hold") ready.mockReturnValueOnce(false);
      else
        eligibility.mockReturnValueOnce(
          fault === "outage"
            ? new Response(null, { status: 503 })
            : Response.json([{ ...row, mime: "image/png" }]),
        );
      return Response.json({ signedURL: path + "?token=hidden" });
    });
    const response = await download("projects");
    expect(response.status).toBe(fault === "outage" ? 503 : 404);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).not.toContain("token=hidden");
  });

  it("waits for a slow publication check before requesting a signature", async () => {
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<Response>();
    eligibility.mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    });
    const response = download("projects");
    await started.promise;
    expect(ready).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
    pending.resolve(Response.json([]));
    expect((await response).status).toBe(404);
    expect(sign).not.toHaveBeenCalled();
  });

  it("does not reuse a previous grant during an outage and retries a fresh read", async () => {
    expect((await download("meetings")).status).toBe(307);
    eligibility.mockReturnValueOnce(new Response(null, { status: 503 }));
    const unavailable = await download("meetings");
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("location")).toBeNull();
    expect(sign).toHaveBeenCalledTimes(1);
    expect((await download("meetings")).status).toBe(307);
  });

  it("rejects mismatched, ambiguous or hidden project rows before signing", async () => {
    const publicSections = { overview: true, results: true, evidence: true, documents: false };
    for (const rows of [
      [{ ...row, id: "22222222-2222-4222-8222-222222222222" }],
      [row, row],
      [{ ...row, project_details: { publicSections } }],
    ]) {
      eligibility.mockReturnValueOnce(Response.json(rows));
      expect((await download("projects")).status).toBe(404);
    }
    expect(ready).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it("returns a missing file when storage stops reporting the document as ready", async () => {
    ready.mockReturnValueOnce(false);
    expect((await download("finances")).status).toBe(404);
    expect(sign).not.toHaveBeenCalled();
  });
});

describe("document parent binding", () => {
  const parent = { section: "projects", id: "shared-slug" } as const;
  beforeEach(() => {
    store.getCurrentTerm.mockResolvedValue({ id: "T1" });
    store.getAdminProject.mockResolvedValue({ id: "P1", slug: parent.id, published: false });
    store.listMeetings.mockResolvedValue([{ id: "M1", status: "Held" }]);
  });

  it("resolves the project slug to its stable ID in the same term", async () => {
    await expect(documentScope(parent)).resolves.toMatchObject({ id: "P1", termId: "T1" });
    expect(store.getAdminProject).toHaveBeenCalledWith(parent.id);
  });

  it("rejects a different project slug", async () => {
    store.getAdminProject.mockResolvedValueOnce({ id: "P2", slug: "different" });
    await expect(documentScope(parent)).rejects.toMatchObject({ code: "conflict" });
  });

  it.each([parent, { section: "meetings", id: "M1" } as const])(
    "rejects a term switch during the $section lookup",
    async (target) => {
      store.getCurrentTerm.mockResolvedValueOnce({ id: "T1" }).mockResolvedValue({ id: "T2" });
      await expect(documentScope(target)).rejects.toMatchObject({ code: "conflict" });
    },
  );
});
