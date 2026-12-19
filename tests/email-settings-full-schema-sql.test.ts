/** Synthetic single-connection rehearsal, not proof of PostgreSQL lock races. */
import { afterEach, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://synthetic.invalid" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "synthetic" }));
vi.mock("../src/server/admin/account-crypto", () => ({ deriveEmailKey: () => null }));
vi.mock("../src/server/admin/get-store", () => ({ getWriteCapability: () => ({ mode: "live" }) }));
import { saveEmailSettings, removeEmailKey } from "../src/server/admin/email";

afterEach(() => vi.unstubAllGlobals());
const migration = "20261109000030_atomic_email_patch.sql";
const directory = new URL("../supabase/migrations/", import.meta.url);
const signature = "public.admin_patch_email_settings_v2(jsonb,jsonb,boolean,text,text,text,text)";
const seeded = {
  email_from: "Synthetic Council <council@example.invalid>",
  email_notify_to: ["review@example.invalid"],
  notify_on_feedback: false,
  allow_email_replies: false,
  ask_email_on_feedback: true,
};
const syntheticSecret = {
  ciphertext: "synthetic-cipher",
  iv: "synthetic-iv",
  tag: "synthetic-tag",
};

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE).each(["fresh", "upgrade"])(
  "%s: full-schema email patch preserves settings, secrets, audit atomicity and clearance isolation",
  async (scenario) => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    let sequence = 0;
    const actor = "synthetic-admin@example.invalid";
    async function asRole<T>(role: string, work: () => Promise<T>): Promise<T> {
      expect([
        "service_role",
        "anon",
        "authenticated",
        "fte_clearance_runtime",
        "fte_clearance_operator",
      ]).toContain(role);
      await db.exec(`set role ${role}`);
      try {
        return await work();
      } finally {
        await db.exec("reset role");
      }
    }
    const rpc = (
      patch: unknown,
      secret: unknown = null,
      remove = false,
      action = "email.save",
      role = "service_role",
    ) =>
      asRole(
        role,
        async () =>
          (
            await db.query(
              "select * from public.admin_patch_email_settings_v2($1,$2,$3,$4,$5,$6,$7)",
              [
                patch === undefined ? null : JSON.stringify(patch),
                secret === null ? null : JSON.stringify(secret),
                remove,
                actor,
                action,
                `synthetic-${++sequence}`,
                "Synthetic full-schema regression",
              ],
            )
          ).rows,
      );
    const snapshot = async () =>
      (
        await db.query(`select jsonb_build_object(
      'settings',(select coalesce(jsonb_agg(to_jsonb(s) order by council_id),'[]') from admin_settings s),
      'secrets',(select coalesce(jsonb_agg(to_jsonb(s) order by name),'[]') from admin_secrets s),
      'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by id),'[]') from admin_audit_log a)
    ) value`)
      ).rows[0].value;
    const seed = async () => {
      await db.query(
        `insert into admin_settings(council_id,email_from,email_notify_to,notify_on_feedback,allow_email_replies,ask_email_on_feedback)
        values('fte-ssc',$1,$2,$3,$4,$5)`,
        Object.values(seeded),
      );
      await db.query(
        "insert into admin_secrets(name,ciphertext,iv,tag) values('resend',$1,$2,$3)",
        Object.values(syntheticSecret),
      );
    };
    const rejectAudit = async () =>
      db.exec(`create function public.synthetic_reject_email_audit() returns trigger language plpgsql as $$
      begin raise exception 'Synthetic audit rejection'; end $$;
      create trigger synthetic_reject_email_audit before insert on admin_audit_log for each row execute function public.synthetic_reject_email_audit();`);
    const restoreAudit = async () =>
      db.exec(
        "drop trigger synthetic_reject_email_audit on admin_audit_log;drop function public.synthetic_reject_email_audit()",
      );
    try {
      await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
        grant usage on schema public to anon,authenticated,service_role;
        create schema storage;
        create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
        create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      const migrations = readdirSync(directory)
        .filter((name) => name.endsWith(".sql"))
        .sort();
      expect(migrations).toContain(migration);
      for (const file of migrations)
        if (scenario === "fresh" || file !== migration)
          await db.exec(readFileSync(new URL(file, directory), "utf8"));
      await db.exec(
        "insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC'),('other','Other synthetic council')",
      );
      await seed();
      await db.exec("update admin_settings set allow_corrections=false where council_id='fte-ssc'");
      await db.exec(
        "insert into admin_settings(council_id,email_from) values('other','Other <other@example.invalid>')",
      );
      const beforeMigration = await snapshot();
      const repair = readFileSync(new URL(migration, directory), "utf8");
      await db.exec(repair); // Upgrade after all existing migrations, or fresh-history replay.
      expect(await snapshot()).toEqual(beforeMigration);
      await db.exec(repair);
      expect(await snapshot()).toEqual(beforeMigration);
      const metadata = (
        await db.query(
          `select p.prosecdef, p.proconfig,
        has_function_privilege('service_role',p.oid,'execute') service,
        has_function_privilege('anon',p.oid,'execute') anon,
        has_function_privilege('authenticated',p.oid,'execute') authenticated,
        has_function_privilege('fte_clearance_runtime',p.oid,'execute') runtime,
        has_function_privilege('fte_clearance_operator',p.oid,'execute') operator
        from pg_proc p where p.oid=$1::regprocedure`,
          [signature],
        )
      ).rows[0];
      expect(metadata).toEqual({
        prosecdef: true,
        proconfig: ['search_path=""'],
        service: true,
        anon: false,
        authenticated: false,
        runtime: false,
        operator: false,
      });
      for (const role of [
        "anon",
        "authenticated",
        "fte_clearance_runtime",
        "fte_clearance_operator",
      ])
        await expect(
          rpc({ notify_on_feedback: true }, null, false, "email.save", role),
        ).rejects.toThrow(/permission denied/);
      expect(await snapshot()).toEqual(beforeMigration);
      // PGlite exposes this catalog table to PUBLIC unlike our native reference.
      // Revoke only in this synthetic harness, never in a migration or live database.
      await db.exec(`revoke select on pg_catalog.pg_largeobject from public;
        create role email_runtime login noinherit;grant fte_clearance_runtime to email_runtime;
        create role email_operator login noinherit;grant fte_clearance_operator to email_operator;`);
      for (const role of ["runtime", "operator"]) {
        await db.exec(
          `set session authorization email_${role};begin;set local role fte_clearance_${role}`,
        );
        try {
          expect((await db.query(`select clearance_assert_${role}_acl() allowed`)).rows).toEqual([
            { allowed: true },
          ]);
        } finally {
          await db.exec("rollback;set session authorization postgres;reset role");
        }
      }
      for (const patch of [
        undefined,
        null,
        [],
        true,
        1,
        "bad",
        { unknown: true },
        { email_from: null },
        { email_from: 1 },
        { email_notify_to: null },
        { email_notify_to: [1] },
        { notify_on_feedback: null },
        { allow_email_replies: "true" },
      ]) {
        const before = await snapshot();
        await expect(rpc(patch)).rejects.toThrow();
        expect(await snapshot()).toEqual(before);
      }
      for (const args of [
        [{ notify_on_feedback: true }, null, true, "email.key_remove"],
        [{}, syntheticSecret, true, "email.key_remove"],
        [{}, null, false, "email.key_remove"],
        [{}, null, true, "email.save"],
        [{}, null, false, "not-an-action"],
      ] as const)
        await expect(rpc(args[0], args[1], args[2], args[3])).rejects.toThrow();
      const first = (await rpc({ notify_on_feedback: true }))[0];
      expect(first).toMatchObject({
        ...seeded,
        notify_on_feedback: true,
        allow_corrections: false,
      });
      const second = (await rpc({ allow_email_replies: true }))[0];
      expect(second).toMatchObject({
        ...seeded,
        notify_on_feedback: true,
        allow_email_replies: true,
        allow_corrections: false,
      });
      const audit = (
        await db.query(
          'select actor,action,"before","after" from admin_audit_log order by occurred_at,id',
        )
      ).rows;
      expect(audit).toHaveLength(2);
      expect(audit[0]).toMatchObject({
        actor,
        action: "email.save",
        before: seeded,
        after: { notify_on_feedback: true },
      });
      expect(audit[1]).toMatchObject({
        before: { notify_on_feedback: true, allow_email_replies: false },
        after: { notify_on_feedback: true, allow_email_replies: true },
      });
      expect(JSON.stringify(audit)).not.toContain(syntheticSecret.ciphertext);
      const beforeFailure = await snapshot();
      await rejectAudit();
      await expect(
        rpc(
          { email_from: "Changed <changed@example.invalid>" },
          { ...syntheticSecret, ciphertext: "changed" },
        ),
      ).rejects.toThrow(/Synthetic audit rejection/);
      expect(await snapshot()).toEqual(beforeFailure);
      await expect(rpc({}, null, true, "email.key_remove")).rejects.toThrow(
        /Synthetic audit rejection/,
      );
      expect(await snapshot()).toEqual(beforeFailure);
      await restoreAudit();
      const removed = (await rpc({}, null, true, "email.key_remove"))[0];
      expect(removed).toMatchObject({
        ...seeded,
        notify_on_feedback: true,
        allow_email_replies: true,
        allow_corrections: false,
        email_test_state: "not_configured",
      });
      expect((await db.query("select * from admin_secrets where name='resend'")).rows).toEqual([]);
      const other = (await snapshot()).settings.filter(
        (r: { council_id: string }) => r.council_id === "other",
      );
      expect(other).toEqual(
        beforeMigration.settings.filter((r: { council_id: string }) => r.council_id === "other"),
      );
      // Real application parser and save/remove functions, with only HTTP transport adapted to SQL.
      const posts: Record<string, unknown>[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (init?.method === "GET") {
            expect(url).toBe(
              "https://synthetic.invalid/rest/v1/admin_settings?council_id=eq.fte-ssc&select=*&limit=1",
            );
            return Response.json(
              await asRole(
                "service_role",
                async () =>
                  (await db.query("select * from admin_settings where council_id='fte-ssc'")).rows,
              ),
            );
          }
          expect(url).toBe("https://synthetic.invalid/rest/v1/rpc/admin_patch_email_settings_v2");
          const p = JSON.parse(String(init?.body));
          posts.push(p);
          return Response.json(await rpc(p.p_patch, p.p_secret, p.p_remove_secret, p.p_action));
        }),
      );
      expect(
        await saveEmailSettings({ askEmailOnFeedback: false }, undefined, {
          actor,
          requestId: "app-save",
        }),
      ).toMatchObject({
        ok: true,
        data: { askEmailOnFeedback: false, notifyOnFeedback: true, allowEmailReplies: true },
      });
      expect(posts[0].p_patch).toEqual({ ask_email_on_feedback: false });
      expect(await removeEmailKey({ actor, requestId: "app-remove" }, true)).toMatchObject({
        ok: true,
      });
      expect(posts[1].p_patch).toEqual({});
      expect(posts).toHaveLength(2); // No redundant status POST or external email call.
      // First-row bootstrap also rolls back with its audit, rather than leaving defaults behind.
      await db.exec("delete from admin_settings where council_id='fte-ssc'");
      const noRow = await snapshot();
      await rejectAudit();
      await expect(rpc({ notify_on_feedback: true }, syntheticSecret)).rejects.toThrow(
        /Synthetic audit rejection/,
      );
      expect(await snapshot()).toEqual(noRow);
      await restoreAudit();
      expect((await rpc({ notify_on_feedback: true }))[0]).toMatchObject({
        email_from: "",
        email_notify_to: [],
        notify_on_feedback: true,
        allow_email_replies: false,
        ask_email_on_feedback: true,
      });
    } finally {
      await db.close();
    }
  },
  60_000,
);
