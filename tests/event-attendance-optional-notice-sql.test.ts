import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "keeps empty and partial notices consistent across the attendance, pass and excuse RPCs",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role bypassrls;
        create schema storage;
        create table storage.buckets(
          id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
        );
      `);
      for (const name of [
        "20261024000201_event_attendance.sql",
        "20261024000202_event_passes.sql",
        "20261024000205_event_attendance_excuses.sql",
        "20261024000301_event_attendance_walkin.sql",
        "20261025000101_event_excuse_review_fixes.sql",
        "20261130000311_optional_attendance_privacy.sql",
      ])
        await db.exec(
          readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"),
        );

      const single = async (sql: string, args: unknown[]) => (await db.query(sql, args)).rows[0];
      for (const privacyNotice of [undefined, {} as object, { purposes: "Record attendance" }]) {
        const id = randomUUID();
        const code = randomUUID().replaceAll("-", "");
        const session = {
          id: randomUUID(),
          opensAt: new Date(Date.now() - 60_000).toISOString(),
          closesAt: new Date(Date.now() + 60_000).toISOString(),
        };
        const student = { studentId: "SYN-01", name: "Synthetic Student" };
        const evidence = { notice: privacyNotice ?? {}, action: "notice-delivered" };
        await db.query(
          "insert into public.event_attendance_events(id,code,data) values ($1,$2,$3)",
          [id, code, { status: "open", privacyNotice, roster: [], sessions: [session] }],
        );
        const record =
          "select public.record_event_attendance($1, 1, $2, $3, 'self', 'self', null, null, $4) as result";
        await expect(
          single(record, [id, session.id, student, { ...evidence, notice: { contact: "Stale" } }]),
        ).rejects.toThrow("Privacy notice changed");
        expect(await single(record, [id, session.id, student, evidence])).toMatchObject({
          result: { record: { notice_evidence: evidence }, duplicate: false },
        });
        const registration = {
          id: randomUUID(),
          student,
          recoveryHash: "a".repeat(64),
          passHash: id.replaceAll("-", "").repeat(2),
          noticeEvidence: evidence,
        };
        expect(
          await single("select public.register_event_pass($1, 1, $2) as result", [
            code,
            registration,
          ]),
        ).toMatchObject({ result: { id: registration.id } });
        expect(
          await single(
            "select notice_evidence from public.event_attendance_registrations where id = $1",
            [registration.id],
          ),
        ).toMatchObject({ notice_evidence: evidence });
        const excuse = {
          id: randomUUID(),
          student,
          reference: `FTEEX1:${id.replaceAll("-", "")}${"a".repeat(11)}`,
          sessionIds: [session.id],
          reason: "Synthetic reason for absence",
          noticeEvidence: { ...evidence, attachmentRetentionDays: 30 },
        };
        expect(
          await single("select public.mutate_event_excuse($1, 'submit', $2, null) as result", [
            code,
            excuse,
          ]),
        ).toMatchObject({ result: { id: excuse.id, noticeEvidence: excuse.noticeEvidence } });
      }
    } finally {
      await db.close();
    }
  },
  30_000,
);
