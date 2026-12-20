import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));
import { publicAmount, publicProject, publicPublication } from "@/domain/amount-masking";
import { livePublicBoardRepository } from "@/domain/live-public-board";

const directory = new URL("../supabase/migrations/", import.meta.url);
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;
const baselineEndMigration = "20261204000002_site_settings_student_placeholders.sql";

const allRoles = [
  "anon",
  "authenticated",
  "fte_clearance_operator",
  "fte_clearance_runtime",
  "public",
  "service_role",
] as const;
const apiRoles = ["anon", "authenticated"] as const;
const clearanceRoles = ["fte_clearance_runtime", "fte_clearance_operator"] as const;
const nonServiceRoles = [
  "anon",
  "authenticated",
  "fte_clearance_runtime",
  "fte_clearance_operator",
] as const;
const financialTables = ["academic_terms", "expenses", "projects", "term_funds"] as const;
const restrictedColumns = {
  expenses: ["amount_cents"],
  projects: ["details"],
  academic_terms: ["opening_cents"],
  term_funds: ["inflow_cents", "committed_cents", "spent_override_cents"],
} as const;

type Database = {
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
};

function migrationFiles(): string[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

function locateRolloutMigrations(): {
  all: string[];
  phase1File: string;
  phase2File: string;
  phase1Sql: string;
  phase2Sql: string;
} {
  const all = migrationFiles();
  const phase1Matches = all.filter((name) => name.endsWith("_public_project_details.sql"));
  const phase2Matches = all.filter((name) =>
    name.endsWith("_restrict_public_financial_amounts.sql"),
  );
  if (phase1Matches.length !== 1) {
    throw new Error(`Expected exactly 1 phase-1 migration, found ${phase1Matches.length}`);
  }
  if (phase2Matches.length !== 1) {
    throw new Error(`Expected exactly 1 phase-2 migration, found ${phase2Matches.length}`);
  }
  const phase1File = phase1Matches[0]!;
  const phase2File = phase2Matches[0]!;
  return {
    all,
    phase1File,
    phase2File,
    phase1Sql: readFileSync(new URL(phase1File, directory), "utf8"),
    phase2Sql: readFileSync(new URL(phase2File, directory), "utf8"),
  };
}

function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, "");
}

function sqlStatements(sql: string): string[] {
  const cleaned = stripSqlComments(sql);
  const statements: string[] = [];
  let current = "";
  let inDollarQuote = false;
  let inSingleQuote = false;
  for (let index = 0; index < cleaned.length; index += 1) {
    const ch = cleaned[index]!;
    const next = cleaned[index + 1];
    if (!inSingleQuote && ch === "$" && next === "$") {
      inDollarQuote = !inDollarQuote;
      current += "$$";
      index += 1;
      continue;
    }
    if (!inDollarQuote && ch === "'") {
      if (inSingleQuote && next === "'") {
        current += "''";
        index += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }
    if (!inDollarQuote && !inSingleQuote && ch === ";") {
      const normalized = current.replace(/\s+/g, " ").trim().toLowerCase();
      if (normalized) statements.push(normalized);
      current = "";
      continue;
    }
    current += ch;
  }
  const trailing = current.replace(/\s+/g, " ").trim().toLowerCase();
  if (trailing) statements.push(trailing);
  return statements;
}

async function createBaseDb(beforeMigration: string): Promise<Database> {
  const { PGlite } = (await import(/* @vite-ignore */ pgliteModule!)) as {
    PGlite: new () => Database;
  };
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
  `);
  for (const name of migrationFiles()) {
    if (name >= beforeMigration) break;
    await db.exec(readFileSync(new URL(name, directory), "utf8"));
  }
  return db;
}

async function asRole<T>(db: Database, role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

async function snapshotFinancialPrivileges(db: Database) {
  const tables: Record<
    string,
    {
      relacl: string | null;
      attacls: { column: string; acl: string | null }[];
      tableSelect: Record<string, boolean>;
      tableWrites: Record<string, boolean>;
      restrictedColumnSelect: Record<string, Record<string, boolean>>;
    }
  > = {};

  for (const table of financialTables) {
    const qualified = `public.${table}`;
    const relRow = (
      await db.query<{ relacl: string | null }>(
        "select relacl::text as relacl from pg_class where oid = to_regclass($1)",
        [qualified],
      )
    ).rows[0];
    const attRows = (
      await db.query<{ column: string; acl: string | null }>(
        `select attname::text as column, attacl::text as acl
         from pg_attribute
         where attrelid = to_regclass($1) and attnum > 0 and not attisdropped
         order by attname::text collate "C"`,
        [qualified],
      )
    ).rows;

    const tableSelect: Record<string, boolean> = {};
    const tableWrites: Record<string, boolean> = {};
    for (const role of allRoles) {
      const sel = (
        await db.query<{ allowed: boolean }>(
          "select has_table_privilege($1, $2, 'SELECT') as allowed",
          [role, qualified],
        )
      ).rows[0];
      const wr = (
        await db.query<{ allowed: boolean }>(
          "select has_table_privilege($1, $2, 'INSERT, UPDATE, DELETE, TRUNCATE') as allowed",
          [role, qualified],
        )
      ).rows[0];
      tableSelect[role] = Boolean(sel?.allowed);
      tableWrites[role] = Boolean(wr?.allowed);
    }

    const restrictedColumnSelect: Record<string, Record<string, boolean>> = {};
    for (const column of restrictedColumns[table]) {
      const byRole: Record<string, boolean> = {};
      for (const role of allRoles) {
        const col = (
          await db.query<{ allowed: boolean }>(
            "select has_column_privilege($1, $2, $3, 'SELECT') as allowed",
            [role, qualified, column],
          )
        ).rows[0];
        byRole[role] = Boolean(col?.allowed);
      }
      restrictedColumnSelect[column] = byRole;
    }

    tables[table] = {
      relacl: relRow?.relacl ?? null,
      attacls: attRows,
      tableSelect,
      tableWrites,
      restrictedColumnSelect,
    };
  }
  return tables;
}

async function seedRolloutFixture(db: Database): Promise<void> {
  await db.exec(`
    insert into public.councils(id, name)
    values ('fte-ssc', 'FTE'),
           ('other-council', 'Other');
    insert into public.academic_terms(
      id, council_id, slug, academic_year, name, starts_on, ends_on,
      publication_status, is_current, opening_cents
    )
    values ('term-pub', 'fte-ssc', 'term-pub', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', true, 100000),
           ('term-draft', 'fte-ssc', 'term-draft', '2026-2027', 'Second Semester', '2027-01-01', '2027-05-31', 'draft', false, 200000),
           ('term-arch', 'fte-ssc', 'term-arch', '2025-2026', 'Midyear', '2026-06-01', '2026-07-31', 'archived', false, 300000),
           ('term-other', 'other-council', 'term-other', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', true, 400000);
    insert into public.term_funds(
      term_id, inflow_cents, committed_cents, spent_override_cents, spent_note
    )
    values ('term-pub', 50000, 12500, 27500, 'Verified audit override'),
           ('term-draft', 60000, 20000, null, null);
    insert into public.expenses(receipt, term_id, council_id, description, category, amount_cents, status)
    values ('EXP-PUB', 'term-pub', 'fte-ssc', 'Published supplies', 'Operations', 43210, 'Published'),
           ('EXP-APR', 'term-pub', 'fte-ssc', 'Approved unposted', 'Operations', 87650, 'Approved'),
           ('EXP-DRAFT', 'term-draft', 'fte-ssc', 'Draft term spend', 'Operations', 31000, 'Published'),
           ('EXP-OTHER', 'term-other', 'other-council', 'Other council spend', 'Operations', 88800, 'Published');
    insert into public.projects(
      id, term_id, council_id, slug, name, status, published, summary,
      details, details_public, card_meta_public
    )
    values (
      'proj-page', 'term-pub', 'fte-ssc', 'proj-page', 'Public Page Project', 'Completed', true,
      'Public page summary',
      '{"sdgs":[4],"owner":"Education Committee","timeline":"1 Sep 2026 – 10 Dec 2026","budgetPlannedCents":98765,"description":"Public rationale","linkedReceipts":["EXP-APR","EXP-PUB"],"budgetSpentCents":130860,"internalNotes":"Admin secret"}'::jsonb,
      null, null
    ),
    (
      'proj-card', 'term-pub', 'fte-ssc', 'proj-card', 'Card Only Project', 'Ongoing', true,
      'Card only summary',
      '{"sdgs":[9],"owner":"Finance Committee","timeline":"1 Sep 2026 – 10 Dec 2026","description":"Hidden card story","linkedReceipts":["EXP-APR","EXP-PUB"],"budgetSpentCents":130860}'::jsonb,
      false, true
    ),
    (
      'proj-draft', 'term-pub', 'fte-ssc', 'proj-draft', 'Unpublished Project', 'Proposed', false,
      'Hidden draft',
      '{"description":"Unpublished project"}'::jsonb,
      null, null
    ),
    (
      'proj-draft-term', 'term-draft', 'fte-ssc', 'proj-draft-term', 'Draft Term Project', 'Completed', true,
      'Draft term summary',
      '{"description":"Draft term project"}'::jsonb,
      true, true
    ),
    (
      'proj-other', 'term-other', 'other-council', 'proj-other', 'Other Council Project', 'Completed', true,
      'Other council summary',
      '{"linkedReceipts":["EXP-OTHER"],"budgetSpentCents":88800}'::jsonb,
      true, true
    );
  `);
}

async function runLegacyClientQueries(db: Database, role: (typeof apiRoles)[number]) {
  return asRole(db, role, async () => {
    const terms = (
      await db.query(
        `select id, slug, publication_status, is_current, opening_cents
         from public.academic_terms
         where council_id = 'fte-ssc' and publication_status = 'published'
         order by id`,
      )
    ).rows;
    const expenses = (
      await db.query(
        `select receipt, description, category, amount_cents, status
         from public.expenses
         where council_id = 'fte-ssc' and term_id = 'term-pub' and status = 'Published'
         order by receipt`,
      )
    ).rows;
    const projects = (
      await db.query(
        `select id, slug, name, status, published, summary, details, details_public, card_meta_public
         from public.projects
         where council_id = 'fte-ssc' and term_id = 'term-pub' and published = true
         order by id`,
      )
    ).rows;
    const funds = (
      await db.query(
        `select tf.term_id, tf.inflow_cents, tf.committed_cents, tf.spent_override_cents,
                tf.spent_note, t.opening_cents
         from public.term_funds tf
         join public.academic_terms t on t.id = tf.term_id
         where tf.term_id = 'term-pub'`,
      )
    ).rows;
    return { terms, expenses, projects, funds };
  });
}

async function verifyServerMaskedBoard(db: Database, label: string): Promise<void> {
  const { expenses, projectRows, fundRows } = await asRole(db, "service_role", async () => {
    const expenseRows = (
      await db.query(
        `select e.receipt, e.description, e.category, e.transacted_on, e.posted_on,
                e.amount_cents, e.status, e.file_path
         from public.expenses e
         join public.academic_terms t on t.id = e.term_id
         where e.council_id = 'fte-ssc' and e.term_id = 'term-pub'
           and e.status = 'Published' and t.publication_status = 'published'
           and t.council_id = 'fte-ssc'
         order by e.receipt`,
      )
    ).rows;
    const projectedRows = (
      await db.query(
        `select * from public.public_project_details('term-pub')
         where council_id = 'fte-ssc'
         order by id`,
      )
    ).rows;
    const { rows: draftRows } = await db.query(
      "select id from public.public_project_details('term-draft')",
    );
    const { rows: archRows } = await db.query(
      "select id from public.public_project_details('term-arch')",
    );
    const { rows: otherRows } = await db.query(
      "select id from public.public_project_details('term-other') where council_id = 'fte-ssc'",
    );
    expect(draftRows, `${label} draft term hidden`).toEqual([]);
    expect(archRows, `${label} archived term hidden`).toEqual([]);
    expect(otherRows, `${label} other council hidden`).toEqual([]);

    const ledgerRows = (
      await db.query(
        `select tf.inflow_cents, tf.committed_cents, tf.spent_override_cents, tf.spent_note,
                t.opening_cents
         from public.term_funds tf
         join public.academic_terms t on t.id = tf.term_id
         where tf.term_id = 'term-pub' and t.publication_status = 'published'
           and t.council_id = 'fte-ssc'`,
      )
    ).rows;
    return { expenses: expenseRows, projectRows: projectedRows, fundRows: ledgerRows };
  });

  expect(projectRows, `${label} sanitized RPC projection`).toEqual([
    {
      id: "proj-card",
      council_id: "fte-ssc",
      slug: "proj-card",
      name: "Card Only Project",
      status: "Ongoing",
      summary: "Card only summary",
      details: {
        sdgs: [9],
        owner: "Finance Committee",
        timeline: "1 Sep 2026 – 10 Dec 2026",
      },
      details_public: false,
      card_meta_public: true,
      card_budget_spent_cents: 43210,
    },
    {
      id: "proj-page",
      council_id: "fte-ssc",
      slug: "proj-page",
      name: "Public Page Project",
      status: "Completed",
      summary: "Public page summary",
      details: {
        sdgs: [4],
        owner: "Education Committee",
        timeline: "1 Sep 2026 – 10 Dec 2026",
        budgetPlannedCents: 98765,
        description: "Public rationale",
        linkedReceipts: ["EXP-PUB"],
        budgetSpentCents: 43210,
      },
      details_public: null,
      card_meta_public: null,
      card_budget_spent_cents: null,
    },
  ]);

  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_ANON_KEY", "local-test-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const path = url.pathname.split("/rest/v1/")[1];
      expect(path, `${label} must never fall back to raw projects`).not.toBe("projects");
      const restricted = [
        "expenses",
        "rpc/public_project_details",
        "rpc/public_funds_snapshot",
      ].includes(path ?? "");
      const expectedKey = restricted ? "synthetic-server-key" : "local-test-anon";
      expect(new Headers(init?.headers).get("apikey"), `${label} apikey for ${path}`).toBe(
        expectedKey,
      );
      expect(
        new Headers(init?.headers).get("authorization"),
        `${label} auth header for ${path}`,
      ).toBe(`Bearer ${expectedKey}`);
      if (restricted) expect(init?.redirect, `${label} redirect guard`).toBe("error");
      if (path === "academic_terms") {
        return Response.json([
          {
            id: "term-pub",
            council_id: "fte-ssc",
            slug: "term-pub",
            academic_year: "2026-2027",
            name: "First Semester",
            starts_on: "2026-08-01",
            ends_on: "2026-12-31",
            publication_status: "published",
            is_current: true,
          },
        ]);
      }
      if (path === "expenses") return Response.json(expenses);
      if (path === "rpc/public_project_details") return Response.json(projectRows);
      if (path === "rpc/public_funds_snapshot") {
        expect(url.searchParams.get("p_term_key")).toBe("term-pub");
        const publishedSpent = expenses.reduce((sum, row) => sum + Number(row.amount_cents), 0);
        return Response.json(
          fundRows.map((row) => ({
            term_id: "term-pub",
            opening_cents: row.opening_cents,
            inflow_cents: row.inflow_cents,
            committed_cents: row.committed_cents,
            spent_override_cents: row.spent_override_cents,
            spent_note: row.spent_note,
            published_spent_cents: publishedSpent,
          })),
        );
      }
      return Response.json([]);
    }),
  );

  const board = await livePublicBoardRepository.getPublicBoard();
  expect(board.state, `${label} board state`).toBe("ready");
  if (board.state !== "ready") throw new Error(`${label} expected ready board`);

  const masked = publicPublication(board.publication, "leading");
  expect(masked.funds.openingCents).toEqual(publicAmount(100000, "leading"));
  expect(masked.funds.inflowCents).toEqual(publicAmount(50000, "leading"));
  expect(masked.funds.outflowCents).toEqual(publicAmount(27500, "leading"));
  expect(masked.funds.committedCents).toEqual(publicAmount(12500, "leading"));
  expect(masked.funds.availableCents).toEqual(publicAmount(110000, "leading"));
  expect(masked.expenses[0]?.amountCents).toEqual(publicAmount(43210, "leading"));

  const card = masked.projects.find((project) => project.id === "proj-card")!;
  expect(card).not.toHaveProperty("cardBudgetSpentCents");
  expect(card.details).not.toHaveProperty("linkedReceipts");
  expect(card.details?.budgetSpentCents).toEqual(publicAmount(43210, "leading"));
  expect(JSON.stringify(masked)).not.toMatch(
    /43210|87650|98765|55555|130860|100000|50000|12500|27500|110000|EXP-APR|Admin secret|Hidden card story/,
  );

  const story = await livePublicBoardRepository.getProjectStory("proj-page");
  expect(story?.state, `${label} project story state`).toBe("ready");
  if (story?.state !== "ready") throw new Error(`${label} expected ready project story`);
  const maskedStory = publicProject(story.project, "leading");
  expect(maskedStory.details?.budgetPlannedCents).toEqual(publicAmount(98765, "leading"));
  expect(maskedStory.details?.budgetSpentCents).toEqual(publicAmount(43210, "leading"));
  expect(maskedStory.details?.budgetVariance).toEqual(publicAmount(55555, "leading"));
  expect(JSON.stringify(maskedStory)).not.toMatch(
    /98765|43210|55555|87650|130860|EXP-APR|Admin secret/,
  );

  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
  const events = await livePublicBoardRepository.getPublicEvents();
  expect(events.state, `${label} anon-only events state`).toBe("ready");
}

describe("staged finance migration separation contract", () => {
  it("locates unique phase-1 and phase-2 rollout migrations after main baseline", () => {
    const { all, phase1File, phase2File } = locateRolloutMigrations();
    const versions = all.map((name) => name.split("_")[0]);
    expect(new Set(versions).size).toBe(versions.length);
    expect(all).toContain(baselineEndMigration);
    expect(phase1File > baselineEndMigration).toBe(true);
    expect(phase1File < phase2File).toBe(true);
  });

  it("keeps phase 1 limited to atomic service-only RPC creation without table grants", () => {
    const { phase1Sql } = locateRolloutMigrations();
    const statements = sqlStatements(phase1Sql);
    expect(statements).toHaveLength(6);
    expect(statements[0]).toBe("begin");
    expect(statements[1]).toContain(
      "create function public.public_project_details(p_term_key text)",
    );
    expect(statements[1]).toContain("security definer");
    expect(statements[1]).toContain("set search_path = ''");
    expect(statements[2]).toBe(
      "revoke all on function public.public_project_details(text) from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator",
    );
    expect(statements[3]).toBe(
      "grant execute on function public.public_project_details(text) to service_role",
    );
    expect(statements[4]).toBe("notify pgrst, 'reload schema'");
    expect(statements[5]).toBe("commit");
  });

  it("concentrates all financial column revocations and metadata grants in phase 2", () => {
    const { phase2Sql } = locateRolloutMigrations();
    const statements = sqlStatements(phase2Sql);
    expect(statements[0]).toBe("begin");
    expect(statements.at(-1)).toBe("commit");
    expect(statements).toContain("notify pgrst, 'reload schema'");
    expect(
      statements.some((statement) =>
        statement.startsWith(
          "revoke select on table public.expenses, public.projects, public.academic_terms, public.term_funds from public, anon, authenticated, fte_clearance_runtime, fte_clearance_operator",
        ),
      ),
    ).toBe(true);
    for (const [table, columns] of Object.entries(restrictedColumns)) {
      const colList = columns.join(", ");
      expect(
        statements.some(
          (statement) =>
            statement ===
            `revoke select (${colList}) on public.${table} from public, anon, authenticated, fte_clearance_runtime, fte_clearance_operator`,
        ),
        `phase 2 column revoke for ${table}(${colList})`,
      ).toBe(true);
    }
    expect(statements).toContain(
      "revoke all on function public.public_project_details(text) from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator",
    );
    expect(statements).toContain(
      "grant execute on function public.public_project_details(text) to service_role",
    );
  });
});

describe.skipIf(!pgliteModule)("staged finance rollout transition and fail-closed rollback", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("transitions from baseline through phase-1 service-only RPC to phase-2 restrictions", async () => {
    const { phase1File, phase1Sql, phase2Sql } = locateRolloutMigrations();
    const db = await createBaseDb(phase1File);
    try {
      await seedRolloutFixture(db);

      // Stage 0: baseline main before phase 1 or phase 2.
      const missingProc = (
        await db.query<{ oid: string | null }>(
          "select to_regprocedure('public.public_project_details(text)')::text as oid",
        )
      ).rows[0];
      expect(missingProc?.oid, "stage 0 RPC absent").toBeNull();
      await asRole(db, "service_role", async () => {
        await expect(
          db.query("select * from public.public_project_details('term-pub')"),
          "stage 0 new RPC fails closed before phase 1",
        ).rejects.toMatchObject({ code: "42883" });
      });

      const stage0Privileges = await snapshotFinancialPrivileges(db);
      const stage0LegacyByRole = {
        anon: await runLegacyClientQueries(db, "anon"),
        authenticated: await runLegacyClientQueries(db, "authenticated"),
      };
      for (const role of apiRoles) {
        expect(stage0LegacyByRole[role].terms, `stage 0 ${role} terms`).toEqual([
          {
            id: "term-pub",
            slug: "term-pub",
            publication_status: "published",
            is_current: true,
            opening_cents: 100000,
          },
        ]);
        expect(stage0LegacyByRole[role].expenses, `stage 0 ${role} expenses`).toEqual([
          {
            receipt: "EXP-PUB",
            description: "Published supplies",
            category: "Operations",
            amount_cents: 43210,
            status: "Published",
          },
        ]);
        expect(
          stage0LegacyByRole[role].projects.map((row) => row.id),
          `stage 0 ${role} projects`,
        ).toEqual(["proj-card", "proj-page"]);
        expect(stage0LegacyByRole[role].funds, `stage 0 ${role} funds`).toEqual([
          {
            term_id: "term-pub",
            inflow_cents: 50000,
            committed_cents: 12500,
            spent_override_cents: 27500,
            spent_note: "Verified audit override",
            opening_cents: 100000,
          },
        ]);
      }

      // Stage 1: apply phase 1 ONLY (expand — service-only RPC, zero table privilege changes).
      await db.exec(phase1Sql);

      const stage1Privileges = await snapshotFinancialPrivileges(db);
      expect(stage1Privileges, "phase 1 must not alter any existing table privileges").toEqual(
        stage0Privileges,
      );

      const procMeta = (
        await db.query<{ prosecdef: boolean; proconfig: string[] | null }>(
          "select prosecdef, proconfig from pg_proc where oid = to_regprocedure('public.public_project_details(text)')",
        )
      ).rows[0];
      expect(procMeta?.prosecdef, "stage 1 security definer").toBe(true);
      expect(
        procMeta?.proconfig?.some(
          (entry) => entry === 'search_path=""' || entry === "search_path=",
        ),
        "stage 1 empty search_path",
      ).toBe(true);

      for (const role of allRoles) {
        const allowed = (
          await db.query<{ allowed: boolean }>(
            "select has_function_privilege($1, to_regprocedure('public.public_project_details(text)'), 'EXECUTE') as allowed",
            [role],
          )
        ).rows[0]?.allowed;
        expect(allowed, `stage 1 ${role} EXECUTE on public_project_details`).toBe(
          role === "service_role",
        );
      }
      for (const role of nonServiceRoles) {
        await asRole(db, role, async () => {
          await expect(
            db.query("select * from public.public_project_details('term-pub')"),
            `stage 1 ${role} direct RPC denied`,
          ).rejects.toMatchObject({ code: "42501" });
        });
      }

      // Old client keeps operating seamlessly during stage 1.
      for (const role of apiRoles) {
        expect(
          await runLegacyClientQueries(db, role),
          `stage 1 old client (${role}) must remain identical to baseline`,
        ).toEqual(stage0LegacyByRole[role]);
      }

      // New server-masked reads operate cleanly during stage 1.
      await verifyServerMaskedBoard(db, "stage 1");

      // Stage 2: apply phase 2 AFTER server-masked reads verified (contract — final restrictions).
      await db.exec(phase2Sql);

      for (const role of allRoles) {
        const allowed = (
          await db.query<{ allowed: boolean }>(
            "select has_function_privilege($1, to_regprocedure('public.public_project_details(text)'), 'EXECUTE') as allowed",
            [role],
          )
        ).rows[0]?.allowed;
        expect(allowed, `stage 2 ${role} EXECUTE on public_project_details`).toBe(
          role === "service_role",
        );
      }

      for (const [table, columns] of Object.entries(restrictedColumns)) {
        for (const role of allRoles.filter((entry) => entry !== "service_role")) {
          const tableAllowed = (
            await db.query<{ allowed: boolean }>(
              "select has_table_privilege($1, $2, 'SELECT') as allowed",
              [role, `public.${table}`],
            )
          ).rows[0]?.allowed;
          expect(tableAllowed, `stage 2 ${role} table SELECT on ${table}`).toBe(false);
        }
        for (const column of columns) {
          for (const role of allRoles) {
            const colAllowed = (
              await db.query<{ allowed: boolean }>(
                "select has_column_privilege($1, $2, $3, 'SELECT') as allowed",
                [role, `public.${table}`, column],
              )
            ).rows[0]?.allowed;
            expect(colAllowed, `stage 2 ${role} SELECT on ${table}.${column}`).toBe(
              role === "service_role",
            );
          }
        }
      }

      for (const role of apiRoles) {
        await asRole(db, role, async () => {
          // Final denials and fail-closed rollback proof: legacy anon queries fail with 42501.
          await expect(
            db.query("select details from public.projects"),
            `stage 2 ${role} projects.details denied`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query("select * from public.projects"),
            `stage 2 ${role} projects.* denied`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query("select amount_cents from public.expenses"),
            `stage 2 ${role} expenses.amount_cents denied`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query("select opening_cents from public.academic_terms"),
            `stage 2 ${role} academic_terms.opening_cents denied`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query(
              "select inflow_cents, committed_cents, spent_override_cents from public.term_funds",
            ),
            `stage 2 ${role} term_funds amounts denied`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query("select * from public.public_project_details('term-pub')"),
            `stage 2 ${role} public_project_details denied`,
          ).rejects.toMatchObject({ code: "42501" });

          // Non-financial metadata columns remain readable under existing RLS policies.
          expect(
            (
              await db.query(
                "select id from public.projects where council_id = 'fte-ssc' order by id",
              )
            ).rows,
          ).toEqual([{ id: "proj-card" }, { id: "proj-page" }]);
          expect(
            (
              await db.query(
                "select receipt from public.expenses where council_id = 'fte-ssc' order by receipt",
              )
            ).rows,
          ).toEqual([{ receipt: "EXP-PUB" }]);
          expect(
            (
              await db.query(
                "select id from public.academic_terms where council_id = 'fte-ssc' and publication_status = 'published' order by id",
              )
            ).rows,
          ).toEqual([{ id: "term-pub" }]);
          expect(
            (
              await db.query(
                "select term_id, spent_note from public.term_funds where term_id in ('term-pub', 'term-draft') order by term_id",
              )
            ).rows,
          ).toEqual([{ term_id: "term-pub", spent_note: "Verified audit override" }]);
        });
      }

      for (const role of clearanceRoles) {
        await asRole(db, role, async () => {
          await expect(
            db.query("select * from public.public_project_details('term-pub')"),
            `stage 2 ${role} public_project_details denied`,
          ).rejects.toMatchObject({ code: "42501" });
        });
      }

      // New server-masked reads continue operating cleanly after phase 2 lock-down.
      await verifyServerMaskedBoard(db, "stage 2");
    } finally {
      await db.close();
    }
  }, 30_000);

  it("fails closed atomically if phase 2 runs out of order before phase 1", async () => {
    const { phase1File, phase2Sql } = locateRolloutMigrations();
    const db = await createBaseDb(phase1File);
    try {
      await seedRolloutFixture(db);
      const beforePrivileges = await snapshotFinancialPrivileges(db);
      await expect(db.exec(phase2Sql)).rejects.toMatchObject({ code: "42883" });
      await db.exec("rollback");
      expect(
        await snapshotFinancialPrivileges(db),
        "out-of-order phase 2 failure must roll back all table grant changes",
      ).toEqual(beforePrivileges);
    } finally {
      await db.close();
    }
  }, 30_000);
});
