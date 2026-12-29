import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { attendanceNotice } from "./fixtures/attendance-privacy";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
import { saveAttendanceEvent } from "@/server/event-attendance/store";
import {
  appealExcuse,
  decideExcuse,
  listEventExcuses,
  lookupExcuse,
  submitExcuse,
} from "@/server/event-attendance/excuses";
import { ExcuseResultBody } from "@/components/event-attendance/excuse-status";

async function rejected() {
  const now = Date.now();
  const event = await saveAttendanceEvent(
    {
      title: "Synthetic public decision",
      date: "2026-10-24",
      venue: "",
      description: "",
      status: "closed",
      fields: ["name"],
      privacyNotice: attendanceNotice,
      roster: [{ studentId: "P-01", name: "Synthetic Student" }],
      sessions: [
        {
          id: randomUUID(),
          title: "AM In",
          opensAt: new Date(now - 7200_000).toISOString(),
          closesAt: new Date(now - 3600_000).toISOString(),
        },
      ],
    },
    "officer-secret-identity",
  );
  const receipt = await submitExcuse(event.code, {
    student: { studentId: "P-01", name: "Synthetic Student" },
    sessionIds: [event.sessions[0]!.id],
    reason: "Synthetic private evidence text",
    noticeVersion: attendanceNotice.version,
    consent: true,
    attachmentRetentionDays: 30,
  });
  const excuse = (await listEventExcuses(event.id))[0]!;
  await decideExcuse(
    event.code,
    { excuseId: excuse.id, revision: 1, approved: false, reason: "No date on the letter." },
    "officer-secret-identity",
  );
  return { event, receipt, excuse };
}

describe("FLOW-02 public decision projection", () => {
  it("Given a rejection, the status lookup shows the reason, time and a non-final flag only", async () => {
    const { event, receipt } = await rejected();
    const status = await lookupExcuse(event.code, receipt.reference, "P-01");
    expect(status.decisions).toEqual([
      { reason: "No date on the letter.", at: expect.any(String), final: false },
    ]);
    expect(Number.isFinite(Date.parse(status.decisions[0]!.at))).toBe(true);
    const json = JSON.stringify(status);
    expect(json).not.toContain("officer-secret-identity");
    expect(json).not.toContain("Synthetic private evidence text");
    expect(json).not.toContain("actor");
  });

  it("Given an appeal decision, both the original and the final decision are projected", async () => {
    const { event, receipt, excuse } = await rejected();
    const appealed = await appealExcuse(event.code, {
      reference: receipt.reference,
      studentId: "P-01",
      statement: "Synthetic appeal statement with the date",
    });
    expect(appealed.decisions).toHaveLength(1);
    await decideExcuse(
      event.code,
      { excuseId: excuse.id, revision: 3, approved: false, reason: "Still no date shown." },
      "officer-b",
    );
    const status = await lookupExcuse(event.code, receipt.reference, "P-01");
    expect(status.decisions.map((d) => [d.reason, d.final])).toEqual([
      ["No date on the letter.", false],
      ["Still no date shown.", true],
    ]);
    expect(JSON.stringify(status)).not.toMatch(/officer-b|officer-secret-identity|actor/);
  });

  it("renders the council's reason and decision time before the single appeal", () => {
    const html = renderToStaticMarkup(
      createElement(ExcuseResultBody, {
        receipt: {
          reference: "FTEEX1:x",
          status: "Rejected",
          student: { studentId: "••••01" },
          sessionIds: [],
          canAppeal: true,
          decisions: [
            { reason: "No date on the letter.", at: "2026-10-25T01:10:00Z", final: false },
          ],
        },
      }),
    );
    expect(html).toContain("Reason from the council: No date on the letter.");
    expect(html).toContain("You can appeal once.");
    expect(html).toContain("Oct 25, 2026, 9:10 AM PHT");
  });

  it("tells students where to check a pending appeal without promising a different reviewer", () => {
    const html = renderToStaticMarkup(
      createElement(ExcuseResultBody, {
        receipt: {
          reference: "FTEEX1:x",
          status: "Appealed",
          student: { studentId: "••••01" },
          sessionIds: [],
          canAppeal: false,
        },
      }),
    );
    expect(html).toContain("Check back here for the final decision.");
    expect(html).not.toMatch(/another officer|different reviewer/i);
  });

  it("renders the final decision with its reason, time and help contact", () => {
    const html = renderToStaticMarkup(
      createElement(ExcuseResultBody, {
        receipt: {
          reference: "FTEEX1:x",
          status: "Appeal rejected",
          student: { studentId: "••••01" },
          sessionIds: [],
          canAppeal: false,
          decisions: [
            { reason: "No date on the letter.", at: "2026-10-25T01:10:00Z", final: false },
            { reason: "Still no date shown.", at: "2026-10-26T02:00:00Z", final: true },
          ],
        },
        contact: "ssc@example.edu",
      }),
    );
    expect(html).toContain("Reason from the council: Still no date shown.");
    expect(html).toContain("This decision is final. For questions, contact ssc@example.edu.");
    expect(html).toContain("First decision");
    expect(html).toContain("Oct 26, 2026, 10:00 AM PHT");
  });

  it.each(["Approved", "Appeal approved"] as const)(
    "Given %s, When status is shown, Then the standing decision reason and time remain visible",
    (status) => {
      const decisions = [
        ...(status === "Appeal approved"
          ? [{ reason: "No date on the letter.", at: "2026-10-25T01:10:00Z", final: false }]
          : []),
        {
          reason: "The dated letter covers this session.",
          at: "2026-10-26T02:00:00Z",
          final: true,
        },
      ];
      const html = renderToStaticMarkup(
        createElement(ExcuseResultBody, {
          receipt: {
            reference: "FTEEX1:x",
            status,
            student: { studentId: "••••01" },
            sessionIds: [],
            canAppeal: false,
            decisions,
          },
        }),
      );
      expect(html).toContain("Reason from the council: The dated letter covers this session.");
      expect(html).toContain("Oct 26, 2026, 10:00 AM PHT");
      if (status === "Appeal approved") expect(html).toContain("No date on the letter.");
    },
  );

  it("the SQL status projection carries reason, time and final flag without the actor", () => {
    const sql = readFileSync(
      "supabase/migrations/20261025000101_event_excuse_review_fixes.sql",
      "utf8",
    );
    const receipt = sql.slice(sql.indexOf("receipt:=jsonb_build_object("));
    expect(receipt.slice(0, receipt.indexOf(";"))).toContain("'decisions',decisions");
    const projection = sql.slice(sql.indexOf("decisions:='[]'::jsonb"), sql.indexOf("receipt:="));
    expect(projection).toContain("'reason',d->'decision'->>'reason'");
    expect(projection).toContain("'final',true");
    expect(projection).not.toContain("actor");
  });
});
