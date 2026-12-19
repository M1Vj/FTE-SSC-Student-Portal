import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import type { AdminMeeting } from "@/domain/admin-data";

afterEach(() => vi.restoreAllMocks());
const v1 = "2026-10-01T00:00:00.123450Z";
const v2 = "2026-10-01T00:00:00.123451Z";
const v3 = "2026-10-01T00:00:00.123452Z";
const row = {
  id: "meeting-test",
  title: "Held meeting",
  meeting_date: "2020-01-01",
  time_label: "",
  location: "",
  meeting_type: "Regular",
  agenda: [],
  updated_at: v1,
};

describe("Held write confirmation version (#84)", () => {
  it.each(
    ["correction", "first-entry"].flatMap((path) =>
      ["intervening", "same", "missing-version", "malformed", "refresh-failure"].map((kind) => [
        path,
        kind,
      ]),
    ),
  )("binds %s confirmation to its own write for %s", async (path, kind) => {
    const store = new SupabaseAdminStore("https://example.invalid", "synthetic");
    const boundary = store as unknown as {
      currentTermId: () => Promise<string>;
      request: (input: { path: string }) => Promise<unknown>;
    };
    vi.spyOn(boundary, "currentTermId").mockResolvedValue("term-test");
    vi.spyOn(store, "getAdminSettings").mockResolvedValue({ allowCorrections: true });
    const refreshed = vi
      .spyOn(store, "listMeetings")
      .mockResolvedValue([{ id: row.id, updatedAt: kind === "same" ? v2 : v3 } as AdminMeeting]);
    if (kind === "refresh-failure") refreshed.mockRejectedValue(new Error("offline"));
    vi.spyOn(boundary, "request").mockImplementation(async ({ path }) => ({
      ok: true,
      data:
        path === "rpc/admin_correct_meeting"
          ? kind === "malformed"
            ? null
            : [{ ...row, updated_at: kind === "missing-version" ? undefined : v2 }]
          : path.startsWith("meetings?")
            ? [row]
            : path.startsWith("officers?")
              ? [
                  {
                    id: "officer-test",
                    name: "Unit officer",
                    position: "President",
                    committee: "",
                    email: "",
                    office_hours: "",
                    active: true,
                  },
                ]
              : [],
    }));
    const ctx = {
      actor: "admin",
      requestId: "version-test",
      reason: "Correcting the retained sign-in sheet",
      expectedUpdatedAt: v1,
    };
    const result =
      path === "correction"
        ? await store.correctEntity(
            "meeting",
            row.id,
            { attendance: [{ officerId: "officer-test", status: "Late" }] },
            ctx,
          )
        : await store.setAttendance(row.id, "officer-test", "Late", ctx);
    if (kind === "same") expect(result).toMatchObject({ ok: true, data: { updatedAt: v2 } });
    else
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: kind === "intervening" ? "conflict" : "upstream_error",
          mutationApplied: true,
        },
      });
  });
});
