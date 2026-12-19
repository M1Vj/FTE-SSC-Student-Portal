import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = () =>
  readFileSync(
    new URL("../supabase/migrations/20261130000801_settings_roster_read.sql", import.meta.url),
    "utf8",
  );
const signature = "public.admin_read_settings_roster(text, integer)";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

it("uses a read-only definer with a fixed search path and service-role-only execution", () => {
  const migration = sql();
  expect(migration).toMatch(/create or replace function/i);
  expect(migration).toMatch(/stable\s+security definer\s+set search_path = ''/i);
  expect(migration).toContain(`revoke all on function ${signature}`);
  expect(migration).toContain(`grant execute on function ${signature} to service_role;`);
});

it.skipIf(!pgliteModule)(
  "returns only the chosen term, ordered rows, and an uncapped number",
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
      alter table public.clearance_roster_identities enable row level security;
      alter table public.clearance_roster_memberships enable row level security;
      insert into public.clearance_roster_identities
        select 'S-' || lpad(n::text, 4, '0'), 'Student ' || n from generate_series(3003, 1, -1) n;
      insert into public.clearance_roster_memberships
        select case when student_id = 'S-3003' then 'other' else 'configured' end, student_id,
               case when student_id = 'S-3002' then '2026-11-30' else '2026-11-27' end::timestamptz
        from public.clearance_roster_identities;
    `);
      await db.exec(sql());
      await db.exec(sql());
      for (const role of ["anon", "authenticated", "service_role"]) {
        const { rows } = await db.query(
          "select has_function_privilege($1, $2, 'EXECUTE') as allowed",
          [role, signature],
        );
        expect(rows).toEqual([{ allowed: role === "service_role" }]);
        await db.exec(`set role ${role}`);
        if (role !== "service_role") {
          await expect(
            db.query("select public.admin_read_settings_roster('configured', 2)"),
          ).rejects.toMatchObject({ code: "42501" });
        }
        await db.exec("reset role");
      }
      await db.exec("set role service_role");
      const read = async (term: string, limit: number | null) =>
        (
          await db.query("select public.admin_read_settings_roster($1, $2) as result", [
            term,
            limit,
          ])
        ).rows[0].result as { count: number; updatedAt: string | null; rows: unknown[] };
      const data = await read("configured", 9999);
      expect(data.count).toBe(3002);
      expect(data.rows).toHaveLength(3000);
      expect(data.rows[0]).toEqual({ studentId: "S-0001", name: "Student 1" });
      expect(data.rows.at(-1)).toEqual({ studentId: "S-3000", name: "Student 3000" });
      expect(new Date(data.updatedAt!).toISOString()).toBe("2026-11-30T00:00:00.000Z");
      expect((await read("configured", 0)).rows).toEqual([]);
      expect((await read("configured", null)).rows).toEqual([]);
      expect((await read("configured", -1)).rows).toEqual([]);
      expect((await read("configured", 2)).rows).toEqual(data.rows.slice(0, 2));
      expect((await read("other", 2)).rows).toEqual([
        { studentId: "S-3003", name: "Student 3003" },
      ]);
      expect(await read("empty", 2)).toEqual({ count: 0, rows: [], updatedAt: null });
      await expect(
        db.query("select student_id from public.clearance_roster_identities"),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.close();
    }
  },
  30_000,
);
