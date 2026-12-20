import { readFileSync, readdirSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));
import {
  publicAmount,
  publicProject,
  publicProjectCard,
  publicPublication,
} from "@/domain/amount-masking";
import { livePublicBoardRepository } from "@/domain/live-public-board";
import {
  normalizePublicProjectDetails,
  projectWithPublicSections,
  withProjectReceiptSpend,
} from "@/domain/project-public-details";
import {
  resolveProjectCardMetaPublic,
  resolveProjectDetailsPublic,
  type TermProjectPublication,
} from "@/domain/public-board";
import type { ProjectStatus } from "@/domain/fixture";

const directory = new URL("../supabase/migrations/", import.meta.url);
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

type Database = {
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
};

async function createMigratedDb(): Promise<Database> {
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
  for (const name of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(new URL(name, directory), "utf8"));
  }
  return db;
}

type ProjectedProjectRow = {
  id: string;
  council_id: string;
  slug: string;
  name: string;
  status: ProjectStatus;
  summary: string;
  details: unknown;
  details_public: boolean | null;
  card_meta_public: boolean | null;
  card_budget_spent_cents: number | null;
};

function toNextProject(
  row: ProjectedProjectRow,
  amounts: ReadonlyMap<string, number>,
): TermProjectPublication {
  const detailsPublic = resolveProjectDetailsPublic(row.status, row.details_public);
  const cardMetaPublic = resolveProjectCardMetaPublic(row.card_meta_public);
  const details = normalizePublicProjectDetails(row.details);
  const cardBudgetSpentCents =
    !detailsPublic && cardMetaPublic && details && row.card_budget_spent_cents !== null
      ? row.card_budget_spent_cents
      : undefined;
  return projectWithPublicSections({
    id: row.id,
    slug: row.slug,
    name: row.name,
    title: row.name,
    status: row.status,
    published: true,
    summary: row.summary,
    termId: "term",
    detailsPublic,
    cardMetaPublic,
    ...(cardBudgetSpentCents !== undefined ? { cardBudgetSpentCents } : {}),
    ...(details ? { details: withProjectReceiptSpend(details, amounts) } : {}),
  });
}

function omitKeys<T extends Record<string, unknown>, K extends keyof T>(
  record: T,
  keys: readonly K[],
): Omit<T, K> {
  const excluded = new Set<string>(keys as readonly string[]);
  return Object.fromEntries(Object.entries(record).filter(([key]) => !excluded.has(key))) as Omit<
    T,
    K
  >;
}

it.skipIf(!pgliteModule)(
  "keeps raw project bookkeeping private and only returns spending from published receipts",
  async () => {
    const db = await createMigratedDb();
    try {
      await db.exec(`
        insert into public.councils(id, name)
        values ('fte-ssc', 'FTE'),
               ('other-council', 'Other');
        insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, opening_cents)
        values ('term', 'fte-ssc', 'term', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', 10000),
               ('draft-term', 'fte-ssc', 'draft-term', '2026-2027', 'Second Semester', '2027-01-01', '2027-05-31', 'draft', 20000),
               ('archive', 'fte-ssc', 'archive', '2025-2026', 'Second Semester', '2026-01-01', '2026-05-31', 'archived', 30000),
               ('other-term', 'other-council', 'other-term', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', 40000);
        insert into public.term_funds(term_id, inflow_cents, committed_cents)
        values ('term', 5000, 1000);
        insert into public.expenses(receipt, term_id, council_id, amount_cents, status)
        values ('VISIBLE', 'term', 'fte-ssc', 120, 'Published'),
               ('PRIVATE', 'term', 'fte-ssc', 450, 'Approved'),
               ('LEGACY', 'term', 'fte-ssc', 320, 'Approved'),
               ('PRIVATE', 'archive', 'fte-ssc', 999, 'Published'),
               ('OTHER-COUNCIL', 'other-term', 'other-council', 888, 'Published');
        insert into public.projects(id, term_id, council_id, slug, name, status, published, details)
        values ('public', 'term', 'fte-ssc', 'public', 'Public', 'Completed', false, '{"description":"Keep this"}'),
               ('legacy', 'term', 'fte-ssc', 'legacy', 'Legacy', 'Completed', true, '{"linkedReceipt":"LEGACY","budgetSpentCents":320}'),
               ('draft', 'term', 'fte-ssc', 'draft', 'Draft', 'Proposed', false, '{}'),
               ('draft-term-project', 'draft-term', 'fte-ssc', 'draft-term-project', 'Draft term project', 'Completed', true, '{"description":"Draft term"}'),
               ('archived', 'archive', 'fte-ssc', 'archived', 'Archived', 'Completed', true, '{}'),
               ('other-council-project', 'other-term', 'other-council', 'other', 'Other council', 'Completed', true, '{"linkedReceipts":["OTHER-COUNCIL"],"budgetSpentCents":888}');

        set role service_role;
        select id from public.admin_update_project(
          'public', 'term', '{"details":{"linkedReceipts":["PRIVATE","VISIBLE"]}}',
          (select updated_at from public.projects where id = 'public')
        );
        reset role;
        update public.projects set published = true where id = 'public';
        set role service_role;
      `);
      expect(
        (await db.query("select details from public.projects where id = 'public'")).rows,
      ).toEqual([
        {
          details: {
            description: "Keep this",
            linkedReceipts: ["PRIVATE", "VISIBLE"],
            budgetSpentCents: 570,
          },
        },
      ]);
      await db.exec("reset role");

      for (const role of [
        "public",
        "anon",
        "authenticated",
        "fte_clearance_runtime",
        "fte_clearance_operator",
        "service_role",
      ]) {
        const { rows } = await db.query<{ allowed: boolean }>(
          "select has_function_privilege($1, to_regprocedure('public.public_project_details(text)'), 'EXECUTE') as allowed",
          [role],
        );
        expect(rows[0]?.allowed, `${role} EXECUTE on public_project_details`).toBe(
          role === "service_role",
        );
      }

      for (const role of ["anon", "authenticated"]) {
        await db.exec(`set role ${role}`);
        await expect(db.query("select details from public.projects")).rejects.toMatchObject({
          code: "42501",
        });
        await expect(db.query("select * from public.projects")).rejects.toMatchObject({
          code: "42501",
        });
        await expect(db.query("select amount_cents from public.expenses")).rejects.toMatchObject({
          code: "42501",
        });
        await expect(
          db.query("select opening_cents from public.academic_terms"),
        ).rejects.toMatchObject({ code: "42501" });
        await expect(db.query("select inflow_cents from public.term_funds")).rejects.toMatchObject({
          code: "42501",
        });
        await expect(
          db.query("select id, details from public.public_project_details('term') order by id"),
        ).rejects.toMatchObject({ code: "42501" });
        expect(
          (
            await db.query(
              "select id from public.projects where council_id = 'fte-ssc' order by id",
            )
          ).rows,
        ).toEqual([{ id: "legacy" }, { id: "public" }]);
        await db.exec("reset role");
      }

      for (const role of ["fte_clearance_runtime", "fte_clearance_operator"]) {
        await db.exec(`set role ${role}`);
        await expect(
          db.query("select id from public.public_project_details('term')"),
        ).rejects.toMatchObject({ code: "42501" });
        await db.exec("reset role");
      }

      await db.exec("set role service_role");
      expect(
        (
          await db.query(
            "select id, details from public.public_project_details('term') where council_id = 'fte-ssc' order by id",
          )
        ).rows,
      ).toEqual([
        { id: "legacy", details: { linkedReceipts: [], budgetSpentCents: 0 } },
        {
          id: "public",
          details: {
            description: "Keep this",
            linkedReceipts: ["VISIBLE"],
            budgetSpentCents: 120,
          },
        },
      ]);
      expect(
        (await db.query("select id from public.public_project_details('archive')")).rows,
      ).toEqual([]);
      expect(
        (await db.query("select id from public.public_project_details('draft-term')")).rows,
      ).toEqual([]);
      expect(
        (
          await db.query(
            "select id from public.public_project_details('other-term') where council_id = 'fte-ssc'",
          )
        ).rows,
      ).toEqual([]);
      await db.exec("reset role");

      await db.exec(`
        update public.expenses set status = 'Voided'
          where term_id = 'term' and receipt = 'VISIBLE';
        set role service_role;
      `);
      expect(
        (
          await db.query(
            "select details from public.public_project_details('term') where id = 'public'",
          )
        ).rows,
      ).toEqual([
        { details: { description: "Keep this", linkedReceipts: [], budgetSpentCents: 0 } },
      ]);
    } finally {
      await db.close();
    }
  },
  30_000,
);

describe.skipIf(!pgliteModule)("public_project_details visibility projection contract", () => {
  const fullStory = {
    sdgs: [4, 9],
    owner: "Education Committee",
    timeline: "1 Sep 2026 – 10 Dec 2026",
    budgetPlannedCents: 50_000,
    description: "Hidden rationale narrative",
    objectives: ["Hidden objective one"],
    currentStatus: "75% · Delivery phase",
    accomplishment: [
      { label: "Students reached", value: "120", internalNote: "Admin accomplishment note" },
    ],
    photos: ["hidden-evidence.jpg"],
    documents: [
      {
        id: "DOC-1",
        label: "Hidden report",
        filePath: "/documents/doc-1.pdf",
        internalPath: "/private/doc-1.pdf",
        uploadedBy: "officer@example",
      },
      {
        id: "DOC-2",
        label: "Metadata-only record",
        internalNote: "Admin document note",
      },
    ],
    linkedReceipts: ["PRIVATE", "VISIBLE"],
    budgetSpentCents: 570,
    milestones: [{ label: "Internal milestone", date: "2026-10-01" }],
    internalNotes: "Admin-only note",
  };
  const expectedFullPublic = {
    sdgs: [4, 9],
    owner: "Education Committee",
    timeline: "1 Sep 2026 – 10 Dec 2026",
    budgetPlannedCents: 50_000,
    description: "Hidden rationale narrative",
    objectives: ["Hidden objective one"],
    currentStatus: "75% · Delivery phase",
    accomplishment: [{ label: "Students reached", value: "120" }],
    photos: ["hidden-evidence.jpg"],
    documents: [
      { id: "DOC-1", label: "Hidden report", filePath: "/documents/doc-1.pdf" },
      { id: "DOC-2", label: "Metadata-only record" },
    ],
    linkedReceipts: ["VISIBLE"],
    budgetSpentCents: 120,
  };
  // Card-only SQL details omit receipt associations; published spend travels via
  // the SQL-computed card_budget_spent_cents column instead.
  const expectedCardOnly = {
    sdgs: [4, 9],
    owner: "Education Committee",
    timeline: "1 Sep 2026 – 10 Dec 2026",
  };
  const amounts = new Map([["VISIBLE", 120]]);
  const rowsByRole = new Map<string, Map<string, ProjectedProjectRow>>();
  let db: Awaited<ReturnType<typeof createMigratedDb>> | undefined;

  beforeAll(async () => {
    db = await createMigratedDb();
    const cases: readonly {
      id: string;
      status: ProjectStatus;
      detailsPublic: boolean | null;
      cardMetaPublic: boolean | null;
      details: unknown;
    }[] = [
      {
        id: "legacy-completed",
        status: "Completed",
        detailsPublic: null,
        cardMetaPublic: null,
        details: fullStory,
      },
      {
        id: "all-true-sections",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: {
            overview: true,
            results: true,
            evidence: true,
            documents: true,
            secretExtra: "never-leak",
          },
        },
      },
      {
        id: "ongoing-legacy-card",
        status: "Ongoing",
        detailsPublic: null,
        cardMetaPublic: null,
        details: fullStory,
      },
      {
        id: "proposed-card-on",
        status: "Proposed",
        detailsPublic: null,
        cardMetaPublic: true,
        details: fullStory,
      },
      {
        id: "completed-page-off-card-on",
        status: "Completed",
        detailsPublic: false,
        cardMetaPublic: true,
        details: fullStory,
      },
      {
        id: "page-off-card-off",
        status: "Completed",
        detailsPublic: false,
        cardMetaPublic: false,
        details: fullStory,
      },
      {
        id: "ongoing-card-off-no-sdgs",
        status: "Ongoing",
        detailsPublic: null,
        cardMetaPublic: false,
        details: {
          owner: "Hidden Committee",
          timeline: "Hidden Timeline",
          description: "Hidden Story",
          linkedReceipts: ["VISIBLE"],
          budgetSpentCents: 120,
        },
      },
      {
        id: "precedence-completed-default",
        status: "Completed",
        detailsPublic: null,
        cardMetaPublic: false,
        details: fullStory,
      },
      {
        id: "precedence-ongoing-explicit",
        status: "Ongoing",
        detailsPublic: true,
        cardMetaPublic: false,
        details: fullStory,
      },
      {
        id: "section-no-overview",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: { overview: false, results: true, evidence: true, documents: true },
        },
      },
      {
        id: "section-no-results",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: { overview: true, results: false, evidence: true, documents: true },
        },
      },
      {
        id: "section-no-evidence",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: { overview: true, results: true, evidence: false, documents: true },
        },
      },
      {
        id: "section-no-documents",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: { overview: true, results: true, evidence: true, documents: false },
        },
      },
      {
        id: "section-all-false",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: { overview: false, results: false, evidence: false, documents: false },
        },
      },
      {
        id: "malformed-null",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: { ...fullStory, publicSections: null },
      },
      {
        id: "malformed-array",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: { ...fullStory, publicSections: [] },
      },
      {
        id: "malformed-scalar",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: { ...fullStory, publicSections: "false" },
      },
      {
        id: "malformed-partial",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: { ...fullStory, publicSections: { overview: false } },
      },
      {
        id: "malformed-string-bool",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: { overview: "false", results: true, evidence: true, documents: true },
        },
      },
      {
        id: "malformed-num-bool",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          publicSections: { overview: 0, results: 1, evidence: true, documents: true },
        },
      },
      {
        id: "malformed-page-off",
        status: "Ongoing",
        detailsPublic: false,
        cardMetaPublic: true,
        details: { ...fullStory, publicSections: { overview: "false" } },
      },
      {
        id: "malformed-non-object-array",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: ["publicSections"],
      },
      {
        id: "malformed-non-object-null",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: null,
      },
      {
        id: "card-only-manual-unlinked",
        status: "Ongoing",
        detailsPublic: null,
        cardMetaPublic: true,
        details: {
          sdgs: [4],
          owner: "Education Committee",
          timeline: "1 Sep 2026 – 10 Dec 2026",
          budgetSpentCents: 999_999,
          card_budget_spent_cents: 999_999,
          cardBudgetSpentCents: 999_999,
        },
      },
      {
        id: "card-only-unpublished-receipt",
        status: "Ongoing",
        detailsPublic: false,
        cardMetaPublic: true,
        details: {
          sdgs: [4],
          owner: "Education Committee",
          timeline: "1 Sep 2026 – 10 Dec 2026",
          linkedReceipts: ["PRIVATE"],
          budgetSpentCents: 450,
        },
      },
      {
        id: "card-only-legacy-receipt",
        status: "Proposed",
        detailsPublic: null,
        cardMetaPublic: true,
        details: {
          sdgs: [4],
          owner: "Education Committee",
          timeline: "1 Sep 2026 – 10 Dec 2026",
          linkedReceipt: "VISIBLE",
          budgetSpentCents: 999,
        },
      },
      {
        id: "card-only-spend-no-meta",
        status: "Ongoing",
        detailsPublic: null,
        cardMetaPublic: true,
        details: {
          linkedReceipts: ["VISIBLE"],
          budgetSpentCents: 120,
        },
      },
      {
        id: "nested-empty-arrays",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          accomplishment: [],
          documents: [],
        },
      },
      {
        id: "nested-malformed-docs-secret",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          documents: [{ id: "DOC-1", label: "Bad", filePath: 42, secret: "NEVER-LEAK-DOC" }],
        },
      },
      {
        id: "nested-malformed-docs-object",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          documents: { secret: "NEVER-LEAK-DOC-OBJ" },
        },
      },
      {
        id: "nested-malformed-acc-secret",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          accomplishment: [{ value: "120", secret: "NEVER-LEAK-ACC" }],
        },
      },
      {
        id: "nested-malformed-acc-null",
        status: "Completed",
        detailsPublic: true,
        cardMetaPublic: true,
        details: {
          ...fullStory,
          accomplishment: null,
        },
      },
    ];

    await db.exec(`
      insert into public.councils(id, name) values ('fte-ssc', 'FTE');
      insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status)
      values ('term', 'fte-ssc', 'term', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published');
      insert into public.expenses(receipt, term_id, council_id, amount_cents, status)
      values ('VISIBLE', 'term', 'fte-ssc', 120, 'Published'),
             ('PRIVATE', 'term', 'fte-ssc', 450, 'Approved');
    `);
    for (const item of cases) {
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, published, summary, details, details_public, card_meta_public)
         values ($1, 'term', 'fte-ssc', $1, $1, $2, true, 'Public summary', $3::jsonb, $4, $5)`,
        [
          item.id,
          item.status,
          JSON.stringify(item.details),
          item.detailsPublic,
          item.cardMetaPublic,
        ],
      );
    }

    for (const deniedRole of [
      "anon",
      "authenticated",
      "fte_clearance_runtime",
      "fte_clearance_operator",
    ]) {
      await db.exec(`set role ${deniedRole}`);
      await expect(
        db.query("select * from public.public_project_details('term') order by id"),
        `${deniedRole} must not execute public_project_details`,
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role");
    }

    await db.exec("set role service_role");
    const { rows } = await db.query<ProjectedProjectRow>(
      "select * from public.public_project_details('term') order by id",
    );
    rowsByRole.set("service_role", new Map(rows.map((row) => [row.id, row])));
    await db.exec("reset role");
  }, 30_000);

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await db?.close();
  });

  it("preserves absent legacy flags and explicit all-true sections while stripping non-public keys", () => {
    for (const [role, byId] of rowsByRole) {
      const legacyRow = byId.get("legacy-completed")!;
      const allTrueRow = byId.get("all-true-sections")!;
      expect(legacyRow.details, `${role} legacy-completed`).toEqual(expectedFullPublic);
      expect(legacyRow.card_budget_spent_cents, `${role} legacy-completed card spend`).toBeNull();
      expect(allTrueRow.details, `${role} all-true-sections`).toEqual(expectedFullPublic);
      expect(allTrueRow.card_budget_spent_cents, `${role} all-true-sections card spend`).toBeNull();
      expect(JSON.stringify(legacyRow.details)).not.toMatch(
        /Admin accomplishment note|\/private\/doc-1\.pdf|officer@example|Admin document note/,
      );
      expect(
        (legacyRow.details as { documents: Record<string, unknown>[] }).documents[1],
      ).not.toHaveProperty("filePath");
    }
  });

  it("gives public page precedence over card_meta_public = false", () => {
    for (const [role, byId] of rowsByRole) {
      for (const id of ["precedence-completed-default", "precedence-ongoing-explicit"]) {
        const row = byId.get(id)!;
        expect(row.details, `${role} ${id}`).toEqual(expectedFullPublic);
        expect(row.card_budget_spent_cents, `${role} ${id} card spend`).toBeNull();
        const card = publicProjectCard(toNextProject(row, amounts), "off");
        expect(card.detailsPublic).toBe(true);
        expect(card.cardMetaPublic).toBe(false);
        expect(card.details).toEqual({
          sdgs: "SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure",
          owner: "Education Committee",
          timeline: "1 Sep 2026 – 10 Dec 2026",
          budgetSpentCents: publicAmount(120, "off"),
        });
      }
    }
  });

  it("limits page-off projects to public card fields without receipt associations when card metadata is allowed", () => {
    for (const [role, byId] of rowsByRole) {
      for (const id of ["ongoing-legacy-card", "proposed-card-on", "completed-page-off-card-on"]) {
        const row = byId.get(id)!;
        expect(row.details, `${role} ${id}`).toEqual(expectedCardOnly);
        expect(row.card_budget_spent_cents, `${role} ${id} card spend`).toBe(120);
        expect(JSON.stringify(row)).not.toMatch(
          /linkedReceipts|linkedReceipt|VISIBLE|PRIVATE|Hidden rationale|Hidden objective|hidden-evidence|DOC-1|DOC-2|50000|570/,
        );
        const card = publicProjectCard(toNextProject(row, amounts), "off");
        expect(card.detailsPublic).toBe(false);
        expect(card.cardMetaPublic).toBe(true);
        expect(card).not.toHaveProperty("cardBudgetSpentCents");
        expect(card.details).toEqual({
          sdgs: "SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure",
          owner: "Education Committee",
          timeline: "1 Sep 2026 – 10 Dec 2026",
          budgetSpentCents: publicAmount(120, "off"),
        });
      }
      const unlinked = byId.get("card-only-manual-unlinked")!;
      expect(unlinked.details, `${role} card-only-manual-unlinked`).toEqual({
        sdgs: [4],
        owner: "Education Committee",
        timeline: "1 Sep 2026 – 10 Dec 2026",
      });
      expect(unlinked.card_budget_spent_cents, `${role} unlinked card spend`).toBe(0);
      expect(JSON.stringify(unlinked)).not.toContain("999999");

      const unpublished = byId.get("card-only-unpublished-receipt")!;
      expect(unpublished.details, `${role} card-only-unpublished-receipt`).toEqual({
        sdgs: [4],
        owner: "Education Committee",
        timeline: "1 Sep 2026 – 10 Dec 2026",
      });
      expect(unpublished.card_budget_spent_cents, `${role} unpublished card spend`).toBe(0);
      expect(JSON.stringify(unpublished)).not.toMatch(/PRIVATE|450/);

      const legacyReceipt = byId.get("card-only-legacy-receipt")!;
      expect(legacyReceipt.details, `${role} card-only-legacy-receipt`).toEqual({
        sdgs: [4],
        owner: "Education Committee",
        timeline: "1 Sep 2026 – 10 Dec 2026",
      });
      expect(legacyReceipt.card_budget_spent_cents, `${role} legacy card spend`).toBe(120);
      expect(JSON.stringify(legacyReceipt)).not.toMatch(/VISIBLE|999|linkedReceipt/);

      const spendOnly = byId.get("card-only-spend-no-meta")!;
      expect(spendOnly.details, `${role} card-only-spend-no-meta`).toEqual({});
      expect(spendOnly.card_budget_spent_cents, `${role} spend-only card spend`).toBe(120);
      expect(publicProjectCard(toNextProject(spendOnly, amounts), "off").details).toEqual({
        sdgs: "",
        owner: "",
        timeline: "",
        budgetSpentCents: publicAmount(120, "off"),
      });
    }
  });

  it("hides card metadata, spend, and story fields when both page and card metadata are off", () => {
    for (const [role, byId] of rowsByRole) {
      const bothOff = byId.get("page-off-card-off")!;
      const noSdgs = byId.get("ongoing-card-off-no-sdgs")!;
      expect(bothOff.details, `${role} page-off-card-off`).toEqual({
        sdgs: [4, 9],
      });
      expect(bothOff.card_budget_spent_cents, `${role} both-off card spend`).toBeNull();
      expect(noSdgs.details, `${role} ongoing-card-off-no-sdgs`).toEqual({});
      expect(noSdgs.card_budget_spent_cents, `${role} no-sdgs card spend`).toBeNull();
      expect(publicProjectCard(toNextProject(bothOff, amounts), "off").details).toEqual({
        sdgs: "SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure",
      });
    }
  });

  it("strips hidden overview, results, evidence, and documents fields when publicSections flags are false", () => {
    for (const [role, byId] of rowsByRole) {
      expect(byId.get("section-no-overview")?.details, `${role} overview=false`).toEqual({
        ...omitKeys(expectedFullPublic, ["description", "objectives"]),
        publicSections: { overview: false, results: true, evidence: true, documents: true },
      });
      expect(byId.get("section-no-results")?.details, `${role} results=false`).toEqual({
        ...omitKeys(expectedFullPublic, ["currentStatus", "accomplishment"]),
        publicSections: { overview: true, results: false, evidence: true, documents: true },
      });
      expect(byId.get("section-no-evidence")?.details, `${role} evidence=false`).toEqual({
        ...omitKeys(expectedFullPublic, ["photos"]),
        publicSections: { overview: true, results: true, evidence: false, documents: true },
      });
      expect(byId.get("section-no-documents")?.details, `${role} documents=false`).toEqual({
        ...omitKeys(expectedFullPublic, ["documents"]),
        publicSections: { overview: true, results: true, evidence: true, documents: false },
      });
      expect(byId.get("section-all-false")?.details, `${role} all-false`).toEqual({
        ...omitKeys(expectedFullPublic, [
          "description",
          "objectives",
          "currentStatus",
          "accomplishment",
          "photos",
          "documents",
        ]),
        publicSections: { overview: false, results: false, evidence: false, documents: false },
      });
      const story = publicProject(toNextProject(byId.get("section-no-overview")!, amounts), "off");
      expect(story.details).toMatchObject({
        description: "",
        objectives: [],
        currentStatus: "75% · Delivery phase",
        publicSections: { overview: false, results: true, evidence: true, documents: true },
      });
    }
  });

  it("fails closed safely to null for malformed publicSections flags and non-object details", () => {
    for (const [role, byId] of rowsByRole) {
      for (const id of [
        "malformed-null",
        "malformed-array",
        "malformed-scalar",
        "malformed-partial",
        "malformed-string-bool",
        "malformed-num-bool",
        "malformed-page-off",
        "malformed-non-object-array",
        "malformed-non-object-null",
      ]) {
        const row = byId.get(id)!;
        expect(row.details, `${role} ${id}`).toBeNull();
        expect(row.card_budget_spent_cents, `${role} ${id} card spend`).toBeNull();
        expect(toNextProject(row, amounts).details, `${role} next ${id}`).toBeUndefined();
      }
    }
  });

  it("projects nested accomplishment and document arrays to normalized keys and fails closed on malformed items", () => {
    for (const [role, byId] of rowsByRole) {
      expect(byId.get("nested-empty-arrays")?.details, `${role} nested-empty-arrays`).toEqual({
        ...expectedFullPublic,
        accomplishment: [],
        documents: [],
      });
      for (const [id, field, secret] of [
        ["nested-malformed-docs-secret", "documents", "NEVER-LEAK-DOC"],
        ["nested-malformed-docs-object", "documents", "NEVER-LEAK-DOC-OBJ"],
        ["nested-malformed-acc-secret", "accomplishment", "NEVER-LEAK-ACC"],
        ["nested-malformed-acc-null", "accomplishment", ""],
      ] as const) {
        const row = byId.get(id)!;
        expect((row.details as Record<string, unknown>)[field], `${role} ${id}`).toBeNull();
        if (secret) expect(JSON.stringify(row)).not.toContain(secret);
        expect(toNextProject(row, amounts).details, `${role} next ${id}`).toBeUndefined();
      }
    }
  });

  it("threads real PGlite SQL projections through livePublicBoardRepository and amount masking", async () => {
    const serviceRows = Array.from(rowsByRole.get("service_role")!.values());
    await db!.exec("set role service_role");
    const publishedExpenses = (
      await db!.query(
        "select receipt, description, category, transacted_on, posted_on, amount_cents, status, file_path from public.expenses where term_id = 'term' and status = 'Published' order by receipt",
      )
    ).rows;
    await db!.exec("reset role");

    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_ANON_KEY", "local-test-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(input));
        const path = url.pathname.split("/rest/v1/")[1];
        expect(path).not.toBe("projects");
        const restricted = [
          "expenses",
          "rpc/public_project_details",
          "rpc/public_funds_snapshot",
        ].includes(path);
        const key = restricted ? "synthetic-server-key" : "local-test-anon";
        expect(new Headers(init?.headers).get("apikey")).toBe(key);
        expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${key}`);
        if (restricted) expect(init?.redirect).toBe("error");
        if (path === "academic_terms") {
          return Response.json([
            {
              id: "term",
              council_id: "fte-ssc",
              slug: "term",
              academic_year: "2026-2027",
              name: "First Semester",
              starts_on: "2026-08-01",
              ends_on: "2026-12-31",
              publication_status: "published",
              is_current: true,
            },
          ]);
        }
        if (path === "expenses") return Response.json(publishedExpenses);
        if (path === "rpc/public_project_details") return Response.json(serviceRows);
        if (path === "rpc/public_funds_snapshot") {
          return Response.json([
            {
              term_id: "term",
              opening_cents: null,
              inflow_cents: null,
              committed_cents: null,
              spent_override_cents: null,
              spent_note: null,
              published_spent_cents: publishedExpenses.reduce(
                (sum, row) => sum + Number(row.amount_cents),
                0,
              ),
            },
          ]);
        }
        return Response.json([]);
      }),
    );

    const board = await livePublicBoardRepository.getPublicBoard();
    expect(board.state).toBe("ready");
    if (board.state !== "ready") throw new Error("Expected ready board");

    const unmasked = publicPublication(board.publication, "off");
    const maskedByMode = {
      leading: publicPublication(board.publication, "leading"),
      thousands: publicPublication(board.publication, "thousands"),
      all: publicPublication(board.publication, "all"),
    };
    const unmaskedById = new Map(unmasked.projects.map((project) => [project.id, project]));

    for (const id of [
      "ongoing-legacy-card",
      "proposed-card-on",
      "completed-page-off-card-on",
      "card-only-legacy-receipt",
      "card-only-spend-no-meta",
    ]) {
      const card = unmaskedById.get(id)!;
      expect(card.details?.budgetSpentCents, `${id} unmasked`).toEqual(publicAmount(120, "off"));
      expect(card.details).not.toHaveProperty("linkedReceipts");
      expect(card.details).not.toHaveProperty("linkedReceipt");
      expect(JSON.stringify(card)).not.toMatch(/VISIBLE|PRIVATE/);
      expect(await livePublicBoardRepository.getProjectStory(id)).toBeUndefined();
      for (const mode of ["leading", "thousands", "all"] as const) {
        const maskedCard = maskedByMode[mode].projects.find((project) => project.id === id)!;
        expect(maskedCard.details?.budgetSpentCents, `${id} ${mode}`).toEqual(
          publicAmount(120, mode),
        );
        expect(maskedCard).not.toHaveProperty("cardBudgetSpentCents");
        expect(maskedCard.details).not.toHaveProperty("linkedReceipts");
        expect(maskedCard.details?.budgetSpentCents).not.toHaveProperty("cents");
        expect(JSON.stringify(maskedCard)).not.toMatch(/VISIBLE|PRIVATE|120/);
      }
    }

    const legacyStory = await livePublicBoardRepository.getProjectStory("legacy-completed");
    expect(legacyStory?.state).toBe("ready");
    if (legacyStory?.state !== "ready") throw new Error("Expected ready legacy-completed story");
    for (const mode of ["leading", "thousands", "all", "off"] as const) {
      const page = publicProject(legacyStory.project, mode);
      expect(page).not.toHaveProperty("cardBudgetSpentCents");
      expect(page.details?.budgetPlannedCents).toEqual(publicAmount(50_000, mode));
      expect(page.details?.budgetSpentCents).toEqual(publicAmount(120, mode));
      expect(page.details?.budgetVariance).toEqual(publicAmount(49_880, mode));
      if (mode !== "off") {
        expect(page.details?.budgetPlannedCents).not.toHaveProperty("cents");
        expect(page.details?.budgetSpentCents).not.toHaveProperty("cents");
        expect(page.details?.budgetVariance).not.toHaveProperty("cents");
        expect(JSON.stringify(page)).not.toMatch(/50000|49880/);
      }
    }

    const maskedById = new Map(
      maskedByMode.leading.projects.map((project) => [project.id, project]),
    );
    for (const id of ["card-only-manual-unlinked", "card-only-unpublished-receipt"]) {
      expect(unmaskedById.get(id)?.details?.budgetSpentCents, `${id} unmasked`).toEqual(
        publicAmount(0, "off"),
      );
      expect(maskedById.get(id)?.details?.budgetSpentCents, `${id} masked`).toEqual(
        publicAmount(0, "leading"),
      );
    }

    expect(unmaskedById.get("page-off-card-off")?.details).toEqual({
      sdgs: "SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure",
    });
    expect(unmaskedById.get("ongoing-card-off-no-sdgs")?.details).toEqual({ sdgs: "" });
    expect(unmasked.projectDocumentLinks.every(({ receipts }) => receipts[0] === "VISIBLE")).toBe(
      true,
    );
    expect(unmasked.projectDocumentLinks).toContainEqual({
      receipts: ["VISIBLE"],
      documentIds: ["DOC-1", "DOC-2"],
    });
  });

  it("never trusts raw unlinked details.budgetSpentCents in livePublicBoardRepository and rejects invalid card spend", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_ANON_KEY", "local-test-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
    const mockBoard = async (projectRows: Record<string, unknown>[]) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
          const path = new URL(String(input)).pathname.split("/rest/v1/")[1];
          expect(path).not.toBe("projects");
          if (
            ["expenses", "rpc/public_project_details", "rpc/public_funds_snapshot"].includes(path)
          ) {
            expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-server-key");
            expect(init?.redirect).toBe("error");
          }
          if (path === "academic_terms") {
            return Response.json([
              {
                id: "term",
                council_id: "fte-ssc",
                slug: "term",
                academic_year: "2026-2027",
                name: "First Semester",
                starts_on: "2026-08-01",
                ends_on: "2026-12-31",
                publication_status: "published",
                is_current: true,
              },
            ]);
          }
          if (path === "rpc/public_project_details") return Response.json(projectRows);
          if (path === "rpc/public_funds_snapshot") {
            return Response.json([
              {
                term_id: "term",
                opening_cents: null,
                inflow_cents: null,
                committed_cents: null,
                spent_override_cents: null,
                spent_note: null,
                published_spent_cents: 0,
              },
            ]);
          }
          return Response.json([]);
        }),
      );
      return livePublicBoardRepository.getPublicBoard();
    };

    const rawBoard = await mockBoard([
      {
        id: "raw-unlinked",
        council_id: "fte-ssc",
        slug: "raw-unlinked",
        name: "Raw Unlinked",
        status: "Ongoing",
        summary: "Summary",
        details_public: false,
        card_meta_public: true,
        details: {
          sdgs: [4],
          owner: "Education Committee",
          timeline: "1 Sep 2026 – 10 Dec 2026",
          budgetSpentCents: 999_999,
          cardBudgetSpentCents: 999_999,
          card_budget_spent_cents: 999_999,
        },
        card_budget_spent_cents: null,
      },
    ]);
    if (rawBoard.state !== "ready") throw new Error("Expected ready board");
    expect(publicProjectCard(rawBoard.publication.projects[0]!, "off").details).toEqual({
      sdgs: "SDG 4 · Quality Education",
      owner: "Education Committee",
      timeline: "1 Sep 2026 – 10 Dec 2026",
      budgetSpentCents: publicAmount(0, "off"),
    });

    await expect(
      mockBoard([
        {
          id: "bad-card-spend",
          council_id: "fte-ssc",
          slug: "bad-card-spend",
          name: "Bad Card Spend",
          status: "Ongoing",
          summary: "Summary",
          details_public: false,
          card_meta_public: true,
          details: { sdgs: [4] },
          card_budget_spent_cents: -5,
        },
      ]),
    ).rejects.toThrow("Invalid public amount");
  });
});
