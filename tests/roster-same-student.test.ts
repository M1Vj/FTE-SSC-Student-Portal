import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createRosterSetup } from "../src/server/clearance/roster-setup";

const id = "00000000-0000-4000-8000-000000000001";
const input = (action: "same_student" | "exclude") => ({
  termId: "term",
  rows: [{ studentId: "23-1-90241", name: "Synthetic Name" }],
  resolutions: [{ row: 1, action, reason: "Checked", evidenceReference: "Synthetic register" }],
  expectedSourceDigest: "a".repeat(64),
});

function setup(actor: string) {
  const connect = vi.fn();
  const readGrants = vi.fn(async () => {
    throw Error("reached the access check");
  });
  return {
    connect,
    readGrants,
    roster: createRosterSetup({
      actor,
      termId: "term",
      sessionScope: "synthetic-session",
      pool: { connect } as never,
      readSession: async () =>
        actor.startsWith("primary:")
          ? { subject: actor, primaryEpoch: 1 }
          : { subject: actor, officerEpoch: 1 },
      preview: { readGrants, readDirectory: vi.fn() },
      readSnapshot: vi.fn(),
      profileCapable: true,
    }),
  };
}

describe("confirming the same student under another verified name", () => {
  it("is refused for an officer before any student data is read", async () => {
    const { roster, connect, readGrants } = setup("officer:" + id);
    const refusal = { status: 400, message: "Only a council admin can confirm the same student." };
    await expect(roster.preview(input("same_student"))).rejects.toMatchObject(refusal);
    await expect(roster.stage(id, input("same_student"), [])).rejects.toMatchObject(refusal);
    expect(connect).not.toHaveBeenCalled();
    expect(readGrants).not.toHaveBeenCalled();
  });

  it("stays open to a council admin, and officers keep their other decisions", async () => {
    for (const [actor, action] of [
      ["primary:", "same_student"],
      ["officer:", "exclude"],
    ] as const) {
      const { roster, readGrants } = setup(actor + id);
      await expect(roster.preview(input(action))).rejects.toMatchObject({ status: 503 });
      expect(readGrants).toHaveBeenCalledOnce();
    }
  });
});
