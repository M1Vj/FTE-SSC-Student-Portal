import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/reader", () => ({ adminReader: { getSiteSettings: mocks.read } }));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ saveSiteSettings: mocks.save }),
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: mocks.revalidate }));
import { saveSiteSettingsAction } from "../app/(admin)/admin/settings/actions";

const fields = [
  "boardTitle",
  "tagline",
  "footerQuote",
  "footerStatementLine1",
  "footerStatementLine2",
  "footerStatementLine3",
  "footerStatementLine4",
  "heroHeadline",
  "heroCopy",
  "announcementTitle",
  "announcementBody",
  "projectsTitle",
  "projectsSubtitle",
  "fundsTitle",
  "fundsSubtitle",
  "documentsTitle",
  "documentsSubtitle",
  "officersTitle",
  "officersSubtitle",
  "eventsTitle",
  "eventsSubtitle",
  "footerOrganization",
  "footerAddress",
] as const;
function form() {
  const data = new FormData();
  for (const field of fields) data.set(field, DEFAULT_SITE_SETTINGS[field]);
  data.set("showAnnouncements", "true");
  data.set("showEvents", "true");
  data.set("showPayments", "true");
  data.set("showAttendance", "true");
  data.set("amountMasking", DEFAULT_SITE_SETTINGS.amountMasking);
  data.set("sections", JSON.stringify(DEFAULT_SITE_SETTINGS.sections));
  data.set("resetAll", "false");
  data.set("version", "2026-10-03T00:00:00Z");
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.guard.mockResolvedValue({
    ok: true,
    mode: "sandbox",
    data: { actor: "settings-test@example.invalid", requestId: "SET-action" },
  });
  mocks.read.mockResolvedValue({ ...DEFAULT_SITE_SETTINGS, version: "2026-10-03T01:00:00Z" });
  mocks.save.mockResolvedValue({
    ok: true,
    mode: "sandbox",
    data: { ...DEFAULT_SITE_SETTINGS, version: "2026-10-03T02:00:00Z" },
  });
});

describe("guarded Settings action", () => {
  it("persists both Student services switches from the Homepage form", async () => {
    const data = form();
    data.set("showPayments", "false");
    data.set("showAttendance", "false");
    expect((await saveSiteSettingsAction(null, data)).ok).toBe(true);
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({
      showPayments: false,
      showAttendance: false,
    });
  });
  it("refuses a restricted administrator before reading or writing settings", async () => {
    mocks.guard.mockResolvedValue({
      ok: false,
      error: { code: "forbidden", message: "Settings access is required." },
    });
    const data = form();
    data.set(
      "attendancePrivacyNotice",
      JSON.stringify({ ...DEFAULT_SITE_SETTINGS.attendancePrivacyNotice!, version: "2026.2" }),
    );
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each([
    [{ controller: 42 }, "controller"],
    [{ retention: "Line one\nLine two" }, "retention"],
    [{ basis: "unsupported" }, "basis"],
  ])("reports a field error for an invalid value in the optional notice", async (notice, field) => {
    const data = form();
    data.set("attendancePrivacyNotice", JSON.stringify(notice));
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        fieldErrors: { [`attendancePrivacyNotice.${field}`]: expect.any(String) },
      },
    });
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("passes the validated, normalized notice to the store", async () => {
    const notice = { purposes: "Record attendance", version: "2026.2" };
    const data = form();
    data.set(
      "attendancePrivacyNotice",
      JSON.stringify({ ...notice, version: " 2026.2 ", contact: " " }),
    );
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({ ok: true });
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ attendancePrivacyNotice: notice }),
      expect.anything(),
    );
  });
  it("forwards the submitted reader version even when the current reader is newer", async () => {
    const data = form();
    data.set("footerStatementLine4", "service.");
    await saveSiteSettingsAction(null, data);
    expect(mocks.guard).toHaveBeenCalledWith("site-settings");
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        version: "2026-10-03T00:00:00Z",
        footerStatementLine4: "service.",
      }),
      expect.objectContaining({ requestId: "SET-action" }),
    );
    expect(mocks.revalidate).toHaveBeenCalledWith("settings");
  });
  it("returns a stale-version rejection without revalidating public data", async () => {
    mocks.save.mockResolvedValue({
      ok: false,
      error: { code: "conflict", message: "This item changed. Reload and review before saving." },
    });
    expect(await saveSiteSettingsAction(null, form())).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each(["", "   ", "x".repeat(281), "<script>x</script>"])(
    "rejects invalid footer content before writing: %s",
    async (line) => {
      const data = form();
      data.set("footerStatementLine4", line);
      expect(await saveSiteSettingsAction(null, data)).toMatchObject({
        ok: false,
        error: { code: "invalid_input", fieldErrors: { footerStatementLine4: expect.any(String) } },
      });
      expect(mocks.save).not.toHaveBeenCalled();
    },
  );
  it("rejects an invalid amount privacy value before writing", async () => {
    const data = form();
    data.set("amountMasking", "bogus");
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { amountMasking: expect.any(String) } },
    });
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("refuses a blank version with the reload message instead of writing", async () => {
    const data = form();
    data.set("version", "");
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
        fieldErrors: { version: "This item changed. Reload and review before saving." },
      },
    });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("treats a blank stamp with no persisted row as the first write", async () => {
    mocks.read.mockResolvedValue({ ...DEFAULT_SITE_SETTINGS, version: "" });
    const data = form();
    data.set("version", "");
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({ ok: true });
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ version: "" }),
      expect.anything(),
    );
  });
  it("makes reset authoritative so tampered form fields cannot ride along", async () => {
    const notice = { ...DEFAULT_SITE_SETTINGS.attendancePrivacyNotice!, version: "2026.2" };
    mocks.read.mockResolvedValue({ ...DEFAULT_SITE_SETTINGS, attendancePrivacyNotice: notice });
    const data = form();
    data.set("resetAll", "true");
    data.set("footerStatementLine4", "smuggled.");
    data.set("heroHeadline", "Smuggled headline.");
    data.set("attendancePrivacyNotice", JSON.stringify({ ...notice, version: "tampered" }));
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({ ok: true });
    const [saved] = mocks.save.mock.calls[0] as [
      { heroHeadline: string; footerStatementLine4: string; attendancePrivacyNotice: unknown },
    ];
    expect(saved.heroHeadline).toBe(DEFAULT_SITE_SETTINGS.heroHeadline);
    expect(saved.footerStatementLine4).toBe(DEFAULT_SITE_SETTINGS.footerStatementLine4);
    expect(saved.attendancePrivacyNotice).toEqual(notice);
  });
  it("checks authorization before it inspects the submitted fields", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      error: { code: "unauthorized", message: "Sign in required." },
    });
    const data = form();
    data.set("heroHeadline", "");
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({
      ok: false,
      error: { code: "unauthorized" },
    });
    expect(mocks.guard).toHaveBeenCalledWith("site-settings");
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("refuses duplicate inputs instead of accepting either value", async () => {
    const data = form();
    data.append("footerStatementLine4", "service.");
    expect(await saveSiteSettingsAction(null, data)).toMatchObject({
      ok: false,
      error: { fieldErrors: { footerStatementLine4: "Provide this field only once." } },
    });
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
