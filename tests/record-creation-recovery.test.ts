import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_TERM_ID, HISTORICAL_TERM_ID } from "@/domain/public-board-fixture";
import { createRecordAction, checkRecordCreationAction } from "@/server/admin/actions/records";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import type { AdminStore } from "@/server/admin/store";
import { parseId } from "@/server/admin/validation";
import { buildRecordsHref, filterRecords } from "@/components/admin/records/records-helpers";

const guard = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
let store: AdminStore;
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: guard }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: refresh }));

const key = "83956b67-b7bd-4ec3-b7dc-22164ae60f2e";
const actor = "officer@example.test";
function form(changes: Record<string, string> = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    creationKey: key,
    expectedTermId: CURRENT_TERM_ID,
    title: "Committee minutes",
    type: "Minutes",
    docDate: "2026-10-01",
    filePath: "/documents/minutes.pdf",
    ...changes,
  }))
    data.set(name, value);
  return data;
}
const save = (changes?: Record<string, string>) => createRecordAction(null, form(changes));
const check = (changes?: Record<string, string>) => checkRecordCreationAction(form(changes));
function signIn(name: string) {
  guard.mockImplementation(async () => ({
    ok: true,
    data: { actor: name, requestId: crypto.randomUUID() },
  }));
}
beforeEach(() => {
  store = new SandboxAdminStore();
  signIn(actor);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteAdminSandboxVersions");
});

it("rejects unkeyed, malformed and repeated keys and never trusts a client actor or record ID", async () => {
  const missing = form();
  missing.delete("creationKey");
  const repeated = form();
  repeated.append("creationKey", key);
  for (const data of [
    missing,
    repeated,
    form({ creationKey: "*" }),
    form({ actor }),
    form({ id: "REC-1" }),
  ]) {
    expect(await createRecordAction(null, data)).toMatchObject({
      error: { code: "invalid_input" },
    });
    expect(await checkRecordCreationAction(data)).toMatchObject({
      error: { code: "invalid_input" },
    });
  }
  expect(guard).not.toHaveBeenCalled();
});
it("requires Records permission for the write and the check, even with the correct key", async () => {
  expect((await save()).ok).toBe(true);
  const denied = { ok: false, error: { code: "forbidden", message: "Access denied." } };
  guard.mockResolvedValueOnce(denied).mockResolvedValueOnce(denied);
  expect(await check()).toEqual(denied);
  expect(await save()).toEqual(denied);
  expect(guard.mock.calls).toEqual(Array(3).fill(["admin-records"]));
  expect(refresh).toHaveBeenCalledOnce();
});
it("recovers after a lost action response, with one draft and one audit entry", async () => {
  const before = await store.listRecords();
  refresh.mockImplementationOnce(() => {
    throw new Error("response lost");
  });
  await expect(save()).rejects.toThrow("response lost");
  store = new SandboxAdminStore();
  const found = await check();
  expect(found).toMatchObject({
    ok: true,
    data: { status: "Draft", filePath: "/documents/minutes.pdf" },
  });
  expect(await save()).toEqual(found);
  expect(await store.listRecords()).toHaveLength(before.length + 1);
  const audit = await store.listAudit(10);
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ actor, action: "record.create" });
  expect((await store.listRecords(CURRENT_TERM_ID))[0]).toEqual(found.ok ? found.data : null);
  expect(JSON.stringify([found, audit])).not.toContain(key);
  expect((await save({ creationKey: crypto.randomUUID() })).ok).toBe(true);
  expect(await store.listRecords()).toHaveLength(before.length + 2);
});
it("keeps old and new record IDs valid for searching and opening a saved row", async () => {
  const saved = await save();
  if (!saved.ok) throw new Error("Expected draft");
  const rows = [
    saved.data,
    { ...saved.data, id: "REC-2026-001" },
    { ...saved.data, id: "REC-2026-a3d915c0" },
  ];
  for (const row of rows) {
    expect(parseId(row.id)).toEqual({ ok: true, value: row.id });
    expect(filterRecords(rows, { q: row.id, status: "All", types: [] })).toEqual([row]);
    expect(buildRecordsHref({ id: row.id })).toBe("/admin/records?id=" + row.id);
  }
});
it("does not treat an edited draft as a match, even when it now matches the changed request", async () => {
  const first = await save();
  if (!first.ok) throw new Error("Expected draft");
  const title = "Corrected minutes";
  expect(
    (
      await store.updateRecord(
        first.data.id,
        { title },
        { actor, requestId: "edit", expectedUpdatedAt: first.data.updatedAt },
      )
    ).ok,
  ).toBe(true);
  for (const result of [await check(), await save(), await check({ title }), await save({ title })])
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
  expect((await store.listRecords()).find((row) => row.id === first.data.id)).toMatchObject({
    title,
    filePath: "/documents/minutes.pdf",
  });
});
it("confirms only the original term after sandbox rollover and rejects retargeted mutations", async () => {
  expect((await save()).ok).toBe(true);
  const next = (await store.listTerms()).find((term) => term.id === HISTORICAL_TERM_ID)!;
  expect(
    (
      await store.setCurrentTerm(next.id, {
        actor,
        requestId: "rollover",
        expectedUpdatedAt: next.updatedAt,
      })
    ).ok,
  ).toBe(true);
  expect(await check({ creationKey: crypto.randomUUID() })).toMatchObject({
    error: { code: "conflict", message: expect.stringMatching(/term/i) },
  });
  expect(await check()).toMatchObject({ ok: true, data: { title: "Committee minutes" } });
  expect(await check({ title: "Committee minute" })).toMatchObject({ error: { code: "conflict" } });
  expect(await check({ expectedTermId: next.id })).toMatchObject({ error: { code: "conflict" } });
  for (const changes of [{ expectedTermId: CURRENT_TERM_ID }, { expectedTermId: next.id }]) {
    expect(await save(changes)).toMatchObject({ error: { code: "conflict" } });
  }
  expect(await store.listRecords()).toEqual([]);
});

const liveStore = () => new SupabaseAdminStore("https://records.invalid", "synthetic");
type Row = Record<string, unknown>;
function transport() {
  store = liveStore();
  const db = {
    term: CURRENT_TERM_ID as string,
    audit: [] as Row[],
    records: [] as Row[],
    posts: [] as Row[],
    offline: false,
    lost: false,
    wrongReply: false,
    deletedId: "",
    beforeRecordRead: null as (() => Promise<void>) | null,
  };
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1);
    if (table === "academic_terms")
      return Response.json([
        {
          id: db.term,
          is_current: true,
          publication_status: "published",
          starts_on: "2026-08-01",
          ends_on: "2026-12-31",
        },
      ]);
    if (table === "admin_tombstones")
      return Response.json(
        url.searchParams.get("entity_kind") === "eq.record" &&
          url.searchParams.get("entity_id") === "eq." + db.deletedId
          ? [{ entity_id: db.deletedId }]
          : [],
      );
    if (table === "admin_audit_log") {
      if (db.offline) throw new Error("offline");
      if (
        url.searchParams.get("entity_type") !== "eq.official_records" ||
        url.searchParams.get("action") !== "eq.official_records.insert"
      )
        return new Response(null, { status: 400 });
      return Response.json(
        db.audit.filter((entry) => url.searchParams.get("entity_id") === "eq." + entry.entity_id),
      );
    }
    if (table !== "official_records") return Response.json([]);
    if (init.method === "GET") {
      const beforeRead = db.beforeRecordRead;
      db.beforeRecordRead = null;
      if (beforeRead) await beforeRead();
      return Response.json(
        db.records.filter(
          (row) =>
            url.searchParams.get("id") === "eq." + row.id &&
            url.searchParams.get("term_id") === "eq." + row.term_id,
        ),
      );
    }
    if (init.method !== "POST") throw new Error("Unexpected mutation");
    const row = {
      ...JSON.parse(String(init.body)),
      created_at: "2026-10-01T10:00:00Z",
      updated_at: "2026-10-01T10:00:00Z",
    };
    const headers = new Headers(init.headers);
    db.posts.push({ id: row.id, term: headers.get("x-admin-current-term") });
    if (db.records.some((item) => item.id === row.id && item.term_id === row.term_id))
      return Response.json({ code: "23505" }, { status: 409 });
    db.records.push(row);
    db.audit.push({
      actor: headers.get("x-admin-actor"),
      request_id: headers.get("x-request-id"),
      entity_id: row.id,
      after: { ...row },
    });
    if (db.lost) throw new Error("response lost");
    return Response.json([db.wrongReply ? { ...row, file_path: null } : row]);
  });
  return db;
}

describe.each(["sandbox", "live"])("%s record attempts", (mode) => {
  it("does not resurrect a deleted draft after its audit history was removed", async () => {
    const db = mode === "live" ? transport() : null;
    const first = await save();
    if (!first.ok) throw new Error("Expected draft");
    if (db) {
      db.deletedId = first.data.id;
      db.audit = [];
      db.records = [];
    } else {
      const removed = await store.hardDelete(
        "record",
        first.data.id,
        {
          confirmText: first.data.title,
          reason: "Remove duplicate minutes",
          expectedTermId: CURRENT_TERM_ID,
        },
        { actor, requestId: "remove", expectedUpdatedAt: first.data.updatedAt },
      );
      expect(removed.ok).toBe(true);
    }
    expect(await check()).toMatchObject({ error: { code: "conflict" } });
    expect(await save()).toMatchObject({ error: { code: "conflict" } });
    if (db) expect(db.posts).toHaveLength(1);
  });

  it("serializes concurrent repeats and refuses another actor or changed fields", async () => {
    const db = mode === "live" ? transport() : null;
    const before = db ? [] : await store.listRecords();
    expect(await check()).toMatchObject({ ok: true, data: null });
    const [first, same, other] = await Promise.all([
      save(),
      save(),
      save({ title: "Different title" }),
    ]);
    expect(first).toMatchObject({ ok: true, data: { title: "Committee minutes" } });
    expect(same).toEqual(first);
    expect(other).toMatchObject({ ok: false, error: { code: "conflict" } });
    if (db) {
      expect(db.posts.length).toBeGreaterThan(1);
      expect(new Set(db.posts.map((post) => post.id)).size).toBe(1);
      expect(db.records).toHaveLength(1);
      expect(db.audit).toHaveLength(1);
    } else expect(await store.listRecords()).toHaveLength(before.length + 1);
    const variants: Record<string, string>[] = [
      { docDate: "2026-10-02" },
      { type: "Memorandum" },
      { filePath: "/documents/other.pdf" },
      { filePath: "" },
      { title: "Different title" },
    ];
    for (const changes of variants) {
      expect(await save(changes)).toMatchObject({ error: { code: "conflict" } });
      expect(await check(changes)).toMatchObject({ error: { code: "conflict" } });
    }
    signIn("another@example.test");
    for (const result of [await save(), await check()]) {
      expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
      expect(JSON.stringify(result)).not.toMatch(/Committee minutes|minutes.pdf|officer@example/);
    }
  });
});

it("reconciles a matching insert committed between the audit and record reads", async () => {
  const db = transport();
  db.beforeRecordRead = async () => {
    const competing = await save();
    if (!competing.ok) throw new Error("Expected competing insert");
  };
  const result = await save();
  expect(result).toMatchObject({ ok: true, data: { id: db.records[0]!.id } });
  expect(db.posts).toHaveLength(1);
});

it("recovers a lost Supabase response across stores and never writes on an unreadable or mismatched receipt", async () => {
  const db = transport();
  db.lost = true;
  expect(await save()).toMatchObject({ error: { code: "upstream_error" } });
  expect(refresh).not.toHaveBeenCalled();
  expect(db.posts).toEqual([{ term: CURRENT_TERM_ID, id: expect.stringMatching(/^REC-/) }]);
  expect(JSON.stringify(db)).not.toContain(key);
  store = liveStore();
  db.offline = true;
  expect(await save()).toMatchObject({ error: { code: "upstream_error" } });
  expect(await check()).toMatchObject({ error: { code: "upstream_error" } });
  db.offline = false;
  const found = await check();
  expect(found).toMatchObject({
    ok: true,
    data: { id: db.posts[0]!.id, title: "Committee minutes" },
  });
  expect(await save()).toEqual(found);
  db.term = HISTORICAL_TERM_ID;
  expect(await check({ creationKey: crypto.randomUUID() })).toMatchObject({
    error: { code: "conflict", message: expect.stringMatching(/term/i) },
  });
  expect(await check({ title: "Committee minute" })).toMatchObject({ error: { code: "conflict" } });
  expect(await check()).toEqual(found);
  expect(await save()).toMatchObject({ error: { code: "conflict" } });
  expect(await save({ expectedTermId: db.term })).toMatchObject({ error: { code: "conflict" } });
  expect(db.posts).toHaveLength(1);
});
it("does not confirm a malformed insert reply or a changed, replaced, ambiguous or missing row", async () => {
  const db = transport();
  db.wrongReply = true;
  expect(await save()).toMatchObject({ error: { code: "upstream_error" } });
  expect(refresh).not.toHaveBeenCalled();
  const original = db.records[0]!;
  for (const rows of [
    [{ ...original, status: "Published" }],
    [{ ...original, file_path: null }],
    [{ ...original, created_at: "later" }],
    [original, original],
    [],
  ]) {
    db.records = rows;
    expect((await check()).ok).toBe(false);
    expect((await save()).ok).toBe(false);
  }
  db.records = [original];
  const originalAudit = db.audit[0]!;
  for (const entry of [
    { ...originalAudit, actor: "other" },
    { ...originalAudit, request_id: "unrelated" },
    { ...originalAudit, after: { ...original, file_path: null } },
  ]) {
    db.audit = [entry];
    expect(await check()).toMatchObject({ error: { code: "conflict" } });
  }
  db.audit = [originalAudit, originalAudit];
  expect((await check()).ok).toBe(false);
  db.audit = [];
  expect((await check()).ok).toBe(false);
  expect(db.posts).toHaveLength(1);
});
