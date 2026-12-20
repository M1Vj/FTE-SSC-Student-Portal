import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test, expect } from "@playwright/test";
import {
  isExpectedSeedRestRefusal,
  isExpectedSeedRpcRefusal,
  isExpectedSeedSqlRefusal,
  seedRunInputs,
  withSeedCleanup,
} from "../../scripts/seed-sandbox-targets.mjs";
import { testTempPath } from "../fixtures/temporary-directory";

/**
 * supabase/seed-demo.sql - the demo dataset the hosted project needs.
 *
 * Run with playwright.seed.config.ts (testDir ./tests/e2e-live has no global
 * setup, no dev server and no network dependency; it needs only the local
 * postgres container, plus a PostgREST for the REST matrix). Requires a fresh
 * database: the complete candidate migration inventory in supabase/migrations/
 * (in filename order), then supabase/seed.sql, then supabase/seed-demo.sql.
 * First verify a newly created, run-owned database and its local connections.
 * Set DOCKER_HOST and LIVE_PG_CONTAINER to the verified targets explicitly.
 * Then set FTE_SEED_DISPOSABLE=1 and use the Playwright seed config.
 *
 * Verify the suite owns its fresh database before opting in. The from-empty
 * test truncates the content tables, then checks that the seed rebuilds them.
 * Cleanup is best effort; discard the disposable database afterward.
 *
 * The idempotency gate compares a per-table CONTENT HASH, not only row counts,
 * so a seed that rewrites identical values is still caught. admin_audit_log is
 * in that snapshot because it is append-only: any extra row means a trigger
 * fired.
 */

const REPO = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");
const COUNCIL = "fte-ssc";
const CURRENT_TERM = "TERM-2026-2027-FIRST";
const anonJwt = process.env.SEED_ANON_JWT;
const restTokenState =
  anonJwt === undefined ? "absent" : anonJwt.trim() && !/\s/.test(anonJwt) ? "present" : "invalid";
const seedTargets = seedRunInputs({
  disposable: process.env.FTE_SEED_DISPOSABLE,
  dockerHost: process.env.DOCKER_HOST,
  container: process.env.LIVE_PG_CONTAINER,
  restUrl: process.env.SEED_REST_URL,
  sqlOnly: process.env.FTE_SEED_SQL_ONLY,
  restTokenState,
});

/**
 * The file under test. SEED_SQL_PATH exists so a mutation harness can point
 * this spec at a deliberately broken COPY of the seed and prove the guards
 * actually fail; the default is always the committed seed.
 */
const SEED_SQL = process.env.SEED_SQL_PATH
  ? resolve(process.env.SEED_SQL_PATH)
  : resolve(REPO, "supabase", "seed-demo.sql");

/** Rows the seed writes per table, counted from the fixtures the sandbox shows. */
const FIXTURE_COUNTS: Readonly<Record<string, number>> = Object.freeze({
  term_funds: 3,
  councils: 1,
  academic_terms: 3,
  officers: 13,
  projects: 16,
  events: 4,
  meetings: 25,
  meeting_attendance: 105,
  expenses: 22,
  finance_documents: 19,
  official_records: 33,
  reports: 16,
  messages: 3,
  event_images: 12,
  site_settings: 1,
  admin_settings: 1,
});

/**
 * Tables the seed empties for the from-empty test. councils, academic_terms
 * and site_settings are excluded on purpose: those three rows belong to
 * supabase/seed.sql, and the seed refuses to run without the site_settings row
 * rather than inventing one.
 */
const SEEDED_CONTENT_TABLES = Object.keys(FIXTURE_COUNTS).filter(
  (table) => !["councils", "academic_terms", "site_settings"].includes(table),
);

/** Rows anon may read: the published slice of the seeded content. */
const ANON_PUBLIC_COUNTS: Readonly<Record<string, number>> = Object.freeze({
  councils: 1,
  // 2, not 1: 20261004000101_terms_management.sql makes the anon policy on
  // academic_terms require publication_status = 'published', so the Midyear
  // archive is not public. The owner decision of 2026-10-04, recorded in
  // tests/seed-demo-term-decision.test.ts, keeps the Second Semester published
  // so the demo can switch between two terms.
  academic_terms: 2,
  projects: 11,
  expenses: 17,
  events: 4,
  officers: 8,
  term_funds: 2,
  finance_documents: 8,
  official_records: 10,
  reports: 6,
  site_settings: 1,
  event_images: 12,
});

/** Use explicit metadata projections where SELECT is granted per column. */
const ANON_METADATA_COLUMNS: Readonly<Record<string, string>> = {
  academic_terms: "id",
  projects: "id",
  expenses: "receipt",
  term_funds: "term_id",
};
const RESTRICTED_FINANCIAL_COLUMNS = {
  academic_terms: "opening_cents",
  projects: "details",
  expenses: "amount_cents",
  term_funds: "inflow_cents,committed_cents,spent_override_cents",
};

/** Tables no unauthenticated caller may touch at all. */
const PRIVATE_TABLES = [
  "meetings",
  "messages",
  "meeting_attendance",
  "admin_settings",
  "admin_accounts",
  "admin_secrets",
  "admin_audit_log",
] as const;

/**
 * Columns an anon PostgREST caller receives for these tables. Officers email
 * and office_hours ARE public today: 20260928000001 grants SELECT on officers
 * with no column restriction, so anon can read them. This records the fact
 * rather than asserting an aspiration, and fails loudly if the grant is
 * narrowed later, which would be a privacy IMPROVEMENT that still needs
 * telling the stakeholders about.
 */
const ANON_EXPOSED_COLUMNS: Readonly<Record<string, string[]>> = Object.freeze({
  officers: [
    "active",
    "committee",
    "council_id",
    "created_at",
    "email",
    "id",
    "name",
    "office_hours",
    "position",
    "portrait_path",
    "sort_order",
    "term_id",
  ],
});

function container(): string {
  return seedTargets.container;
}

function dockerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    NODE_ENV: process.env.NODE_ENV ?? "test",
  };
  env.DOCKER_CONFIG = process.env.DOCKER_CONFIG ?? testTempPath("fte-orc/docker-cfg");
  env.DOCKER_HOST = seedTargets.dockerHost;
  return env;
}

/** Run SQL only after the local-target guard. The operator owns freshness and isolation. */
function psql(query: string): string {
  try {
    return execFileSync(
      "docker",
      [
        "exec",
        container(),
        "psql",
        "-X",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-tA",
        "-q",
        "-c",
        query,
      ],
      { env: dockerEnv(), encoding: "utf8", stdio: "pipe", timeout: 60_000 },
    ).trim();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/ENOENT|no such file|cannot connect|connection refused|not running/i.test(message)) {
      throw new Error(`local postgres unavailable: ${message}`);
    }
    throw error;
  }
}

/** Quote a JS string as a Postgres literal. */
function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Apply a SQL file exactly as an operator would: piped into psql. */
function applySqlFile(path: string): void {
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      container(),
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      "-",
    ],
    {
      env: { ...dockerEnv(), PGPASSWORD: "postgres" },
      input: readFileSync(path, "utf8"),
      stdio: ["pipe", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 120_000,
    },
  );
}

function applySeed(): void {
  applySqlFile(SEED_SQL);
}

/** Only count the intended SQL guard, not an arbitrary process failure. */
function applySeedFails(expectedMessage: string): boolean {
  const sql = readFileSync(SEED_SQL, "utf8");
  try {
    execFileSync(
      "docker",
      [
        "exec",
        "-i",
        container(),
        "psql",
        "-X",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-v",
        "VERBOSITY=verbose",
        "-tA",
        "-q",
        "-f",
        "-",
      ],
      {
        env: dockerEnv(),
        input: sql,
        encoding: "utf8",
        timeout: 60_000,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !("status" in error) ||
      error.status !== 3 ||
      !("stderr" in error) ||
      typeof error.stderr !== "string"
    ) {
      return false;
    }
    return isExpectedSeedSqlRefusal(error.status, error.stderr, expectedMessage);
  }
  return false;
}

function tableCounts(): Record<string, number> {
  const tables = Object.keys(FIXTURE_COUNTS).sort();
  const union = tables
    .map((t) => `select ${literal(t)} as name, (select count(*) from public.${t}) as n`)
    .join(" union all ");
  return JSON.parse(psql(`select jsonb_object_agg(name, n)::text from (${union}) s;`)) as Record<
    string,
    number
  >;
}

/**
 * A per-table content hash. Row counts alone cannot tell "wrote nothing" from
 * "rewrote every row with identical values", which is exactly the regression
 * the idempotency gate exists to catch.
 */
function contentSnapshot(): Record<string, string> {
  const tables = [...Object.keys(FIXTURE_COUNTS), "admin_audit_log"].sort();
  const out = psql(
    `select jsonb_object_agg(name, h)::text from (` +
      tables
        .map(
          (t) =>
            `select ${literal(t)} as name, coalesce(md5(string_agg(row_to_json(s)::text, '|' order by row_to_json(s)::text)), 'empty') as h ` +
            `from (select * from public.${t}) s`,
        )
        .join(" union all ") +
      `) s;`,
  );
  return JSON.parse(out) as Record<string, string>;
}

/** Count rows as anon, inside one transaction so RLS applies to every statement. */
function anonCount(table: string, where = ""): number {
  return Number(
    psql(
      `begin; set local role anon; select count(*) from public.${table}${where ? ` where ${where}` : ""}; rollback;`,
    ),
  );
}

/** True when anon is refused by a privilege error rather than by an empty result. */
function anonRefused(statement: string): boolean {
  try {
    psql(`begin; set local role anon; ${statement}; rollback;`);
    return false;
  } catch (error) {
    return /permission denied|row-level security/i.test(
      error instanceof Error ? error.message : String(error),
    );
  }
}

const restBase = seedTargets.restOrigin;

async function restGet(path: string, jwt: string): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${restBase}${path}`, {
    headers: { apikey: jwt, Authorization: `Bearer ${jwt}` },
    redirect: "error",
  });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* PostgREST error bodies are JSON; a non-JSON body stays a string. */
  }
  return { status: response.status, body };
}

/** Assert a public read succeeded, with the PostgREST body in the failure message. */
function expectOk(
  response: { status: number; body: unknown },
  label: string,
): asserts response is { status: number; body: unknown[] } {
  if (response.status !== 200) {
    throw new Error(
      `${label} expected 200 but got ${response.status}: ${JSON.stringify(response.body).slice(0, 240)}. ` +
        `A 401/403 here almost always means an expired or wrongly signed SEED_ANON_JWT / SEED_SERVICE_ROLE_JWT.`,
    );
  }
  if (!Array.isArray(response.body)) {
    throw new Error(
      `${label} expected a JSON array, got ${JSON.stringify(response.body).slice(0, 240)}`,
    );
  }
}

test.beforeAll(() => {
  const sqlOnly = seedTargets.mode === "sql-only";
  if (!existsSync(SEED_SQL)) {
    if (!sqlOnly) throw new Error("Complete SEED requires the configured seed file.");
    test.skip(true, "SQL-only diagnostic: seed file is missing");
    return;
  }
  try {
    psql("select 1;");
  } catch {
    if (!sqlOnly) throw new Error("Complete SEED requires a reachable disposable PostgreSQL.");
    test.skip(true, "SQL-only diagnostic: disposable PostgreSQL is unavailable");
  }
});

test.describe.serial("seed-demo", () => {
  test("the seed targets exactly the council the fixtures use", () => {
    expect(psql(`select id from public.councils;`)).toBe(COUNCIL);
  });

  test("applying the seed a second time changes no row and no value", () => {
    const before = contentSnapshot();
    applySeed();
    const after = contentSnapshot();
    const changed = Object.keys(before).filter((t) => before[t] !== after[t]);
    expect(changed, `tables changed on re-apply: ${changed.join(", ")}`).toEqual([]);
    // Named separately because it is the specific regression a naive
    // on-conflict-do-update seed would introduce.
    expect(before["admin_audit_log"], "a re-apply must not add an audit row").toBe(
      after["admin_audit_log"],
    );
  });

  test("every table holds exactly the fixture row count", () => {
    const counts = tableCounts();
    for (const [table, expected] of Object.entries(FIXTURE_COUNTS)) {
      expect(counts[table], `${table} row count`).toBe(expected);
    }
  });

  test("the seed is current: one current term, fixture opening balance", () => {
    expect(Number(psql(`select count(*) from public.academic_terms where is_current;`))).toBe(1);
    expect(
      Number(
        psql(
          `select count(*) from public.academic_terms where is_current and id = ${literal(CURRENT_TERM)};`,
        ),
      ),
    ).toBe(1);
    expect(Number(psql(`select opening_cents from public.academic_terms where is_current;`))).toBe(
      12_000_000,
    );
    expect(
      Number(
        psql(
          `select count(*) from public.academic_terms where publication_status not in ('published','archived');`,
        ),
      ),
    ).toBe(0);
  });

  test("anon reads every published entity", () => {
    for (const [table, expected] of Object.entries(ANON_PUBLIC_COUNTS)) {
      expect(anonCount(table), `anon rows in ${table}`).toBe(expected);
    }
    // Every admin-side state the demo queues need actually exists, so "anon
    // cannot see the draft" is a filter rather than an empty table.
    expect(
      Number(psql(`select count(*) from public.official_records where status = 'Draft';`)),
    ).toBe(1);
    expect(
      Number(psql(`select count(*) from public.finance_documents where status = 'Archived';`)),
    ).toBe(11);
    expect(Number(psql(`select count(*) from public.expenses where status <> 'Published';`))).toBe(
      0,
    );
    expect(Number(psql(`select count(*) from public.projects where published is not true;`))).toBe(
      0,
    );
    expect(Number(psql(`select count(*) from public.officers where active is not true;`))).toBe(0);
  });

  test("anon cannot read the private tables", () => {
    for (const table of PRIVATE_TABLES) {
      // has_table_privilege first: three of these tables are empty, so a bare
      // count probe would pass even with the grant in place.
      expect(
        Number(
          psql(
            `select case when has_table_privilege('anon', ${literal(`public.${table}`)}, 'SELECT') then 1 else 0 end;`,
          ),
        ),
        `anon SELECT grant on ${table}`,
      ).toBe(0);
      expect(anonRefused(`select count(*) from public.${table}`), `anon read of ${table}`).toBe(
        true,
      );
    }
  });

  test("anon cannot read a single draft, archived or unpublished row", () => {
    expect(anonCount("official_records", "status <> 'Published'")).toBe(0);
    expect(anonCount("finance_documents", "status <> 'Published'")).toBe(0);
    expect(anonCount("expenses", "status <> 'Published'")).toBe(0);
    expect(anonCount("projects", "published is not true")).toBe(0);
  });

  test("the seed carries no real personal data", () => {
    // Every address the seed writes must sit on the reserved .example domain.
    // A positive check (every row ends in .example) is stronger than a block
    // list of real TLDs, which would pass on an address at an unlisted one.
    expect(
      Number(
        psql(`select count(*) from public.officers where email <> '' and email !~ '\\.example$';`),
      ),
    ).toBe(0);
    expect(
      Number(psql(`select count(*) from public.messages where message ~ '@' or sender ~ '@';`)),
    ).toBe(0);
    expect(
      Number(
        psql(
          `select count(*) from (select jsonb_array_elements_text(details -> 'documents') as d from public.projects) s
             where d ~ '@[A-Za-z0-9.-]+';`,
        ),
      ),
    ).toBe(0);
    expect(
      Number(
        psql(
          `select count(*) from (select cast(details as text) as j from public.projects) s
             where j ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}'
               and j !~ '@[A-Za-z0-9.-]*\\.example';`,
        ),
      ),
    ).toBe(0);
    expect(
      Number(
        psql(
          `select count(*) from public.site_settings where cast(sections as text) ~ '@[A-Za-z0-9.-]+\\.(com|net|org|ph)';`,
        ),
      ),
    ).toBe(0);
  });

  test("every seeded document path and event cover is a real asset in public/", () => {
    const documentTables = ["official_records", "reports", "finance_documents", "expenses"];
    for (const table of documentTables) {
      const bad = psql(
        `select coalesce(string_agg(file_path, ' '), '') from public.${table} where file_path is not null and file_path !~ '^/documents/[A-Za-z0-9._-]+\\.pdf$';`,
      );
      expect(bad, `${table} paths failing the app validator`).toBe("");
      const paths = psql(
        `select coalesce(string_agg(file_path, ' '), '') from public.${table} where file_path is not null;`,
      );
      for (const path of paths.split(" ").filter(Boolean)) {
        expect(existsSync(join(REPO, "public", path)), `${table} asset ${path}`).toBe(true);
      }
    }
    const covers = psql(`select coalesce(string_agg(cover, ' '), '') from public.events;`);
    for (const cover of covers.split(" ").filter(Boolean)) {
      expect(cover.startsWith("/images/"), `event cover ${cover} prefix`).toBe(true);
      expect(cover.includes(".."), `event cover ${cover} traversal`).toBe(false);
      expect(existsSync(join(REPO, "public", cover)), `event cover asset ${cover}`).toBe(true);
    }
    // details.photos is a caption list, not a path list: the fixtures hold
    // labels such as "Cart assembly" and the app renders them as alt text. What
    // must hold is that every entry is a non-empty string (ProjectDetails.photos
    // is string[]) and that none is blank.
    const photoCaptions = psql(
      `select coalesce(string_agg(photo, '|'), '') from (select jsonb_array_elements_text(details -> 'photos') as photo from public.projects) s;`,
    );
    expect(photoCaptions.length, "the seed has no project photo captions at all").toBeGreaterThan(
      0,
    );
    for (const caption of photoCaptions.split("|").filter((value) => value.length > 0)) {
      expect(caption.trim(), "blank project photo caption").not.toBe("");
    }
    expect(
      Number(
        psql(
          `select count(*) from public.projects where details -> 'photos' is not null and jsonb_typeof(details -> 'photos') <> 'array';`,
        ),
      ),
      "details.photos must be a json array",
    ).toBe(0);
  });

  test("anon PostgREST receives exactly the documented column set", async () => {
    test.skip(
      seedTargets.mode === "sql-only",
      "Explicit SQL-only diagnostic; not complete SEED acceptance",
    );
    for (const [table, expected] of Object.entries(ANON_EXPOSED_COLUMNS)) {
      const response = await restGet(`/${table}?select=*&limit=1`, anonJwt as string);
      expectOk(response, `REST ${table}`);
      const rows = response.body as Record<string, unknown>[];
      expect(Object.keys(rows[0] ?? {}).sort(), `anon columns of ${table}`).toEqual(
        [...expected].sort(),
      );
    }
  });

  test("anon REST reads the published board and refuses the private inbox", async () => {
    test.skip(
      seedTargets.mode === "sql-only",
      "Explicit SQL-only diagnostic; not complete SEED acceptance",
    );
    const jwt = anonJwt as string;
    const head = await restGet("/projects?select=id&limit=1", jwt);
    expectOk(head, "REST projects");
    expect(head.body.length).toBe(1);

    for (const [table, expected] of Object.entries(ANON_PUBLIC_COUNTS)) {
      const response = await restGet(
        `/${table}?select=${ANON_METADATA_COLUMNS[table] ?? "*"}&limit=1000`,
        jwt,
      );
      expectOk(response, `REST ${table}`);
      expect(response.body.length, `REST ${table} rows`).toBe(expected);
    }

    for (const table of PRIVATE_TABLES) {
      const { status, body } = await restGet(`/${table}?select=*&limit=1`, jwt);
      // A privilege refusal or schema-hidden table is acceptable. A broken
      // token, invalid route, or successful empty result is not a refusal.
      expect(
        isExpectedSeedRestRefusal(status, body),
        `REST anon read of ${table} must return a documented refusal`,
      ).toBe(true);
    }
  });
  test("anon REST refuses raw financial columns and project financial RPC", async () => {
    test.skip(
      seedTargets.mode === "sql-only",
      "Explicit SQL-only diagnostic; not complete SEED acceptance",
    );
    for (const [table, columns] of Object.entries(RESTRICTED_FINANCIAL_COLUMNS)) {
      for (const column of columns.split(",")) {
        const { status, body } = await restGet(
          `/${table}?select=${column}&limit=1`,
          anonJwt as string,
        );
        expect([401, 403], `REST anon read of ${table}.${column}`).toContain(status);
        expect(body).toMatchObject({ code: "42501" });
      }
    }
    const serviceJwt = process.env.SEED_SERVICE_ROLE_JWT;
    expect(
      typeof serviceJwt === "string" && serviceJwt.trim().length > 0 && !/\s/.test(serviceJwt),
      "Complete SEED requires SEED_SERVICE_ROLE_JWT to verify service_role access to rpc/public_project_details",
    ).toBe(true);

    const expectedCurrentTermProjects = Number(
      psql(
        `select count(*) from public.projects where term_id = ${literal(CURRENT_TERM)} and published;`,
      ),
    );
    expect(expectedCurrentTermProjects).toBeGreaterThan(0);

    // Positive control: prove rpc/public_project_details exists, is exposed by
    // PostgREST, and succeeds for service_role with the expected rows.
    const serviceRpc = await restGet(
      `/rpc/public_project_details?p_term_key=${encodeURIComponent(CURRENT_TERM)}`,
      serviceJwt as string,
    );
    expectOk(serviceRpc, "REST service_role rpc/public_project_details");
    expect(serviceRpc.body.length, "REST service_role rpc/public_project_details row count").toBe(
      expectedCurrentTermProjects,
    );

    // Negative control: anon must receive structured PostgreSQL 42501
    // permission-denial evidence (rejecting 404/PGRST202 missing-RPC and
    // 401/PGRST301 bad-auth responses).
    const rpc = await restGet(
      `/rpc/public_project_details?p_term_key=${encodeURIComponent(CURRENT_TERM)}`,
      anonJwt as string,
    );
    expect(
      isExpectedSeedRpcRefusal(rpc.status, rpc.body),
      `REST anon read of rpc/public_project_details must return structured PostgreSQL 42501 refusal, got HTTP ${rpc.status}: ${JSON.stringify(rpc.body).slice(0, 240)}`,
    ).toBe(true);
  });
  test("the seed refuses a target it does not own", () => {
    function checkFixture() {
      // Two loud guards, and each is proved to bite by breaking its own
      // precondition and reading the raised error, then restoring the state.
      // psql() throws when a statement fails, so an empty result proves the
      // delete succeeded; applySeedFails() checks the specific guard error.
      const withoutSettings = psql(
        `delete from public.site_settings where council_id = 'fte-ssc';`,
      );
      expect(withoutSettings).toBe("");
      expect(
        applySeedFails("seed-demo.sql expects the site_settings row from supabase/seed.sql"),
        "the seed must refuse to run with no site_settings row",
      ).toBe(true);
      applySqlFile(resolve(REPO, "supabase", "seed.sql"));
      expect(
        Number(psql(`select count(*) from public.site_settings;`)),
        "the precondition row is restored",
      ).toBe(1);

      expect(
        psql(
          `insert into public.projects (id, term_id, council_id, slug, name, status, summary, details, published)
             values ('ZZ-FOREIGN-1', 'TERM-2026-2027-FIRST', 'fte-ssc', 'zz-foreign-1', 'Foreign project',
                     'Proposed', 'A row the demo does not own', '{}'::jsonb, false);`,
        ),
      ).toBe("");
      expect(
        applySeedFails(
          "seed-demo.sql refuses to seed over existing content: 1 project row(s) and 0 term row(s) are not part of the demo dataset.",
        ),
        "the seed must refuse to seed over a project outside the demo fixture",
      ).toBe(true);
      psql(`delete from public.projects where id = 'ZZ-FOREIGN-1';`);
      applySeed();
      expect(
        Number(psql(`select count(*) from public.projects;`)),
        "the foreign row is gone and the board is whole again",
      ).toBe(FIXTURE_COUNTS.projects);
    }

    function cleanupFixture() {
      // Attempt to restore the disposable fixture on exit.
      applySqlFile(resolve(REPO, "supabase", "seed.sql"));
      psql(`delete from public.projects where id = 'ZZ-FOREIGN-1';`);
      applySeed();
    }

    withSeedCleanup(checkFixture, cleanupFixture);
  });

  test("the seed builds the board from an empty database", () => {
    // The state the seed is supposed to produce, proved from nothing: every
    // other test in this file reads a database a human may have prepared, so
    // only this one can fail when the seed itself stops writing rows.
    //
    // This test truncates, so it is deliberately the LAST one in the file. Run
    // earlier it would rebuild the board underneath the tests after it and
    // silently undo any data mutation a fault-injection harness had applied.
    function checkFixture() {
      psql(
        `truncate ${SEEDED_CONTENT_TABLES.map((t) => `public.${t}`).join(", ")} restart identity cascade;`,
      );
      const empty = tableCounts();
      for (const table of SEEDED_CONTENT_TABLES) {
        expect(empty[table], `${table} after truncate`).toBe(0);
      }
      applySeed();
      const seeded = tableCounts();
      for (const [table, expected] of Object.entries(FIXTURE_COUNTS)) {
        expect(seeded[table], `${table} rebuilt from empty`).toBe(expected);
      }
    }

    withSeedCleanup(checkFixture, applySeed);
  });
});
