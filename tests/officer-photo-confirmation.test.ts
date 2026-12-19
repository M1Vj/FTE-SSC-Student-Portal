import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { saveOfficerPhoto } from "@/server/admin/officer-portraits";
import { jpegPhoto } from "./fixtures/officer-photo-bytes";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("portrait PATCH confirmation (#90)", () => {
  it.each(["broken-stream", "truncated", "empty", "zero-rows", "rejected"])(
    "preserves possibly committed candidates for %s",
    async (kind) => {
      vi.stubEnv("SUPABASE_URL", "https://photos.example.test");
      vi.stubEnv("SUPABASE_ANON_KEY", "synthetic");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic");
      const store = new SupabaseAdminStore("https://photos.example.test", "synthetic");
      const boundary = store as unknown as { currentTermId: () => Promise<string> };
      vi.spyOn(boundary, "currentTermId").mockResolvedValue("term-test");
      vi.spyOn(store, "listOfficers").mockResolvedValue([
        { id: "A", portraitPath: "/images/officers/legacy.jpg" } as never,
      ]);
      const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
        if (init.method !== "PATCH") return Response.json({});
        if (kind === "broken-stream")
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new Error("interrupted"));
              },
            }),
          );
        if (kind === "truncated") return new Response('[{"id":');
        if (kind === "empty") return new Response("");
        if (kind === "rejected") return Response.json({}, { status: 400 });
        return Response.json([]);
      });
      vi.stubGlobal("fetch", fetcher);
      const result = await saveOfficerPhoto(store, "A", jpegPhoto(), {
        actor: "unit-admin",
        requestId: "photo-confirmation",
      });
      expect(result.ok).toBe(false);
      const uncertain = !["zero-rows", "rejected"].includes(kind);
      expect(!result.ok && result.error.mutationApplied === true).toBe(uncertain);
      expect(fetcher.mock.calls.filter(([, init]) => init.method === "DELETE")).toHaveLength(
        uncertain ? 0 : 1,
      );
    },
  );
});
