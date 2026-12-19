import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = new URL(
  "../supabase/migrations/20261201000501_deletion_approvals.sql",
  import.meta.url,
);
const pglite = process.env.CLEARANCE_PGLITE_MODULE;
const enqueue = "select public.admin_enqueue_deletion_approval($1,$2,$3,$4,$5) as value";
const transition = "select public.admin_transition_deletion_approval($1,$2,$3,$4,$5,$6) as value";
const reconcile = "select public.admin_reconcile_deletion_approval($1,$2,$3,$4,$5,$6) as value";

it.skipIf(!pglite)(
  "keeps the queue private and claims each pending request only once",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    try {
      await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
    `);
      await db.exec(readFileSync(migration, "utf8"));
      const target = {
        kind: "expense",
        id: "R-fixture",
        label: "R-fixture",
        version: "2026-12-01T09:00:00Z",
      };
      const create = (termId: string | null) =>
        db.query(enqueue, [
          target,
          termId,
          "Remove this synthetic receipt.",
          "officer:42",
          "Officer",
        ]);
      const resolve = async (
        id: unknown,
        disposition = "unresolved",
        confirmation = target.label,
      ) =>
        (
          await db.query(reconcile, [
            id,
            confirmation,
            disposition,
            "Checked item and audit.",
            "primary:operator",
            "Operator",
          ])
        ).rows;

      for (const role of ["anon", "authenticated"]) {
        await db.exec(`set role ${role}`);
        await expect(db.query("select * from admin_deletion_approvals")).rejects.toMatchObject({
          code: "42501",
        });
        await expect(create("term-a")).rejects.toMatchObject({ code: "42501" });
        await expect(resolve("00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({
          code: "42501",
        });
        await expect(
          db.query(transition, [
            "00000000-0000-4000-8000-000000000000",
            "pending",
            "processing",
            "primary:root",
            "Root",
            null,
          ]),
        ).rejects.toMatchObject({ code: "42501" });
        await db.exec("reset role");
      }

      await db.exec("set role service_role");
      await expect(create(null)).rejects.toMatchObject({ code: "23514" });
      const inserted = await create("term-a");
      const id = inserted.rows[0]?.value;
      expect(id).toEqual(expect.any(String));
      expect((await create("term-a")).rows).toEqual([{ value: null }]);
      const observedId = (await create("term-b")).rows[0]?.value;
      expect(observedId).toEqual(expect.any(String));
      await expect(
        db.query("update admin_deletion_approvals set status='approved'"),
      ).rejects.toMatchObject({
        code: "42501",
      });

      const update = async (from: string, to: string, reviewer: string, note?: string) =>
        (await db.query(transition, [id, from, to, `primary:${reviewer}`, reviewer, note ?? null]))
          .rows;
      const claims = await Promise.all([
        update("pending", "processing", "First"),
        update("pending", "processing", "Second"),
      ]);
      expect(claims.flat().filter(({ value }) => value)).toHaveLength(1);
      expect(await update("pending", "declined", "Decliner", "Keep this fixture.")).toEqual([
        { value: false },
      ]);
      expect((await create("term-a")).rows).toEqual([{ value: null }]);
      expect(await update("processing", "failed", "Ignorable", "The term changed.")).toEqual([
        { value: true },
      ]);
      expect(await update("failed", "pending", "Ignorable")).toEqual([{ value: false }]);
      const winner = claims[0]?.[0]?.value ? "First" : "Second";
      expect(
        (
          await db.query(
            "select owner_id, requested_by, reviewer_id, reviewed_by, status, review_note from admin_deletion_approvals where id=$1",
            [id],
          )
        ).rows,
      ).toEqual([
        {
          owner_id: "officer:42",
          requested_by: "Officer",
          reviewer_id: `primary:${winner}`,
          reviewed_by: winner,
          status: "failed",
          review_note: "The term changed.",
        },
      ]);
      const unresolvedId = (await create("term-a")).rows[0]?.value;
      expect(unresolvedId).toEqual(expect.any(String));
      expect(await resolve(unresolvedId)).toEqual([{ value: false }]);
      for (const claimId of [unresolvedId, observedId]) {
        expect(
          (
            await db.query(transition, [
              claimId,
              "pending",
              "processing",
              "primary:original",
              "Original",
              null,
            ])
          ).rows,
        ).toEqual([{ value: true }]);
        expect(await resolve(claimId)).toEqual([{ value: false }]);
      }

      await db.exec("reset role");
      await db.query(
        "update admin_deletion_approvals set reviewed_at = clock_timestamp() - interval '16 minutes' where id in ($1, $2)",
        [unresolvedId, observedId],
      );
      await db.exec("set role service_role");
      expect(await resolve(unresolvedId, "unresolved", ` ${target.label}`)).toEqual([
        { value: false },
      ]);
      await expect(resolve(unresolvedId, "approved")).rejects.toMatchObject({ code: "23514" });
      await expect(
        db.query(reconcile, [
          unresolvedId,
          target.label,
          "unresolved",
          " ",
          "primary:operator",
          "Operator",
        ]),
      ).rejects.toMatchObject({ code: "23514" });
      const resolutions = await Promise.all([resolve(unresolvedId), resolve(unresolvedId)]);
      expect(resolutions.flat().filter(({ value }) => value)).toHaveLength(1);
      expect(await resolve(observedId, "observed_deleted")).toEqual([{ value: true }]);
      for (const claimId of [unresolvedId, observedId]) {
        expect(
          (await db.query(transition, [claimId, "processing", "approved", null, null, null])).rows,
        ).toEqual([{ value: false }]);
        expect(
          (
            await db.query(transition, [
              claimId,
              "processing",
              "processing",
              null,
              null,
              "Late response",
            ])
          ).rows,
        ).toEqual([{ value: false }]);
      }
      expect((await create("term-a")).rows).toEqual([{ value: null }]);
      expect((await create("term-b")).rows).toEqual([{ value: null }]);
      expect((await create("term-c")).rows[0]?.value).toEqual(expect.any(String));
      const { rows } = await db.query(
        `
        select status, reviewer_id, reconciler_id, reconciled_by,
          reconciliation_disposition, reconciliation_note, reconciled_at > reviewed_at as later
        from admin_deletion_approvals where id in ($1, $2) order by term_id`,
        [unresolvedId, observedId],
      );
      expect(rows).toEqual(
        ["unresolved", "observed_deleted"].map((disposition) => ({
          status: "reconciled",
          reviewer_id: "primary:original",
          reconciler_id: "primary:operator",
          reconciled_by: "Operator",
          reconciliation_disposition: disposition,
          reconciliation_note: "Checked item and audit.",
          later: true,
        })),
      );
    } finally {
      await db.close();
    }
  },
);
