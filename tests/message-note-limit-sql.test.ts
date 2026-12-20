import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const migrations = new URL("../supabase/migrations/", import.meta.url);
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

it.skipIf(!pgliteModule)(
  "bounds live note appends without changing the message or audit log on refusal",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role bypassrls;
        grant usage on schema public to anon, authenticated, service_role;
        create schema storage;
        create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
        create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
      `);
      for (const name of readdirSync(migrations)
        .filter((name) => name.endsWith(".sql"))
        .sort()) {
        await db.exec(readFileSync(new URL(name, migrations), "utf8"));
      }
      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.messages(id, council_id, internal_notes)
        select 'note-limit', 'fte-ssc', jsonb_agg('Saved note ' || n order by n)
        from generate_series(1, 99) as n;
        set role service_role;
      `);
      const append = (note: string) =>
        db.query(
          "select internal_notes, updated_at from public.admin_add_message_note('note-limit', $1)",
          [note],
        );
      const saved = await append("Last accepted note");
      expect(saved.rows).toMatchObject([
        { internal_notes: expect.arrayContaining(["Last accepted note"]) },
      ]);
      await expect(append("Over capacity")).rejects.toMatchObject({
        code: "PT409",
        message: "message_note_limit_reached",
      });
      const persisted = await db.query(
        "select internal_notes, updated_at from public.messages where id = 'note-limit'",
      );
      expect(persisted.rows).toEqual(saved.rows);
      await db.exec("reset role");
      const audit = await db.query(`
        select jsonb_array_length("before"->'internal_notes') as before_count,
               jsonb_array_length("after"->'internal_notes') as after_count
        from public.admin_audit_log
        where entity_id = 'note-limit' and action = 'messages.update'
      `);
      expect(audit.rows).toEqual([{ before_count: 99, after_count: 100 }]);
      await db.exec("set role authenticated");
      await expect(append("Unauthorized note")).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.close();
    }
  },
  30_000,
);
