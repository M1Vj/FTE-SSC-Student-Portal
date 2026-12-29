import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";

const meeting = {
  title: "Rollover review",
  date: "2099-01-01",
  timeLabel: "10:00",
  location: "Room",
  meetingType: "Regular",
};
const officer = {
  name: "Rollover officer",
  position: "Chair",
  committee: "",
  email: "",
  officeHours: "",
};

describe("creation-roll DAL contracts", () => {
  it("rejects reviewed-term creates after rollover", async () => {
    const store = new SandboxAdminStore();
    const ctx = { actor: "creation-roll", requestId: "seed", expectedTermId: "term-not-current" };
    expect(await store.createMeeting(meeting, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(
      await store.createOfficer(officer, {
        ...ctx,
        creationKey: "11111111-1111-4111-8111-111111111111",
      }),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(
      await store.createProject(
        { name: "Rollover project", status: "Proposed", published: false, summary: "" },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
  });

  it("replays meeting and officer creates by stable operation key", async () => {
    const store = new SandboxAdminStore();
    const term = (await store.getCurrentTerm()).id;
    const meetingCtx = {
      actor: "a",
      requestId: "meeting:11111111-1111-4111-8111-111111111111:f",
      expectedTermId: term,
      creationKey: "11111111-1111-4111-8111-111111111111",
    };
    expect(await store.createMeeting(meeting, meetingCtx)).toEqual(
      await store.createMeeting(meeting, meetingCtx),
    );
    const officerCtx = {
      actor: "a",
      requestId: "officer:22222222-2222-4222-8222-222222222222:f",
      expectedTermId: term,
      creationKey: "22222222-2222-4222-8222-222222222222",
    };
    expect(await store.createOfficer(officer, officerCtx)).toEqual(
      await store.createOfficer(officer, officerCtx),
    );
  });

  it("rejects officer status and portrait writes after the reviewed stamp changes", async () => {
    const store = new SandboxAdminStore();
    const [current] = await store.listOfficers();
    const stale = { actor: "a", requestId: "stale", expectedUpdatedAt: current!.updatedAt };
    await store.updateOfficer(
      current!.id,
      { name: "Changed elsewhere" },
      { actor: "b", requestId: "other", expectedUpdatedAt: current!.updatedAt },
    );
    expect(
      await store.setOfficerActive(current!.id, false, {
        ...stale,
        reason: "Role ended after rollover",
      }),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(
      await store.setOfficerPortrait(
        current!.id,
        "officer-portraits/" + current!.id + "/11111111-1111-4111-8111-111111111111.jpg",
        null,
        stale,
      ),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
  });

  it("installs current-term insert fences for all three owned entities", () => {
    const sql = readFileSync(
      new URL("../supabase/migrations/20261224040000_guard_creation_roll.sql", import.meta.url),
      "utf8",
    );
    for (const table of ["projects", "meetings", "officers"])
      expect(sql).toContain(table + "_guard_current_term_create");
    expect(sql.match(/execute function public\.guard_current_term_create\(\)/g)).toHaveLength(3);
  });
});
