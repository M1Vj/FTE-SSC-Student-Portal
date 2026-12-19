import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { PUT } from "../app/api/admin/site-settings/route";

const { save, revalidate } = vi.hoisted(() => ({ save: vi.fn(), revalidate: vi.fn() }));

// Isolate the write boundary. Authentication and storage modes have their own route matrix.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-admin", () => ({ hasAdminSession: vi.fn() }));
vi.mock("@/domain/supabase-board-repository", () => ({ getSiteSettings: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: { actor: "test", requestId: "section-order" } }),
}));
vi.mock("@/server/admin/actor", () => ({ withIdempotencyKey: (ctx: unknown) => ctx }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => ({ saveSiteSettings: save }) }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: revalidate }));

function putSections(sections: string[]) {
  return PUT(
    new Request("http://localhost/api/admin/site-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...DEFAULT_SITE_SETTINGS, sections }),
    }),
  );
}

describe("homepage section order at the Settings API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    save.mockImplementation(async (settings) => ({ ok: true, mode: "sandbox", data: settings }));
  });

  it.each([{ sections: ["projects"] }, { sections: ["projects", "hero"] }])(
    "rejects $sections without saving or refreshing the site",
    async ({ sections }) => {
      const response = await putSections(sections);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "invalid_payload",
        errors: ["Keep Hero first in the homepage section order."],
      });
      expect(save).not.toHaveBeenCalled();
      expect(revalidate).not.toHaveBeenCalled();
    },
  );

  it("still accepts and saves Hero by itself", async () => {
    const response = await putSections(["hero"]);
    expect(response.status).toBe(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ sections: ["hero"] }),
      expect.anything(),
    );
    expect(revalidate).toHaveBeenCalledTimes(1);
  });
});
