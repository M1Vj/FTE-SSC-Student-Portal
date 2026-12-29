import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "../app/api/admin/documents/route";
import { documentDownloadAction } from "@/server/admin/actions/documents";
import { saveDocument, setDocumentVisibility } from "@/server/admin/document-uploads";
import { sandboxDocumentRows } from "@/server/admin/sandbox-documents";
import { SandboxAdminStore, sandboxHasDocumentParent } from "@/server/admin/sandbox-store";
import * as storage from "@/server/admin/document-storage";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";

const ctx = { actor: "officer", requestId: "review", expectedUpdatedAt: "2026-09-01T00:00:00Z" };
const changed = { code: "PT409", message: "creation_term_changed" };
const id = "11111111-1111-4111-8111-111111111111";
const term = {
  id: "reviewed",
  publication_status: "published",
  is_current: true,
  starts_on: "2026-08-01",
  ends_on: "2026-12-31",
};
const sections = ["projects", "meetings", "finances"] as const;
const store = vi.hoisted(() => ({
  getCurrentTerm: vi.fn(),
  getAdminAccess: vi.fn(),
  getAdminProject: async () => ({ id: "project", slug: "slug" }),
  listMeetings: async () => [{ id: "meeting" }],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, mode: "live", data: ctx }),
}));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: store.getAdminAccess,
}));

beforeEach(() => {
  store.getAdminAccess.mockResolvedValue({ sections });
  store.getCurrentTerm.mockResolvedValue(term);
  vi.stubEnv("SUPABASE_URL", "https://terms.invalid");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("pins the expense PATCH and only classifies the term guard's 409 as rollover", async () => {
  const db = new SupabaseAdminStore("https://terms.invalid", "synthetic");
  const patches: [string | null, Record<string, string>][] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/academic_terms") return Response.json([term]);
    if (init.method !== "PATCH" || url.pathname !== "/rest/v1/expenses") throw Error();
    patches.push([
      new Headers(init.headers).get("x-admin-current-term"),
      Object.fromEntries(url.searchParams),
    ]);
    return Response.json(patches.length === 1 ? changed : { ...changed, message: "other" }, {
      status: 409,
    });
  });
  const receipt = "OR-2026-101";
  expect(await db.publishExpense(receipt, { ...ctx, expectedTermId: term.id })).toMatchObject({
    ok: false,
    error: { code: "conflict", message: expect.stringMatching(/term.*reload/i) },
  });
  expect(await db.publishExpense(receipt, ctx)).toMatchObject({
    ok: false,
    error: { code: "upstream_error" },
  });
  expect(patches).toEqual(
    Array(2).fill([
      term.id,
      {
        term_id: "eq.reviewed",
        receipt: "eq." + receipt,
        status: "eq.Approved",
        select: "*",
        updated_at: "eq." + ctx.expectedUpdatedAt,
      },
    ]),
  );
});

it("pins only record publication and distinguishes a rollover from other conflicts", async () => {
  const db = new SupabaseAdminStore("https://terms.invalid", "synthetic");
  const record = {
    id: "record",
    title: "Report",
    type: "Minutes",
    doc_date: "2026-09-01",
    updated_at: ctx.expectedUpdatedAt,
  };
  const patches: unknown[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/academic_terms")) return Response.json([term]);
    if (!url.pathname.endsWith("/official_records")) throw Error();
    if (init.method === "GET")
      return Response.json([{ ...record, status: patches.length < 2 ? "Draft" : "Published" }]);
    patches.push([
      init.method,
      new Headers(init.headers).get("x-admin-current-term"),
      JSON.parse(String(init.body)),
    ]);
    if (patches.length <= 2)
      return Response.json(patches.length === 1 ? changed : { ...changed, message: "other" }, {
        status: 409,
      });
    return Response.json([{ ...record, status: "Draft" }]);
  });
  expect(await db.setRecordStatus(record.id, "Published", ctx)).toMatchObject({
    ok: false,
    error: { code: "conflict", message: expect.stringMatching(/term.*reload/i) },
  });
  expect(await db.setRecordStatus(record.id, "Published", ctx)).toMatchObject({
    ok: false,
    error: { code: "upstream_error" },
  });
  expect(
    await db.setRecordStatus(record.id, "Draft", { ...ctx, reason: "Correct the minutes" }),
  ).toMatchObject({
    ok: true,
    data: { status: "Draft" },
  });
  expect(patches).toEqual([
    ["PATCH", term.id, { status: "Published" }],
    ["PATCH", term.id, { status: "Published" }],
    ["PATCH", null, { status: "Draft" }],
  ]);
});

it.each(sections)("pins %s publication and leaves unpublishing available", async (section) => {
  const finance = section === "finances";
  const scope = { section, termId: term.id, id: finance ? term.id : "parent", locked: false };
  const doc = {
    id,
    name: "Minutes.pdf",
    type: "application/pdf",
    bytes: 8,
    isPublic: false,
    wasPublic: false,
    removing: false,
  } as const;
  const patches: unknown[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    patches.push([
      init.method,
      url.pathname,
      url.searchParams.get("term_id"),
      new Headers(init.headers).get("x-admin-current-term"),
      JSON.parse(String(init.body)),
    ]);
    if (patches.length === 1) return Response.json(changed, { status: 409 });
    return Response.json([
      finance ? file : { id, name: doc.name, mime: doc.type, bytes: doc.bytes, is_public: false },
    ]);
  });
  await expect(setDocumentVisibility(scope, doc, true, true, undefined, ctx)).rejects.toMatchObject(
    {
      code: "conflict",
      message: "The academic term changed. Nothing was saved. Reload and review the new term.",
    },
  );
  await expect(
    setDocumentVisibility(
      scope,
      { ...doc, isPublic: true, wasPublic: true },
      false,
      true,
      "Correct the minutes",
      ctx,
    ),
  ).resolves.toMatchObject({ isPublic: false });
  const path = finance ? "/rest/v1/finance_documents" : "/rest/v1/council_document_attachments";
  expect(patches).toEqual([
    [
      "PATCH",
      path,
      "eq.reviewed",
      term.id,
      finance ? { status: "Published" } : { is_public: true },
    ],
    ["PATCH", path, "eq.reviewed", null, finance ? { status: "Draft" } : { is_public: false }],
  ]);
});

function upload(section: (typeof sections)[number]) {
  const parent = { projects: "slug", meetings: "meeting", finances: term.id }[section];
  const params = new URLSearchParams({
    section,
    parent,
    name: "Report.pdf",
    upload: id,
    index: "0",
    size: "8",
  });
  if (section === "projects") {
    params.set("projectId", "project");
    params.set("termId", term.id);
  }
  return POST(
    new Request("https://portal.invalid/api/admin/documents?" + params, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: "%PDF-1.7",
    }),
  );
}

const file = {
  id,
  term_id: term.id,
  title: "Report.pdf",
  format: "application/pdf",
  upload_bytes: 8,
  status: "Draft",
  upload_removing: false,
};
function simulateUpload(
  outcome:
    | "rollover"
    | "lost response"
    | "duplicate"
    | "unknown"
    | "delayed commit"
    | "pending"
    | "other conflict",
) {
  const writes: unknown[] = [];
  const removed: unknown[] = [];
  let stored = false;
  let attempted = false;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/admin_reserve_document_id")) return Response.json(id);
    if (url.pathname.startsWith("/storage/")) {
      if (init.method === "DELETE") removed.push(JSON.parse(String(init.body)));
      else stored = true;
      return Response.json({});
    }
    if (init.method === "GET") {
      if (!attempted) return Response.json([]);
      if (outcome === "lost response") return Response.json([file]);
      if (outcome === "pending") return Response.json([]);
      if (outcome === "delayed commit")
        return Response.json(url.searchParams.has("id") ? [] : [file]);
      if (outcome === "duplicate")
        return Response.json(
          url.searchParams.has("id")
            ? []
            : [{ ...file, id: "22222222-2222-4222-8222-222222222222" }],
        );
      // A confirmed rejection permits cleanup even with unavailable reconciliation reads.
      return new Response(null, { status: 503 });
    }
    attempted = true;
    writes.push([
      stored,
      url.pathname,
      new Headers(init.headers).get("x-admin-current-term"),
      JSON.parse(String(init.body)),
    ]);
    if (outcome === "other conflict")
      return Response.json({ ...changed, message: "other" }, { status: 409 });
    if (outcome !== "duplicate" && outcome !== "rollover") throw Error("lost response");
    return Response.json(outcome === "rollover" ? changed : { code: "23505" }, { status: 409 });
  });
  return { writes, removed };
}

it.each(sections)(
  "discards only the reserved %s bytes on a confirmed late rollover",
  async (section) => {
    const { writes, removed } = simulateUpload("rollover");
    const response = await upload(section);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "conflict", message: expect.stringMatching(/term.*reload/i) },
    });
    const table = section === "finances" ? "finance_documents" : "council_document_attachments";
    const parent = {
      projects: { project_id: "project" },
      meetings: { meeting_id: "meeting" },
      finances: { council_id: "fte-ssc" },
    }[section];
    expect(writes).toEqual([
      [
        true,
        "/rest/v1/" + table,
        term.id,
        expect.objectContaining({ id, term_id: term.id, ...parent }),
      ],
    ]);
    expect(removed).toEqual([{ prefixes: [id + ".pdf"] }]);
  },
);

it.each([
  "duplicate",
  "lost response",
  "unknown",
  "delayed commit",
  "pending",
  "other conflict",
] as const)("reconciles %s without deleting potentially committed bytes", async (outcome) => {
  const { removed } = simulateUpload(outcome);
  const response = await upload("finances");
  const uncertain = outcome === "unknown" || outcome === "pending" || outcome === "other conflict";
  expect(response.status).toBe(uncertain ? 503 : 201);
  if (!uncertain)
    expect((await response.json()).data.id).toBe(
      outcome === "duplicate" ? "22222222-2222-4222-8222-222222222222" : id,
    );
  expect(removed).toEqual(outcome === "duplicate" ? [{ prefixes: [id + ".pdf"] }] : []);
});

it("rejects stale sandbox metadata without blocking the historical parent for restores", async () => {
  vi.unstubAllEnvs();
  const sandbox = new SandboxAdminStore();
  const current = await sandbox.getCurrentTerm();
  const historical = (await sandbox.listTerms()).find((row) => row.id !== current.id)!;
  const scope = {
    section: "finances",
    id: historical.id,
    termId: historical.id,
    locked: false,
  } as const;
  expect(sandboxHasDocumentParent(scope)).toBe(true);
  const write = vi.spyOn(storage, "storeDocumentBytes");
  const before = sandboxDocumentRows.size;
  try {
    await expect(
      saveDocument(
        scope,
        "Report.pdf",
        {
          type: "application/pdf",
          bytes: new TextEncoder().encode("%PDF-1.7"),
        },
        ctx,
        id,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(sandboxDocumentRows.size).toBe(before);
    const [document] = write.mock.calls[0]!;
    expect(storage.hasSandboxDocumentBytes(storage.documentObjectPath(document))).toBe(false);
  } finally {
    write.mockRestore();
  }
});

it.each(["unchanged", "removing", "rollover", "revoked", "wrong term", "ambiguous"] as const)(
  "rechecks private draft access after signing (%s)",
  async (change) => {
    let signed = false;
    const path = "/object/sign/council-documents/" + id + ".pdf";
    const checks: unknown[] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      const url = new URL(input);
      if (url.pathname === "/rest/v1/finance_documents") {
        checks.push([url.searchParams.get("id"), url.searchParams.get("term_id")]);
        if (signed && change === "wrong term")
          return Response.json([{ ...file, term_id: "other" }]);
        if (signed && change === "ambiguous") return Response.json([file, file]);
        return Response.json([{ ...file, upload_removing: signed && change === "removing" }]);
      }
      if (url.pathname === "/rest/v1/rpc/admin_document_download_ready") return Response.json(true);
      if (url.pathname === "/storage/v1" + path) {
        signed = true;
        if (change === "revoked") store.getAdminAccess.mockResolvedValue({ sections: [] });
        if (change === "rollover") store.getCurrentTerm.mockResolvedValue({ id: "next" });
        return Response.json({ signedURL: path + "?token=private" });
      }
      throw Error("Unexpected request: " + init.method);
    });
    const result = await documentDownloadAction({ section: "finances", id: term.id }, id);
    expect(signed).toBe(true);
    if (change === "unchanged") {
      expect(result).toMatchObject({ ok: true, data: expect.stringContaining("token=private") });
      expect(checks).toEqual(Array(2).fill(["eq." + id, "eq.reviewed"]));
    } else {
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain("token=private");
    }
  },
);

const directory = new URL("../supabase/migrations/", import.meta.url);
const migration = "20261224030000_guard_term_commits.sql";
const publishMigration = "20261230010000_guard_record_doc_publishes.sql";
const pglite = process.env.CLEARANCE_PGLITE_MODULE;
it.skipIf(!pglite)(
  "applies the ordered migration chain and enforces advisory-lock participation and stale-term rejection in PGlite",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    try {
      await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
    `);
      for (const name of readdirSync(directory)
        .filter((n) => n.endsWith(".sql") && n < migration)
        .sort()) {
        await db.exec(readFileSync(new URL(name, directory), "utf8"));
      }
      await db.exec(`
      insert into public.councils(id,name) values ('fte-ssc','FTE');
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status)
        select id,'fte-ssc',id,'2026-2027',semester,today+offset_days,today+offset_days+1,'published'
        from (values ('reviewed','First Semester',0),('next','Second Semester',2)) as terms(id,semester,offset_days)
        cross join (select (clock_timestamp() at time zone 'Asia/Manila')::date today) as calendar;
      insert into public.projects(id,council_id,term_id,slug,name,status,published)
        values ('project','fte-ssc','reviewed','slug','Example','Completed',true);
      insert into public.meetings(id,council_id,term_id,meeting_date,title)
        values ('meeting','fte-ssc','reviewed',current_date-3,'Minutes');
      insert into public.expenses(receipt,council_id,term_id,amount_cents,status)
        values ('OR-2026-101','fte-ssc','reviewed',1000,'Approved');
      insert into public.official_records(id,council_id,term_id,title,status)
        values ('minutes','fte-ssc','reviewed','Minutes','Draft'),
               ('minutes-review','fte-ssc','reviewed','Minutes review','Needs review');
      insert into public.finance_documents(id,council_id,term_id,title,format,status,upload_bytes)
        values ('${id}','fte-ssc','reviewed','Budget.pdf','application/pdf','Draft',8);
      insert into public.council_document_attachments(id,term_id,project_id,name,mime,bytes)
        values ('22222222-2222-4222-8222-222222222222','reviewed','project','Plan.pdf','application/pdf',8);
    `);
      const sql = readFileSync(new URL(migration, directory), "utf8");
      const lock = sql.indexOf("pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0))");
      expect(lock).toBeGreaterThan(-1);
      expect(sql.indexOf("clock_timestamp() at time zone 'Asia/Manila'")).toBeGreaterThan(lock);
      const tailMigrations = readdirSync(directory)
        .filter((n) => n.endsWith(".sql") && n >= migration && n <= publishMigration)
        .sort();
      expect(tailMigrations).toEqual([
        "20261224030000_guard_term_commits.sql",
        "20261224040000_guard_creation_roll.sql",
        "20261230010000_guard_record_doc_publishes.sql",
      ]);
      for (const name of tailMigrations) {
        await db.exec(readFileSync(new URL(name, directory), "utf8"));
      }
      const triggerCount = await db.query(`
        select count(*)::int as total
        from pg_trigger t
        join pg_proc p on p.oid = t.tgfoid
        where not t.tgisinternal and p.proname = 'guard_current_term_create'
      `);
      expect(triggerCount.rows[0].total).toBe(11);
      await db.exec("set role service_role");
      const review = (term?: string) =>
        db.query("select set_config('request.headers',$1,false)", [
          JSON.stringify({
            "x-admin-actor": ctx.actor,
            "x-request-id": ctx.requestId,
            "x-admin-current-term": term,
          }),
        ]);
      // Exercise each write as the existing API role, without temporary DML grants.
      const writes = [
        "update public.expenses set status='Published' where status='Approved'",
        "update public.official_records set status='Published' where id='minutes'",
        "update public.official_records set status='Published' where id='minutes-review'",
        `update public.finance_documents set status='Published' where id='${id}'`,
        "update public.council_document_attachments set is_public=true where name='Plan.pdf'",
        `insert into public.finance_documents(id,council_id,term_id,title,format,status,upload_bytes)
        values(gen_random_uuid()::text,'fte-ssc','reviewed','Report.pdf','application/pdf','Draft',8)`,
        ...["project", "meeting"].map(
          (parent) => `
          insert into public.council_document_attachments(id,term_id,${parent}_id,name,mime,bytes)
          values(gen_random_uuid(),'reviewed','${parent}','Report.pdf','application/pdf',8)`,
        ),
      ];
      await review("next");
      for (const write of writes) await expect(db.query(write)).rejects.toMatchObject(changed);
      await review("reviewed");
      const locks = async () =>
        (
          await db.query(`
      select granted from pg_locks where locktype='advisory' and mode='ExclusiveLock' and objsubid=1
        and classid::bigint=((hashtextextended('fte-ssc:terms',0)>>32)&4294967295)
        and objid::bigint=(hashtextextended('fte-ssc:terms',0)&4294967295)
    `)
        ).rows;
      for (const write of writes) {
        await db.exec("begin");
        expect((await db.query(write)).affectedRows).toBe(1);
        expect(await locks()).toEqual([{ granted: true }]);
        await db.exec("rollback");
        expect(await locks()).toEqual([]);
      }
      const rollover = await db.query(`select public.admin_manage_term('current','next',
      (select updated_at from public.academic_terms where id='next')) as result`);
      expect(rollover.rows[0].result.ok).toBe(true);
      const audit = async () =>
        (await db.query("select count(*) from public.admin_audit_log")).rows;
      const before = await audit();
      for (const write of writes) await expect(db.query(write)).rejects.toMatchObject(changed);
      expect(await audit()).toEqual(before);
      for (const create of [
        "insert into public.expenses(receipt,council_id,term_id,amount_cents,status) values ('other','fte-ssc','reviewed',1000,'Approved')",
        "insert into public.official_records(id,council_id,term_id,title,status) values ('other','fte-ssc','reviewed','Minutes','Draft')",
      ])
        await expect(db.query(create)).rejects.toMatchObject(changed);
      await db.exec("update public.expenses set description='Historical correction'");
      await db.exec(
        "insert into public.finance_documents(id,council_id,term_id,title) values('legacy','fte-ssc','reviewed','Legacy')",
      );
      await review();
      for (const write of writes) expect((await db.query(write)).affectedRows).toBe(1);
      // Even with a stale header, withdrawals and archiving must remain available.
      await review("reviewed");
      for (const correction of [
        "update public.official_records set status='Draft' where id='minutes' and status='Published'",
        "update public.official_records set status='Archived' where id='minutes' and status='Draft'",
        `update public.finance_documents set status='Draft' where id='${id}' and status='Published'`,
        "update public.council_document_attachments set is_public=false where name='Plan.pdf' and is_public",
      ])
        expect((await db.query(correction)).affectedRows).toBe(1);
      expect(
        (
          await db.query(`select rolname from pg_roles where rolname in
      ('anon','authenticated','service_role','fte_clearance_runtime','fte_clearance_operator')
      and has_function_privilege(rolname,'public.guard_current_term_create()','EXECUTE')`)
        ).rows,
      ).toEqual([]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
