import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { attendanceNotice } from "./fixtures/attendance-privacy";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
import {
  attachmentExpired,
  excuseFinalDecisionAt,
  excusePrivacyNotice,
  type EventExcuse,
} from "@/domain/event-excuses";
import { parseAttendanceEvent } from "@/domain/event-attendance";
import { saveAttendanceEvent } from "@/server/event-attendance/store";
import {
  decideExcuse,
  excuseMemory,
  listEventExcuses,
  purgeExpiredExcuseAttachments,
  readExcuseAttachment,
  submitExcuse,
} from "@/server/event-attendance/excuses";

const DAY = 86400_000;
const event = parseAttendanceEvent({
  title: "Synthetic retention event",
  date: "2026-10-24",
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
  roster: [],
  attachmentRetentionDays: 30,
});
const base = {
  createdAt: "2026-01-01T00:00:00Z",
  noticeEvidence: { attachmentRetentionDays: 30 },
} as EventExcuse;
const decision = (at: string, approved = false) => ({ actor: "o", reason: "r", approved, at });

describe("FLOW-05 retention runs from the final decision", () => {
  it("Given an undecided excuse submitted years ago, it is never expired", () => {
    const later = Date.parse("2036-01-01T00:00:00Z");
    expect(attachmentExpired(event, { ...base, status: "Submitted" }, later)).toBe(false);
    expect(
      attachmentExpired(
        event,
        {
          ...base,
          status: "Appealed",
          decision: decision("2026-01-02T00:00:00Z"),
          appeal: { statement: "s", at: "2026-01-03T00:00:00Z" },
        },
        later,
      ),
    ).toBe(false);
  });
  it("Given a decision, expiry is N days after the decision, not after submission", () => {
    const decidedAt = "2026-03-01T00:00:00Z";
    const excuse = { ...base, status: "Approved", decision: decision(decidedAt, true) } as const;
    const boundary = Date.parse(decidedAt) + 30 * DAY;
    expect(excuseFinalDecisionAt(excuse)).toBe(decidedAt);
    expect(attachmentExpired(event, excuse, Date.parse(base.createdAt) + 31 * DAY)).toBe(false);
    expect(attachmentExpired(event, excuse, boundary - 1)).toBe(false);
    expect(attachmentExpired(event, excuse, boundary)).toBe(true);
  });
  it("Given an appeal decision, the appeal decision time is the anchor", () => {
    const excuse = {
      ...base,
      status: "Appeal rejected",
      decision: decision("2026-02-01T00:00:00Z"),
      appeal: { statement: "s", at: "2026-02-02T00:00:00Z" },
      appealDecision: decision("2026-04-01T00:00:00Z"),
    } as const;
    expect(excuseFinalDecisionAt(excuse)).toBe("2026-04-01T00:00:00Z");
    expect(attachmentExpired(event, excuse, Date.parse("2026-04-30T00:00:00Z"))).toBe(false);
    expect(attachmentExpired(event, excuse, Date.parse("2026-05-01T00:00:00Z"))).toBe(true);
  });
  it("tells students files are deleted after the final decision", () => {
    expect(excusePrivacyNotice(30)).toContain("30 days after the final decision");
    expect(excusePrivacyNotice(30)).not.toMatch(/from submission|after submission/);
  });
});

describe("FLOW-05 preview and purge follow the decision anchor (sandbox store)", () => {
  async function submittedWithFile() {
    const now = Date.now();
    const saved = await saveAttendanceEvent(
      parseAttendanceEvent({
        title: "Synthetic retention store",
        date: "2026-10-24",
        venue: "",
        description: "",
        status: "open",
        fields: ["name"],
        privacyNotice: attendanceNotice,
        roster: [{ studentId: "S-01", name: "Synthetic Student" }],
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: new Date(now - 3600_000).toISOString(),
            closesAt: new Date(now + 3600_000).toISOString(),
          },
        ],
      }),
      "synthetic-officer",
    );
    await submitExcuse(saved.code, {
      student: saved.roster[0],
      sessionIds: [saved.sessions[0]!.id],
      reason: "Synthetic evidence",
      noticeVersion: attendanceNotice.version,
      consent: true,
      attachmentRetentionDays: 30,
      attachment: {
        contentType: "application/pdf",
        base64: Buffer.from("%PDF-1.7\nsynthetic\n%%EOF").toString("base64"),
      },
    });
    const excuse = (await listEventExcuses(saved.id))[0]!;
    return { saved, excuse, stored: excuseMemory.entries.get(excuse.id)! };
  }

  it("Given an undecided excuse older than retention, preview works and purge removes nothing", async () => {
    const { saved, excuse, stored } = await submittedWithFile();
    stored.createdAt = new Date(Date.now() - 400 * DAY).toISOString();
    expect((await readExcuseAttachment(saved.code, excuse.id)).bytes.length).toBeGreaterThan(0);
    expect(await purgeExpiredExcuseAttachments(saved.code, "synthetic-officer")).toEqual({
      removed: 0,
    });
    expect(stored.attachment).toBeDefined();
  });

  it("Given a decision older than retention, preview is refused and purge removes the file", async () => {
    const { saved, excuse, stored } = await submittedWithFile();
    await decideExcuse(
      saved.code,
      { excuseId: excuse.id, revision: 1, approved: true, reason: "Approved." },
      "synthetic-officer",
    );
    expect(await purgeExpiredExcuseAttachments(saved.code, "synthetic-officer")).toEqual({
      removed: 0,
    });
    stored.decision!.at = new Date(Date.now() - 31 * DAY).toISOString();
    await expect(readExcuseAttachment(saved.code, excuse.id)).rejects.toThrow(/retention/);
    expect(await purgeExpiredExcuseAttachments(saved.code, "synthetic-officer")).toEqual({
      removed: 1,
    });
    expect(stored.attachment).toBeUndefined();
  });

  it("counts and audits a file only once when two officers start cleanup together", async () => {
    const { saved, stored } = await submittedWithFile();
    stored.status = "Approved";
    stored.decision = decision(new Date(Date.now() - 31 * DAY).toISOString(), true);
    const results = await Promise.all([
      purgeExpiredExcuseAttachments(saved.code, "officer-a"),
      purgeExpiredExcuseAttachments(saved.code, "officer-b"),
    ]);
    expect(results.map((result) => result.removed).sort()).toEqual([0, 1]);
    expect(
      excuseMemory.audit.filter(
        (entry) => entry.snapshot.id === stored.id && entry.action === "excuse-attachment-purge",
      ),
    ).toHaveLength(1);
    expect(stored.attachment).toBeUndefined();
  });
});

describe("FLOW-05 SQL purge uses the final decision", () => {
  const latest = readdirSync("supabase/migrations")
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .filter((name) =>
      readFileSync(`supabase/migrations/${name}`, "utf8").includes(
        "function public.mutate_event_excuse(",
      ),
    )
    .at(-1)!;
  const sql = readFileSync(`supabase/migrations/${latest}`, "utf8");
  const purge = sql.slice(sql.indexOf("p_action='purge-attachment'"));
  it("refuses undecided excuses and anchors on the latest decision time", () => {
    expect(latest).not.toBe("20261024000205_event_attendance_excuses.sql");
    expect(purge).toMatch(/d->>'status' in \('Submitted','Appealed'\)/);
    expect(purge).toContain("coalesce(d->'appealDecision'->>'at',d->'decision'->>'at')");
    expect(purge.slice(0, purge.indexOf("end if;"))).not.toContain("createdAt");
  });
});
