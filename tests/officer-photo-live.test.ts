import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminStore } from "../src/server/admin/store";
vi.mock("server-only", () => ({}));
import { portraitUrl, saveOfficerPhoto } from "../src/server/admin/officer-portraits";
import { jpegPhoto } from "./fixtures/officer-photo-bytes";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("live storage protocol (mock transport)", () => {
  it("uses a service-only write, persists a path, then deletes the old object", async () => {
    vi.stubEnv("SUPABASE_URL", "https://photos.example.test");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
    const old = "officer-portraits/A/12345678-1234-4234-9234-123456789abc.jpg";
    const order: string[] = [];
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      order.push(options.method!);
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const setter = vi.fn(async (_id: string, path: string | null, expectedPath: string | null) => {
      expect(expectedPath).toBe(old);
      order.push("database");
      return { ok: true, mode: "live", data: { id: "A", name: "Mara", portraitPath: path } };
    });
    const store = {
      mode: "live",
      listOfficers: async () => [{ id: "A", portraitPath: old }],
      setOfficerPortrait: setter,
    } as unknown as AdminStore;
    const result = await saveOfficerPhoto(store, "A", jpegPhoto(), {
      actor: "admin",
      requestId: "photo-test",
    });
    expect(result.ok).toBe(true);
    expect(order).toEqual(["POST", "database", "DELETE"]);
    const stored = setter.mock.calls[0][1] as string;
    expect(stored).toMatch(/^officer-portraits\/A\/[a-f0-9-]+\.jpg$/);
    expect(portraitUrl(stored, "A")).toBe(
      `https://photos.example.test/storage/v1/object/public/${stored}`,
    );
    expect(portraitUrl(old, "B")).toBeUndefined();
    expect(portraitUrl("https://untrusted.test/a.jpg", "A")).toBeUndefined();
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      redirect: "error",
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://photos.example.test/storage/v1/object/officer-portraits",
    );
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toEqual({
      prefixes: [old.slice("officer-portraits/".length)],
    });
  });
});
