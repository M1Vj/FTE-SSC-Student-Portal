import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  mode: vi.fn(),
  body: vi.fn(),
  reader: vi.fn(),
  store: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-admin", () => ({ hasAdminSession: vi.fn() }));
vi.mock("@/lib/auth/api-input", () => ({ readBoundedJson: mocks.body }));
vi.mock("@/domain/supabase-board-repository", () => ({ getSiteSettings: vi.fn() }));
vi.mock("@/server/admin/actor", () => ({ withIdempotencyKey: (actor: unknown) => actor }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/data-mode", () => ({ getDataMode: mocks.mode }));
vi.mock("@/server/admin/reader", () => ({ adminReader: { getSiteSettings: mocks.reader } }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: mocks.store }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: mocks.revalidate }));

import { saveSiteSettingsAction } from "../app/(admin)/admin/settings/actions";
import { PUT } from "../app/api/admin/site-settings/route";

const writeRequest = () =>
  new Request("http://localhost/api/admin/site-settings", { method: "PUT", body: "{" });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.guard.mockResolvedValue({
    ok: true,
    mode: "sandbox",
    data: { actor: "fictional-admin@example.invalid", requestId: "settings-unavailable" },
  });
  mocks.mode.mockReturnValue("unavailable");
  mocks.body.mockRejectedValue(new Error("Fictional JSON failure"));
});

describe("site settings saves without a configured store", () => {
  it("returns a sanitized 503 before reading JSON", async () => {
    const response = await PUT(writeRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "upstream_error" });
    expect(response.headers.has("Retry-After")).toBe(false);
    expect(mocks.guard.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.mode.mock.invocationCallOrder[0],
    );
    expect(mocks.body).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("returns a typed save error before reading form fields or stored settings", async () => {
    const form = new FormData();
    const visits = vi.spyOn(form, "forEach");

    const result = await saveSiteSettingsAction(null, form);

    expect(result).toEqual({
      ok: false,
      error: {
        code: "upstream_error",
        message: "Settings could not be saved. Please try again later.",
      },
    });
    expect(mocks.guard.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.mode.mock.invocationCallOrder[0],
    );
    expect(visits).not.toHaveBeenCalled();
    expect(mocks.reader).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each([
    ["forbidden", 403],
    ["rate_limited", 429],
  ])("preserves the %s guard result", async (code, status) => {
    const denial = { ok: false, error: { code, message: "Fictional denial" } };
    mocks.guard.mockResolvedValue(denial);
    const form = new FormData();
    const visits = vi.spyOn(form, "forEach");

    const response = await PUT(writeRequest());

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: code });
    if (status === 429) expect(response.headers.get("Retry-After")).toBe("60");
    expect(await saveSiteSettingsAction(null, form)).toEqual(denial);
    expect(mocks.mode).not.toHaveBeenCalled();
    expect(mocks.body).not.toHaveBeenCalled();
    expect(visits).not.toHaveBeenCalled();
    expect(mocks.reader).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each(["sandbox", "live"])("keeps existing validation in %s mode", async (mode) => {
    mocks.mode.mockReturnValue(mode);
    const form = new FormData();
    const visits = vi.spyOn(form, "forEach");

    const response = await PUT(writeRequest());

    expect(response.status).toBe(400);
    expect(mocks.body).toHaveBeenCalledOnce();
    expect(await saveSiteSettingsAction(null, form)).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(visits).toHaveBeenCalledOnce();
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.reader).not.toHaveBeenCalled();
  });
});
