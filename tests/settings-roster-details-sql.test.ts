import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = (name: string) =>
  readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
const previous = "20261223010000_roster_term_profiles.sql";
const migration = "20261223020000_settings_roster_details.sql";
const signature = "public.admin_read_settings_roster(text, integer)";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;
const previousReader = () => {
  const text = sql(previous);
  return text.slice(text.indexOf("create or replace function public.admin_read_settings_roster("));
};

it("only replaces the roster read, with a short lock wait and unchanged security", () => {
  const text = sql(migration);
  expect(text).toMatch(/begin;[\s\S]*set local lock_timeout='5s';[\s\S]*commit;\s*$/);
  expect(text.match(/create or replace function/g)).toHaveLength(1);
  expect(text).not.toMatch(/\b(drop|alter|insert|update|delete|truncate)\s/i);
  expect(text).toMatch(/language sql stable security definer set search_path = ''/);
  expect(text).toContain(
    `revoke all on function ${signature} from public,anon,authenticated,service_role;`,
  );
  expect(text).toContain(`grant execute on function ${signature} to service_role;`);
});

it.skipIf(!pgliteModule)(
  "adds program and year for present, absent and archived profiles without changing access",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.clearance_roster_identities(student_id text primary key, display_name text not null);
      create table public.clearance_roster_memberships(
        term_id text not null, student_id text references public.clearance_roster_identities,
        created_at timestamptz not null, primary key(term_id, student_id)
      );
      create table public.clearance_roster_term_profiles(
        term_id text not null, student_id text not null, profile jsonb not null,
        updated_at timestamptz not null, primary key(term_id, student_id)
      );
      insert into public.clearance_roster_identities values
        ('19-00412', 'No Profile'), ('23-1-90001', 'Old Name'),
        ('23-1-90002', 'Archived Student'), ('23-1-90003', 'Blank Details');
      insert into public.clearance_roster_memberships
        select 'term', student_id, '2026-12-01' from public.clearance_roster_identities;
      insert into public.clearance_roster_memberships values ('other', '23-1-90001', '2026-12-01');
      insert into public.clearance_roster_term_profiles values
        ('term', '23-1-90001', '{"name":"New Name","program":"BSIT","year":"2","archived":false}', '2026-12-05'),
        ('term', '23-1-90002', '{"name":"Archived Student","program":"BSEd","year":"4","archived":true}', '2026-12-06'),
        ('term', '23-1-90003', '{"name":"Blank Details","program":"","year":"","archived":false}', '2026-12-04');
      begin;
      ${previousReader()}
    `);
      const oid = async () =>
        (await db.query("select $1::regprocedure::oid as oid", [signature])).rows[0].oid;
      const read = async (term: string, limit: number) =>
        (
          await db.query("select public.admin_read_settings_roster($1, $2) as result", [
            term,
            limit,
          ])
        ).rows[0].result;
      const before = { oid: await oid(), roster: await read("term", 10) };

      await db.exec(sql(migration));
      await db.exec(sql(migration));

      expect(await oid()).toBe(before.oid);
      const after = await read("term", 10);
      expect(after.rows).toEqual([
        { studentId: "19-00412", name: "No Profile", program: "", year: "" },
        { studentId: "23-1-90001", name: "New Name", program: "BSIT", year: "2" },
        { studentId: "23-1-90003", name: "Blank Details", program: "", year: "" },
      ]);
      // What the running app reads is identical.
      expect({
        ...after,
        rows: after.rows.map(({ studentId, name }: Record<string, string>) => ({
          studentId,
          name,
        })),
      }).toEqual(before.roster);
      expect(after.count).toBe(3);
      expect((await read("other", 10)).rows).toEqual([
        { studentId: "23-1-90001", name: "Old Name", program: "", year: "" },
      ]);
      expect((await read("term", 1)).rows).toHaveLength(1);
      expect(await read("term", 0)).toMatchObject({ count: 3, rows: [] });
      expect(await read("empty", 10)).toEqual({ count: 0, rows: [], updatedAt: null });

      const { rows: definition } = await db.query(
        "select prosecdef, provolatile::text, proconfig from pg_proc where oid = $1::regprocedure",
        [signature],
      );
      expect(definition).toEqual([
        { prosecdef: true, provolatile: "s", proconfig: ['search_path=""'] },
      ]);
      for (const role of ["public", "anon", "authenticated", "service_role"]) {
        const { rows } = await db.query(
          "select has_function_privilege($1, $2, 'EXECUTE') as allowed",
          [role, signature],
        );
        expect(rows, role).toEqual([{ allowed: role === "service_role" }]);
      }
      await db.exec("set role authenticated");
      await expect(read("term", 1)).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role; set role service_role");
      expect((await read("term", 10)).rows).toHaveLength(3);
      await expect(
        db.query("select profile from public.clearance_roster_term_profiles"),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.close();
    }
  },
  30_000,
);
