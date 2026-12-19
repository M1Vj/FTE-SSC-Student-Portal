import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
import { createRosterSetup } from "../src/server/clearance/roster-setup";
const modulePath = process.env.CLEARANCE_PGLITE_MODULE;
it.skipIf(!modulePath)(
  "actual SQL stateless roster stage/restart/confirm/recovery never replays",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ modulePath!);
    const db = new PGlite();
    try {
      await db.exec(
        "create role anon;create role authenticated;create role service_role;create role fte_clearance_operator;create table admin_accounts(id uuid primary key,council_id text,active boolean,session_epoch bigint);",
      );
      for (const f of [
        "20261109000001_clearance_foundation.sql",
        "20261110000001_roster_plan_storage.sql",
        "20261110000002_roster_atomic_apply.sql",
        "20261110000004_roster_recovery_journal.sql",
        "20261110000011_roster_setup_requests.sql",
      ])
        await db.exec(
          readFileSync(new URL("../supabase/migrations/" + f, import.meta.url), "utf8"),
        );
      // Transport ACL itself is audited separately; this fixture isolates workflow SQL.
      await db.exec(
        "create function public.clearance_assert_operator_acl() returns boolean language sql as $$select true$$;grant usage on schema public to fte_clearance_operator;grant execute on function clearance_roster_setup_stage(text,text,bigint,uuid,text,text),clearance_roster_setup_read(text,text,bigint,uuid,text),clearance_roster_journal(text,text,bigint,text,jsonb),clearance_apply_roster_plan(text,text,text,uuid,text),clearance_recover_roster_import(text,text,text,uuid,text) to fte_clearance_operator;",
      );
      const id = "00000000-0000-4000-8000-000000000001",
        actor = "officer:" + id,
        scope = "synthetic-session";
      await db.query("insert into admin_accounts values($1,'fte-ssc',true,1)", [id]);
      for (const action of ["read", "configure"])
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [actor]);
      let loseClaim = false,
        loseStage = false,
        loseApply = false,
        applying = false,
        applyCalls = 0;
      const pool = {
        connect: async () => ({
          query: async (sql: string, values?: readonly unknown[]) => {
            if (sql.includes("SELECT public.clearance_apply_roster_plan")) {
              applyCalls++;
              applying = true;
            }
            const result = await db.query(sql, values ? [...values] : []);
            if (sql === "COMMIT" && (loseClaim || loseStage || (loseApply && applying))) {
              loseClaim = false;
              loseStage = false;
              loseApply = false;
              applying = false;
              throw Error("lost response");
            }
            if (sql === "COMMIT" || sql === "ROLLBACK") applying = false;
            return { rows: result.rows as Record<string, unknown>[] };
          },
          release: () => {},
        }),
      };
      const session = async () => ({ subject: actor, officerEpoch: 1 });
      const make = (ss = scope, termId = "term") =>
        createRosterSetup({
          actor,
          termId,
          sessionScope: ss,
          pool,
          readSession: session,
          preview: {
            readGrants: async () =>
              ["read", "configure"].map((action) => ({
                subject: actor,
                termId: "term",
                action,
                role: null,
                active: true,
              })),
            readDirectory: async () => ({ termId: "term", revision: "one", references: [] }),
          },
          readSnapshot: async () => ({
            revision: Number(
              (await db.query("select revision from clearance_roster_revision")).rows[0].revision,
            ),
            identities: (
              await db.query(
                'select student_id as "studentId",display_name as name from clearance_roster_identities',
              )
            ).rows,
            memberships: (
              await db.query(
                'select term_id as "termId",student_id as "studentId" from clearance_roster_memberships',
              )
            ).rows,
          }),
        });
      const input = {
          termId: "term",
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        proofs = [{ row: 1, studentId: "S-1", evidenceReference: "Paper ID inspected" }];
      const handle = "00000000-0000-4000-8000-000000000010";
      const staged = await make().stage(handle, input, proofs);
      expect(staged.status).toBe("review");
      expect(JSON.stringify(staged)).not.toContain("Paper ID inspected");
      expect(staged).not.toHaveProperty("journal");
      expect(staged).not.toHaveProperty("request");
      expect((await make("different-session").inspect(handle)).status).toBe("unknown");
      expect((await make(scope, "other-term").inspect(handle)).status).toBe("unknown");
      expect(
        (
          await make(scope, "other-term").confirm(handle, String(staged.digest), {
            reviewedExactIds: true,
            confirmedImport: true,
          })
        ).status,
      ).toBe("unknown");
      expect(applyCalls).toBe(0);
      const restarted = await make().inspect(handle);
      expect(restarted.digest).toBe(staged.digest);
      await expect(
        make().confirm(handle, "b".repeat(64), { reviewedExactIds: true, confirmedImport: true }),
      ).rejects.toThrow();
      expect(applyCalls).toBe(0);
      const done = await make().confirm(handle, String(staged.digest), {
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(done.status).toBe("applied");
      expect(applyCalls).toBe(1);
      expect(
        (
          await make().confirm(handle, String(staged.digest), {
            reviewedExactIds: true,
            confirmedImport: true,
          })
        ).status,
      ).toBe("applied");
      expect(applyCalls).toBe(1);
      await expect(make().stage(handle, input, proofs)).rejects.toThrow();
      expect(applyCalls).toBe(1);
      const second = "00000000-0000-4000-8000-000000000020";
      loseStage = true;
      await expect(
        make().stage(second, { ...input, rows: [{ studentId: "S-2", name: "Synthetic Two" }] }, [
          { ...proofs[0], studentId: "S-2" },
        ]),
      ).rejects.toThrow();
      const recovered = await make().inspect(second);
      expect(recovered.status).toBe("review");
      // Lose the durable claim COMMIT response, not the initial read COMMIT.
      let commits = 0;
      const original = pool.connect;
      const uncertainPool = {
        connect: async () => {
          const c = await original();
          return {
            ...c,
            query: async (q: string, v?: readonly unknown[]) => {
              if (q === "COMMIT" && ++commits === 2) loseClaim = true;
              return c.query(q, v);
            },
          };
        },
      };
      const uncertain = createRosterSetup({
        actor,
        termId: "term",
        sessionScope: scope,
        pool: uncertainPool,
        readSession: session,
        preview: {
          readGrants: async () => [],
          readDirectory: async () => ({ termId: "term", revision: "1", references: [] }),
        },
        readSnapshot: async () => ({ revision: 0, identities: [], memberships: [] }),
      });
      await expect(
        uncertain.confirm(second, String(recovered.digest), {
          reviewedExactIds: true,
          confirmedImport: true,
        }),
      ).rejects.toThrow();
      expect(applyCalls).toBe(1);
      expect((await make().inspect(second)).status).toBe("pending");
      expect(
        (
          await make().confirm(second, String(recovered.digest), {
            reviewedExactIds: true,
            confirmedImport: true,
          })
        ).status,
      ).toBe("pending");
      expect(applyCalls).toBe(1);
      const third = "00000000-0000-4000-8000-000000000030";
      await expect(
        make().stage(third, { ...input, rows: [{ name: "Synthetic Three" }] }, proofs),
      ).rejects.toThrow();
      await expect(
        make().stage(
          third,
          { ...input, rows: [{ studentId: "S-3", name: "Synthetic Three" }] },
          [],
        ),
      ).rejects.toThrow();
      expect((await make().inspect(third)).status).toBe("unknown");
      const thirdReview = await make().stage(
        third,
        { ...input, rows: [{ studentId: "S-3", name: "Synthetic Three" }] },
        [{ ...proofs[0], studentId: "S-3" }],
      );
      loseApply = true;
      await expect(
        make().confirm(third, String(thirdReview.digest), {
          reviewedExactIds: true,
          confirmedImport: true,
        }),
      ).rejects.toThrow();
      expect(applyCalls).toBe(2);
      expect((await make().inspect(third)).status).toBe("applied");
      expect(
        (
          await make().confirm(third, String(thirdReview.digest), {
            reviewedExactIds: true,
            confirmedImport: true,
          })
        ).status,
      ).toBe("applied");
      expect(applyCalls).toBe(2);
      expect(
        (
          await db.query(
            "select count(*)::integer as n from clearance_roster_memberships where student_id='S-3'",
          )
        ).rows[0].n,
      ).toBe(1);
      await db.exec("update admin_accounts set active=false");
      await expect(make().inspect(handle)).rejects.toThrow();
    } finally {
      await db.close();
    }
  },
  30000,
);
