import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;
const migrations = new URL("../supabase/migrations/", import.meta.url);

it.skipIf(!pgliteModule)(
  "rejects an ordinary attendance write when the meeting became Held after the caller read it",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        create schema storage;
        create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
        create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
      `);
      for (const file of readdirSync(migrations)
        .filter((name) => name.endsWith(".sql"))
        .sort())
        await db.exec(readFileSync(new URL(file, migrations), "utf8"));

      await db.exec(`
        insert into councils(id, name) values ('fte-ssc', 'FTE');
        insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on)
        values ('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-31');
        insert into officers(id,council_id,term_id,name,position,committee,active)
        values ('officer','fte-ssc','term','Officer','Member','Executive',true),
               ('blank','fte-ssc','term','Blank Officer','Member','Executive',true);
        insert into meetings(id,council_id,term_id,meeting_date)
        values ('meeting','fte-ssc','term',(clock_timestamp() at time zone 'Asia/Manila')::date + 1);
      `);
      const write = (officer: string, status: string) =>
        db.query("select status from public.admin_set_meeting_attendance('meeting',$1,'term',$2)", [
          officer,
          status,
        ]);
      const version = async () =>
        (await db.query("select updated_at::text from meetings where id = 'meeting'")).rows;
      await db.exec("set role authenticated");
      await expect(write("officer", "Present")).rejects.toMatchObject({ code: "42501" });
      await db.exec("set role service_role");
      expect((await write("officer", "Present")).rows).toEqual([{ status: "Present" }]);
      await db.exec("reset role");

      // A separate meeting edit commits after the ordinary attendance path
      // was chosen. The RPC receives the same inputs regardless of that edit.
      expect(
        (
          await db.query(
            "select meeting_date > (clock_timestamp() at time zone 'Asia/Manila')::date as upcoming from meetings where id = 'meeting'",
          )
        ).rows,
      ).toEqual([{ upcoming: true }]);
      await db.exec(`
        update meetings set meeting_date = (clock_timestamp() at time zone 'Asia/Manila')::date - 1
        where id = 'meeting';
      `);
      const afterDateEdit = await version();
      await db.exec("set role service_role");
      await expect(write("officer", "Late")).rejects.toMatchObject({ code: "PT409" });
      await expect(write("blank", "Present")).rejects.toMatchObject({ code: "PT409" });
      await db.exec("reset role");

      expect(await version()).toEqual(afterDateEdit);
      expect((await db.query("select officer_id, status from meeting_attendance")).rows).toEqual([
        { officer_id: "officer", status: "Present" },
      ]);

      await db.exec(`
        update meetings set meeting_date = (clock_timestamp() at time zone 'Asia/Manila')::date
        where id = 'meeting';
        set role service_role;
      `);
      expect((await write("officer", "Late")).rows).toEqual([{ status: "Late" }]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
