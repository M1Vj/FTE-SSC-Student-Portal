import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  save: vi.fn(),
  store: { mode: "sandbox" },
  revalidate: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => mocks.store }));
vi.mock("@/server/admin/officer-portraits", () => ({
  saveOfficerPhoto: mocks.save,
  officerWithPortrait: (officer: unknown) => officer,
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: mocks.revalidate }));
import {
  uploadOfficerPhotoAction,
  removeOfficerPhotoAction,
} from "../src/server/admin/actions/officers";

function form(
  bytes = new Uint8Array([255, 216, 255, 224]),
  name = "photo.jpg",
  type = "image/jpeg",
) {
  const data = new FormData();
  data.set("id", "A");
  data.set("expectedUpdatedAt", "2026-01-01T00:00:00.000Z");
  data.set("photo", new File([bytes], name, { type }));
  return data;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.guard.mockResolvedValue({ ok: true, data: { actor: "admin", requestId: "photo-test" } });
  mocks.save.mockResolvedValue({ ok: true, mode: "sandbox", data: { id: "A" } });
});
describe("photo action permission and validation", () => {
  it("refuses both actions without officer-edit permission before storage", async () => {
    mocks.guard.mockResolvedValue({
      ok: false,
      error: { code: "forbidden", message: "No permission." },
    });
    expect((await uploadOfficerPhotoAction(form())).ok).toBe(false);
    expect((await removeOfficerPhotoAction(form())).ok).toBe(false);
    expect(mocks.guard).toHaveBeenCalledWith("admin-officers");
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("refuses a 3 MB PNG and a PDF named .jpg without storing anything", async () => {
    const large = new Uint8Array(3 * 1024 * 1024);
    large.set([137, 80, 78, 71, 13, 10, 26, 10]);
    const size = await uploadOfficerPhotoAction(form(large, "large.png", "image/png"));
    expect(size).toMatchObject({
      ok: false,
      error: { fieldErrors: { photo: "Photo must be 2 MB or smaller." } },
    });
    const pdf = await uploadOfficerPhotoAction(form(new TextEncoder().encode("%PDF-1.7")));
    expect(pdf).toMatchObject({
      ok: false,
      error: { fieldErrors: { photo: "Choose a JPG, PNG or WebP photo." } },
    });
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("trusts JPEG bytes over client MIME and extension and revalidates public pages", async () => {
    expect(
      (await uploadOfficerPhotoAction(form(undefined, "fake.pdf", "application/pdf"))).ok,
    ).toBe(true);
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(mocks.revalidate).toHaveBeenCalledWith("officers");
    expect((await removeOfficerPhotoAction(form())).ok).toBe(true);
    expect(mocks.save.mock.calls[1]?.[2]).toBeNull();
  });
});
