import { afterEach, describe, expect, it, vi } from "vitest";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllGlobals();
});

const key = "11111111-1111-4111-8111-111111111111";
const term = {
  id: "term-a",
  is_current: true,
  publication_status: "published",
  starts_on: "2026-08-01",
  ends_on: "2026-12-31",
};
const meeting = {
  title: "Council meeting",
  date: "2026-10-02",
  timeLabel: "",
  location: "Hall",
  meetingType: "Regular",
};
const officer = {
  name: "New officer",
  position: "Chair",
  committee: "",
  email: "",
  officeHours: "",
};
const rows = {
  meeting: {
    id: "MEET-" + key,
    term_id: term.id,
    title: meeting.title,
    meeting_date: meeting.date,
    time_label: "",
    location: meeting.location,
    meeting_type: meeting.meetingType,
    agenda: [],
  },
  officer: {
    id: "OFF-" + key,
    term_id: term.id,
    ...officer,
    office_hours: "",
    active: true,
  },
};
type Kind = "meeting" | "officer" | "project";
function context(kind: Kind) {
  return {
    actor: "operator",
    requestId: `${kind}:${key}:fingerprint`,
    expectedTermId: term.id,
    creationKey: key,
  };
}
function create(store: SupabaseAdminStore, kind: Kind) {
  const ctx = context(kind);
  if (kind === "meeting") return store.createMeeting(meeting, ctx);
  if (kind === "officer") return store.createOfficer(officer, { ...ctx, officerCreateKey: key });
  return store.createProject(
    { name: "Council project", status: "Proposed", published: false, summary: "" },
    ctx,
  );
}

function live(respond: (table: string, params: URLSearchParams, init: RequestInit) => Response) {
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1)!;
    if (table === "academic_terms") return Response.json([term]);
    if (table === "site_settings" || url.searchParams.get("select") === "sort_order")
      return Response.json([]);
    return respond(table, url.searchParams, init);
  });
  return new SupabaseAdminStore("https://terms.invalid", "synthetic");
}

describe.each(["meeting", "officer"] as const)("%s creation replay", (kind) => {
  const row = rows[kind];
  const ctx = context(kind);
  const receipt = { actor: ctx.actor, request_id: ctx.requestId, entity_id: row.id, after: row };
  const cases = [
    { name: "exact receipt", audit: [receipt], saved: [row], expected: "success" },
    { name: "changed draft", audit: [{ ...receipt, request_id: ctx.requestId + "2" }] },
    { name: "wrong actor", audit: [{ ...receipt, actor: "someone-else" }] },
    { name: "ambiguous audit", audit: [receipt, receipt] },
    { name: "missing attribution", audit: [{ entity_id: row.id }] },
    { name: "wrong original term", audit: [{ ...receipt, after: { ...row, term_id: "other" } }] },
    { name: "wrong original entity", audit: [{ ...receipt, after: { ...row, id: "other" } }] },
    { name: "missing row", audit: [receipt], saved: [] },
    { name: "wrong saved term", audit: [receipt], saved: [{ ...row, term_id: "other" }] },
    { name: "wrong saved entity", audit: [receipt], saved: [{ ...row, id: "other" }] },
    { name: "audit unavailable", audit: [], auditStatus: 503, expected: "upstream_error" },
    { name: "invalid audit response", audit: {}, expected: "upstream_error" },
    {
      name: "saved row unavailable",
      audit: [receipt],
      saved: [],
      savedStatus: 503,
      expected: "upstream_error",
    },
    { name: "invalid saved response", audit: [receipt], saved: {}, expected: "upstream_error" },
    {
      name: "unreadable entity",
      audit: [receipt],
      saved: [{ id: row.id, term_id: term.id }],
      expected: "upstream_error",
    },
  ];
  it.each(cases)("never posts on $name", async (scenario) => {
    const audits: unknown[] = [];
    const reads: unknown[] = [];
    const writes: string[] = [];
    const store = live((table, params, init) => {
      if (init.method !== "GET") {
        writes.push(table);
        return Response.json([], { status: 500 });
      }
      if (table === "admin_audit_log") {
        audits.push(Object.fromEntries(params));
        return Response.json(scenario.audit, { status: scenario.auditStatus ?? 200 });
      }
      if (params.has("id")) {
        reads.push([table, params.get("term_id"), params.get("id")]);
        return Response.json(scenario.saved ?? [], { status: scenario.savedStatus ?? 200 });
      }
      if (table === "meetings") return Response.json([rows.meeting]);
      if (table === "officers") return Response.json([rows.officer]);
      return Response.json([]);
    });
    const result = await create(store, kind);
    expect(writes).toEqual([]);
    expect(audits).toEqual([
      {
        entity_type: "eq." + kind + "s",
        action: "eq." + kind + "s.insert",
        request_id: `like.${kind}:${key}:*`,
        select: "request_id,entity_id,actor,after",
        limit: "2",
      },
    ]);
    expect(reads).toEqual(scenario.saved ? [[kind + "s", "eq." + term.id, "eq." + row.id]] : []);
    if (scenario.expected === "success")
      expect(result).toMatchObject({ ok: true, data: { id: row.id } });
    else
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: scenario.expected ?? "conflict",
          ...(!scenario.expected && { message: expect.stringContaining("before adding another") }),
        },
      });
  });
});

it.each(["meeting", "officer", "project"] as const)(
  "classifies %s insert failures without a second POST",
  async (kind) => {
    const writes: unknown[] = [];
    const store = live((table, _params, init) => {
      if (init.method === "GET") return Response.json([]);
      writes.push([table, new Headers(init.headers).get("x-admin-current-term")]);
      if (writes.length === 1)
        return Response.json({ code: "PT409", message: "creation_term_changed" }, { status: 409 });
      if (writes.length === 2) return Response.json({ code: "23505" }, { status: 409 });
      if (writes.length === 3)
        return Response.json({ code: "PT409", message: "other" }, { status: 409 });
      return Response.json({}, { status: 503 });
    });
    expect(await create(store, kind)).toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringMatching(/term.*reload/i) },
    });
    expect(await create(store, kind)).toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringMatching(/already (?:in use|exist)/i) },
    });
    expect(await create(store, kind)).toMatchObject({
      ok: false,
      error: { code: "upstream_error" },
    });
    if (kind === "officer")
      expect(await create(store, kind)).toMatchObject({
        ok: false,
        error: { code: "upstream_error", mutationApplied: true },
      });
    expect(writes).toEqual(Array(kind === "officer" ? 4 : 3).fill([kind + "s", term.id]));
  },
);

describe.each(["listMeetings", "listOfficers"] as const)("%s attendance", (method) => {
  const first = Array.from({ length: 1000 }, (_, index) => ({
    meeting_id: "A" + String(index).padStart(3, "0"),
    officer_id: rows.officer.id,
    status: "Present",
  }));
  const last = { meeting_id: rows.meeting.id, officer_id: rows.officer.id, status: "Late" };
  it.each(["complete", "failed", "non-array", "invalid row"])(
    "reads ordered pages and rejects partial data on %s page two",
    async (outcome) => {
      const pages: unknown[] = [];
      const store = live((table, params) => {
        if (table === "meetings") return Response.json([rows.meeting]);
        if (table === "officers") return Response.json([rows.officer]);
        pages.push([table, Object.fromEntries(params)]);
        if (pages.length === 1) return Response.json(first);
        if (outcome === "failed") return Response.json([], { status: 503 });
        if (outcome === "non-array") return Response.json({});
        return Response.json(
          outcome === "invalid row" ? [last, { ...last, status: "unknown" }] : [last],
        );
      });
      const result = store[method]();
      if (outcome !== "complete") await expect(result).rejects.toThrow(/attendance is unavailable/);
      else if (method === "listMeetings")
        await expect(result).resolves.toMatchObject([
          { attendance: [{ officerId: rows.officer.id, status: "Late" }] },
        ]);
      else
        await expect(result).resolves.toMatchObject([
          { present: 1000, late: 1, total: 1001, attended: 1001 },
        ]);
      expect(pages).toEqual(
        ["0", "1000"].map((offset) => [
          "meeting_attendance",
          {
            term_id: "eq." + term.id,
            select: "meeting_id,officer_id,status",
            order: "meeting_id.asc,officer_id.asc",
            limit: "1000",
            offset,
          },
        ]),
      );
    },
  );
});
