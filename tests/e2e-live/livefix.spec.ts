import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { testTempPath } from "../fixtures/temporary-directory";

const root = resolve(".");
const current = "TERM-2026-2027-FIRST";
const archived = "TERM-2025-2026-MIDYEAR";
const db = process.env.LIVE_PG_CONTAINER;
const rest = process.env.SEED_REST_URL;
const anon = process.env.SEED_ANON_JWT;
function sql(input: string): string {
  if (db !== "fte-LIVEFIX-db")
    throw new Error("This spec requires the disposable LIVEFIX database");
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      db,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-tA",
      "-q",
      "-f",
      "-",
    ],
    {
      input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 60_000,
      env: {
        ...process.env,
        DOCKER_CONFIG: testTempPath("fte-orc/docker-cfg"),
        DOCKER_HOST:
          process.env.DOCKER_HOST ?? `unix://${join(homedir(), ".colima/fte-ssc/docker.sock")}`,
      },
    },
  ).trim();
}
function apply(path: string) {
  sql(readFileSync(path, "utf8"));
}
function asAnon(statement: string) {
  return sql(`begin; set local role anon; ${statement}; rollback;`);
}
async function api(path: string, method = "GET", body?: unknown) {
  if (!rest || !anon || !["127.0.0.1", "localhost"].includes(new URL(rest).hostname))
    throw new Error("Local-only anon REST configuration required");
  const response = await fetch(`${rest}${path}`, {
    method,
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
test.describe.serial("LIVEFIX local live acceptance", () => {
  test("OLD seed is repaired, while custom admin copy survives seed-demo rerun", () => {
    const legacySeed = `update public.site_settings set
      board_title = 'FTE-SSC Transparency Board — Local Seed',
      current_term = 'First Semester · Local Seed',
      tagline = 'Open books. Verified spending.',
      footer_quote = 'Seed footer: transparency creates trust.',
      announcement_title = 'Seed announcement',
      announcement_body = 'Seeded while the local stack is up.'
      where council_id = 'fte-ssc';`;
    try {
      sql(legacySeed);
      expect(sql("select board_title from public.site_settings")).toContain("Local Seed");
      apply("supabase/seed-demo.sql");
      apply("supabase/assert-seed-demo.sql");
      expect(
        sql(
          "select board_title || '|' || current_term || '|' || tagline || '|' || footer_quote from public.site_settings",
        ),
      ).toBe(
        "FTE SSC Student Portal|First Semester|Student Portal|Transparency Creates Trust. Accountability Builds Leadership.",
      );
      sql(
        "update public.site_settings set tagline='Council custom tagline', footer_statement_line1='Council custom footer line';",
      );
      apply("supabase/seed-demo.sql");
      expect(sql("select tagline from public.site_settings")).toBe("Council custom tagline");
      expect(sql("select footer_statement_line1 from public.site_settings")).toBe(
        "Council custom footer line",
      );
    } finally {
      sql("update public.site_settings set footer_statement_line1='Transparency creates';");
      apply("supabase/seed.sql");
      apply("supabase/seed-demo.sql");
    }
  });
  test("published ledger is readable, authenticated/anon writes are refused, archived/draft rows hidden", async () => {
    const result = await api(
      `/term_funds?term_id=eq.${current}&select=inflow_cents,committed_cents`,
    );
    expect(result.status).toBe(200);
    expect(result.body).toEqual([{ inflow_cents: 1500000, committed_cents: 1550000 }]);
    expect(asAnon(`select count(*) from public.term_funds where term_id='${archived}'`)).toBe("0");
    expect(
      sql(
        `begin; update public.academic_terms set publication_status='draft' where id='${archived}'; set local role anon; select count(*) from public.term_funds where term_id='${archived}'; rollback;`,
      ),
    ).toBe("0");
    for (const role of ["anon", "authenticated"]) {
      expect(() =>
        sql(
          `begin; set local role ${role}; insert into public.term_funds(term_id) values ('${current}') on conflict(term_id) do update set inflow_cents=0; rollback;`,
        ),
      ).toThrow(/permission denied/);
    }
    expect(
      (await api(`/term_funds?term_id=eq.${current}`, "PATCH", { inflow_cents: 0 })).status,
    ).not.toBe(200);
  });
  test("portraits are public existing assets; invalid site paths fail the check", async () => {
    const result = await api(
      `/officers?term_id=eq.${current}&select=id,portrait_path&order=id.asc`,
    );
    expect(result.status).toBe(200);
    expect(result.body).toEqual(
      [1, 2, 3, 4].map((n) => ({
        id: String.fromCharCode(64 + n),
        portrait_path: `/images/officers/officer-${n}.webp`,
      })),
    );
    for (let n = 1; n <= 4; n++)
      expect(existsSync(resolve(root, `public/images/officers/officer-${n}.webp`))).toBe(true);
    for (const path of [
      "https://example.com/image.webp",
      "//images/a.webp",
      "/mock/officers/officer-1.webp",
      "/images/../secrets.webp",
    ]) {
      expect(() =>
        sql(
          `begin; update public.officers set portrait_path='${path}' where term_id='${current}' and id='A'; rollback;`,
        ),
      ).toThrow(/officers_portrait_path_check/);
    }
  });
  test("anon RPC returns counts only for published terms and never raw dated records", async () => {
    const result = await api(`/rpc/public_officer_attendance?p_term_key=${current}`);
    expect(result.status).toBe(200);
    expect(
      (await api("/rpc/public_officer_attendance?p_term_id=00000000-0000-0000-0000-000000000000"))
        .body,
    ).toEqual([]);
    expect(
      sql(`begin;
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status)
      values ('00000000-0000-0000-0000-000000000001','fte-ssc','livefix-uuid-probe','2024-2025','First Semester','2024-08-01','2024-12-31','published');
      insert into public.officers(id,council_id,term_id,name,active)
      values ('UUID-probe','fte-ssc','00000000-0000-0000-0000-000000000001','UUID probe',true);
      insert into public.meetings(id,council_id,term_id,meeting_date)
      values ('UUID-probe-meeting','fte-ssc','00000000-0000-0000-0000-000000000001','2024-08-01');
      insert into public.meeting_attendance(meeting_id,term_id,officer_id,status)
      values ('UUID-probe-meeting','00000000-0000-0000-0000-000000000001','UUID-probe','Present');
      set local role anon;
      select officer_id||'|'||held_count||'|'||attended_count from public.public_officer_attendance(p_term_id=>'00000000-0000-0000-0000-000000000001'::uuid);
      rollback;`),
    ).toBe("UUID-probe|1|1");
    expect(result.body).toHaveLength(4);
    for (const row of result.body) {
      expect(Object.keys(row).sort()).toEqual(["attended_count", "held_count", "officer_id"]);
      const expected = sql(
        `select count(m.id)||'|'||count(a.meeting_id) filter (where a.status in ('Present','Late')) from public.meetings m left join public.meeting_attendance a on a.meeting_id=m.id and a.term_id=m.term_id and a.officer_id='${row.officer_id}' where m.term_id='${current}' and m.meeting_date < (now() at time zone 'Asia/Manila')::date`,
      );
      expect(`${row.held_count}|${row.attended_count}`).toBe(expected);
    }
    expect((await api(`/rpc/public_officer_attendance?p_term_key=${archived}`)).body).toEqual([]);
    expect(
      sql(
        `begin; update public.academic_terms set publication_status='draft' where id='${archived}'; set local role anon; select count(*) from public.public_officer_attendance('${archived}'); rollback;`,
      ),
    ).toBe("0");
    for (const table of ["meetings", "meeting_attendance"]) {
      expect(() => asAnon(`select * from public.${table}`)).toThrow(/permission denied/);
      expect([401, 403, 404]).toContain((await api(`/${table}?select=*`)).status);
    }
  });
  test("Today and Upcoming meetings never increase the held aggregate", () => {
    const counts = sql(
      `select held_count||'|'||attended_count from public.public_officer_attendance('${current}') where officer_id='A'`,
    );
    const after = sql(`begin;
      insert into public.meetings(id,council_id,term_id,meeting_date) values
      ('LIVEFIX-today','fte-ssc','${current}',(now() at time zone 'Asia/Manila')::date),
      ('LIVEFIX-future','fte-ssc','${current}',(now() at time zone 'Asia/Manila')::date+1);
      insert into public.meeting_attendance(meeting_id,term_id,officer_id,status) values
      ('LIVEFIX-today','${current}','A','Present'),('LIVEFIX-future','${current}','A','Present');
      set local role anon; select held_count||'|'||attended_count from public.public_officer_attendance('${current}') where officer_id='A'; rollback;`);
    expect(after).toBe(counts);
  });
  test("missing ledger renders Unavailable without inventing balances", async ({ page }) => {
    const original = sql(
      `select row_to_json(f) from public.term_funds f where term_id='${current}'`,
    );
    try {
      sql(`delete from public.term_funds where term_id='${current}'`);
      await page.goto("http://localhost:3011/");
      await expect(page.locator("#funds")).toContainText("Unavailable");
      await expect(page.locator("#funds")).not.toContainText("8,235.20");
    } finally {
      sql(
        `insert into public.term_funds select * from json_populate_record(null::public.term_funds, '${original.replaceAll("'", "''")}');`,
      );
    }
  });
  test("newly published DB-only project slug renders 200 and hidden fixture slug renders 404", async ({
    request,
  }) => {
    try {
      sql(`insert into public.projects(id,term_id,council_id,slug,name,status,published,details_public,details)
        select 'LIVEFIX-added-project',term_id,council_id,'livefix-added-project','Live DB-only project','Completed',true,true,details from public.projects where id='PROJ-2026-001'`);
      expect((await request.get("/projects/livefix-added-project")).status()).toBe(200);
      expect((await request.get("/projects/community-teaching-clinic")).status()).toBe(404);
    } finally {
      sql("delete from public.projects where id='LIVEFIX-added-project'");
    }
  });
  test("production build returns real 404s, known 200s and DB-only public sitemap", async ({
    request,
  }) => {
    for (const path of ["/projects/livefix-unknown", "/events/livefix-unknown"]) {
      expect((await request.get(path)).status(), path).toBe(404);
      expect((await request.head(path)).status(), path).toBe(404);
    }
    for (const path of ["/projects/project-basa", "/events/future-teachers-learning-day"])
      expect((await request.get(path)).status(), path).toBe(200);
    const xml = await (await request.get("/sitemap.xml")).text();
    expect(xml).toContain("/projects/project-basa?term=ay-2026-2027-first-semester");
    expect(xml).toContain(
      "/events/practice-teaching-reflections?term=ay-2025-2026-second-semester",
    );
    expect(xml).not.toMatch(/ay-2025-2026-midyear|community-teaching-clinic/);
    const listed = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)]
      .map((match) => {
        const url = new URL(match[1].replaceAll("&amp;", "&"));
        return url.pathname + url.search;
      })
      .filter((path) => /^\/(projects|events)\//.test(path))
      .sort();
    const expected = sql(`select route from (
      select '/projects/'||p.slug||'?term='||t.slug route from public.projects p join public.academic_terms t on t.id=p.term_id
      where t.publication_status='published' and p.published and coalesce(p.details_public,p.status='Completed')
      union all
      select '/events/'||e.slug||'?term='||t.slug from public.events e join public.academic_terms t on t.id=e.term_id
      where t.publication_status='published' and e.published
    ) x order by route`).split("\n");
    expect(listed).toEqual(expected);
    for (const path of ["/terms", "/privacy"])
      expect(await (await request.get(path)).text()).not.toContain("this local server");
  });
  test("live aggregate profile displays counts and cannot open a dated meeting log", async ({
    page,
  }) => {
    const expected = sql(
      `select attended_count||'|'||held_count from public.public_officer_attendance('${current}') where officer_id='A'`,
    )
      .split("|")
      .map(Number);
    await page.goto("http://localhost:3011/");
    await page.locator("#officers").scrollIntoViewIfNeeded();
    await page.locator("[data-officer-id='A'] .officer-name-link").click();
    const profile = page.locator("#profileDialog");
    await expect(profile).toBeVisible();
    await expect(profile.locator("#dialogAttendanceCount")).toHaveText(
      `${expected[0]} / ${expected[1]} meetings`,
    );
    await expect(profile.locator("#dialogAttendance")).toHaveText(
      `${Math.round((expected[0] / expected[1]) * 100)}%`,
    );
    await expect(profile.locator("#dialogMetricToggle")).toBeDisabled();
    await expect(profile.locator("#attendancePanel")).toBeHidden();
    await expect(profile.locator("#attendanceList > *")).toHaveCount(0);
    await expect(profile.locator("#attendanceSummary > *")).toHaveCount(0);
    await profile.screenshot({
      path: resolve(root, "tmp/admin-loop/shots-LIVEFIX/aggregate-profile.png"),
    });
  });
  test("local live home renders real copy, finance, portraits and aggregate attendance at both widths/themes", async ({
    browser,
  }) => {
    const shots = resolve(root, "tmp/admin-loop/shots-LIVEFIX");
    mkdirSync(shots, { recursive: true });
    for (const width of [1440, 390])
      for (const theme of ["light", "dark"] as const) {
        const context = await browser.newContext({
          viewport: { width, height: 1000 },
          colorScheme: theme,
          reducedMotion: "reduce",
        });
        try {
          const page = await context.newPage();
          const response = await page.goto("http://localhost:3011/");
          expect(response?.status()).toBe(200);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
          await expect(page.locator("#funds")).toHaveCount(1);
          await expect(page.locator("#officers")).toHaveCount(1);
          await expect(page.locator(".public-footer")).toContainText("Transparency creates");
          await expect(page.locator(".public-footer")).toContainText("Accountability builds");
          await expect(page.locator("#funds")).toContainText("8,235.20");
          await expect(page.locator("#funds")).toContainText("135,000.00");
          await expect(page.locator("#funds")).toContainText("15,500.00");
          await expect(page.locator("#officers img[src*='officer-1']")).toBeVisible();
          await expect.soft(page.locator("#officers")).toContainText("100%");
          for (const selector of ["#funds", "#officers", ".public-footer"]) {
            await page.locator(selector).scrollIntoViewIfNeeded();
            await expect(page.locator(selector)).toBeVisible();
            await page.locator(selector).screenshot({
              path: resolve(shots, `${width}-${theme}-${selector.replace(/[#.]/g, "")}.png`),
            });
          }
          await page.screenshot({
            path: resolve(shots, `${width}-${theme}-home.png`),
            fullPage: true,
          });
          for (const personId of ["A", "B"]) {
            const [attended, held] = sql(
              `select attended_count||'|'||held_count from public.public_officer_attendance('${current}') where officer_id='${personId}'`,
            )
              .split("|")
              .map(Number);
            const card = page.locator(`[data-officer-id='${personId}']`);
            if (personId === "B")
              await page.getByRole("button", { name: "Next officer", exact: true }).click();
            await expect(card).toHaveClass(/is-active/);
            await expect(card.locator(".attendance-label")).toHaveText(
              `Attendance · ${attended} / ${held}`,
            );
            await expect(card.locator(".attendance-row strong")).toHaveText(
              `${Math.round((attended / held) * 100)}%`,
            );
            await card.locator(".officer-name-link").click();
            const profile = page.locator("#profileDialog");
            await expect(profile).toBeVisible();
            await expect(profile.locator("#dialogAttendanceCount")).toHaveText(
              `${attended} / ${held} meetings`,
            );
            await expect(profile.locator("#dialogAttendance")).toHaveText(
              `${Math.round((attended / held) * 100)}%`,
            );
            const toggle = profile.locator("#dialogMetricToggle");
            await expect(toggle).toBeDisabled();
            await expect(toggle).toHaveAccessibleName(/Attendance rate Published totals only/);
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await toggle.evaluate((element) =>
              element.dispatchEvent(new MouseEvent("click", { bubbles: true })),
            );
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await expect(profile.locator("#attendancePanel")).toBeHidden();
            await expect(profile.locator("#attendanceList > *")).toHaveCount(0);
            await expect(profile.locator("#attendanceSummary > *")).toHaveCount(0);
            await profile.screenshot({
              path: resolve(shots, `${width}-${theme}-aggregate-profile-${personId}.png`),
            });
            await profile.locator("#dialogClose").click();
          }
          expect(await page.locator("body").innerText()).not.toMatch(
            /Local Seed|Seed footer|Seed announcement|Seeded while/,
          );
          expect(await page.title()).not.toMatch(/Seed|Local/);
          await expect
            .poll(() =>
              page
                .locator("#officers img[src*='officer-1']")
                .evaluate(
                  (image) =>
                    (image as HTMLImageElement).complete &&
                    (image as HTMLImageElement).naturalWidth > 0,
                ),
            )
            .toBe(true);
        } finally {
          await context.close();
        }
      }
  });
});
