import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { SandboxAdminStore } from "../src/server/admin/sandbox-store";
import {
  portraitUrl,
  readSandboxPortrait,
  saveOfficerPhoto,
} from "../src/server/admin/officer-portraits";
import { GET } from "../app/api/sandbox/officer-portraits/[officerId]/[filename]/route";
import { jpegPhoto } from "./fixtures/officer-photo-bytes";

const ctx = { actor: "photo-admin", requestId: "photo-storage-test" };
const jpeg = jpegPhoto();
describe("photo storage lifecycle", () => {
  it("uploads, replaces after DB success, removes, and audits both writes", async () => {
    const store = new SandboxAdminStore();
    const first = await saveOfficerPhoto(store, "A", jpeg, ctx);
    expect(first.ok).toBe(true);
    const old = (await store.listOfficers()).find((row) => row.id === "A")!.portraitPath!;
    expect(await readSandboxPortrait(old)).toEqual(jpeg);
    expect(first.ok && first.data.portraitPath).toMatch(/^\/api\/sandbox\/officer-portraits\/A\//);
    const second = await saveOfficerPhoto(store, "A", jpeg, ctx);
    expect(second.ok).toBe(true);
    const next = (await store.listOfficers()).find((row) => row.id === "A")!.portraitPath!;
    expect(next).not.toBe(old);
    expect(await readSandboxPortrait(old)).toBeNull();
    expect(await readSandboxPortrait(next)).toEqual(jpeg);
    expect((await saveOfficerPhoto(store, "A", null, ctx)).ok).toBe(true);
    expect(await readSandboxPortrait(next)).toBeNull();
    expect(
      (await store.listOfficers()).find((row) => row.id === "A")!.portraitPath,
    ).toBeUndefined();
    const photoAudits = (await store.listAudit(10)).filter(
      (row) => row.action === "officer.update",
    );
    expect(photoAudits).toHaveLength(3);
    expect(photoAudits[0]?.before).toHaveProperty("portraitPath", next);
    expect(photoAudits[0]?.after).not.toHaveProperty("portraitPath");
  });
  it("keeps the existing file if the database refuses a replacement", async () => {
    const store = new SandboxAdminStore();
    await saveOfficerPhoto(store, "A", jpeg, ctx);
    const old = (await store.listOfficers()).find((row) => row.id === "A")!.portraitPath!;
    const spy = vi
      .spyOn(store, "setOfficerPortrait")
      .mockResolvedValueOnce({ ok: false, error: { code: "upstream_error", message: "Failed" } });
    expect((await saveOfficerPhoto(store, "A", jpeg, ctx)).ok).toBe(false);
    expect(await readSandboxPortrait(old)).toEqual(jpeg);
    spy.mockRestore();
    await saveOfficerPhoto(store, "A", null, ctx);
  });
  it("rejects unsafe paths at the persistence boundary and preserves legacy paths", async () => {
    const store = new SandboxAdminStore();
    const current =
      (await store.listOfficers()).find((row) => row.id === "A")?.portraitPath ?? null;
    const legacy = "/images/officers/mara.jpg";
    for (const path of [
      "https://example.test/photo.jpg",
      "../x.jpg",
      "officer-portraits/B/12345678-1234-4234-9234-123456789abc.jpg",
    ])
      expect((await store.setOfficerPortrait("A", path, current, ctx)).ok).toBe(false);
    expect((await store.setOfficerPortrait("A", legacy, current, ctx)).ok).toBe(true);
    expect(portraitUrl(legacy, "A")).toBe(legacy);
    expect(await store.setOfficerPortrait("A", null, null, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect((await store.setOfficerPortrait("A", null, legacy, ctx)).ok).toBe(true);
  });
  it("serves sandbox bytes only during development in sandbox mode", async () => {
    const store = new SandboxAdminStore();
    await saveOfficerPhoto(store, "A", jpeg, ctx);
    const path = (await store.listOfficers()).find((row) => row.id === "A")!.portraitPath!;
    const params = Promise.resolve({ officerId: "A", filename: path.split("/")[2]! });
    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("FTE_DATA_MODE", "sandbox");
      const prodResponse = await GET(new Request("http://localhost/photo"), { params });
      expect(prodResponse.status).toBe(404);
      expect(await prodResponse.text()).toBe("");

      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("FTE_DATA_MODE", "");
      const implicitDevResponse = await GET(new Request("http://localhost/photo"), { params });
      expect(implicitDevResponse.status).toBe(404);
      expect(await implicitDevResponse.text()).toBe("");

      vi.stubEnv("FTE_DATA_MODE", "sandbox");
      vi.stubEnv("SUPABASE_URL", "https://fixture.invalid");
      const partialSupabaseResponse = await GET(new Request("http://localhost/photo"), { params });
      expect(partialSupabaseResponse.status).toBe(404);
      expect(await partialSupabaseResponse.text()).toBe("");

      vi.stubEnv("SUPABASE_URL", "");
      const response = await GET(new Request("http://localhost/photo"), { params });
      expect(response.status).toBe(200);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg);
    } finally {
      vi.unstubAllEnvs();
      await saveOfficerPhoto(store, "A", null, ctx);
    }
  });
});
