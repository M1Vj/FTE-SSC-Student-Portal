import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: vi.fn(async () => ({ ok: true, data: { actor: "synthetic-officer" } })),
}));
import { parseAttendanceEvent } from "@/domain/event-attendance";
import { POST } from "../app/api/admin/event-attendance/route";

const base = () => ({
  title: "Synthetic policy guard",
  date: "2026-10-25",
  venue: "",
  description: "",
  status: "closed",
  fields: ["name"],
  sessions: [
    {
      id: randomUUID(),
      title: "AM In",
      opensAt: "2026-10-24T00:00:00Z",
      closesAt: "2026-10-24T01:00:00Z",
    },
  ],
  roster: [{ studentId: "S-1", name: "Synthetic Student", program: "BSEd" }],
});
const AUTHORITY = "Add who approved these fines and the policy they follow.";
const ZERO =
  "No roster students match these choices. Change them so at least one student must attend.";

describe("FLOW-04 cross-field policy guards", () => {
  it("Given ₱50 per session and a blank authority, saving is rejected with the authority error", () => {
    for (const authorityReference of [undefined, "", "   "])
      expect(() =>
        parseAttendanceEvent({ ...base(), finePerAbsenceCentavos: 5000, authorityReference }),
      ).toThrow(AUTHORITY);
  });
  it("Given fines disabled (zero), a blank authority is allowed", () => {
    expect(
      parseAttendanceEvent({ ...base(), finePerAbsenceCentavos: 0, authorityReference: "" })
        .finePerAbsenceCentavos,
    ).toBe(0);
    expect(() => parseAttendanceEvent(base())).not.toThrow();
  });
  it("Given a positive fine with an authority, saving succeeds", () => {
    expect(
      parseAttendanceEvent({
        ...base(),
        finePerAbsenceCentavos: 5000,
        authorityReference: "SSC Resolution 12",
      }).authorityReference,
    ).toBe("SSC Resolution 12");
  });
  it("Given only BSEd students, a required filter for a nonexistent program is rejected", () => {
    expect(() =>
      parseAttendanceEvent({
        ...base(),
        requiredAttendees: { mode: "filter", program: "Does not exist" },
      }),
    ).toThrow(ZERO);
    expect(() =>
      parseAttendanceEvent({ ...base(), requiredAttendees: { mode: "filter", program: "bsed" } }),
    ).not.toThrow();
  });
  it("Given an empty roster, When a required-attendees filter is saved, Then its zero matches are rejected", () => {
    expect(() =>
      parseAttendanceEvent({
        ...base(),
        roster: [],
        requiredAttendees: { mode: "filter", program: ["BSEd"] },
      }),
    ).toThrow(ZERO);
    expect(() => parseAttendanceEvent({ ...base(), roster: [] })).not.toThrow();
  });
  it("returns the guard as a 400 from the admin save API", async () => {
    const response = await POST(
      new Request("http://localhost:3002/api/admin/event-attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          event: { ...base(), finePerAbsenceCentavos: 5000, authorityReference: "" },
        }),
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.text()).toContain(AUTHORITY);
  });
});
